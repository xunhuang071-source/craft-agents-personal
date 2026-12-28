import { Pieces, paired, digest, failureKind, lean } from './compaction-parts.ts';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { appendFileSync, statSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createAssistantMessageEventStream, type AssistantMessage } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';

export const SUMMARY_IDLE_MS = 360_000;
const CACHE_MS = 24 * 60 * 60_000;
export type Phase = 'history' | 'prefix' | 'reuse' | 'reuse_prefix' | 'waiting' | 'serial' | 'smaller' | 'both' | 'incremental';

// Per-session numeric telemetry only. Never log content, model options or provider errors.
export function recordCompaction(dir: string | undefined, phase: string, elapsedMs: number, chars: number, metrics: Record<string, number> = {}) {
  if (!dir) return;
  const file = join(dir, 'pi-compaction.log');
  try {
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 128 * 1024) renameSync(file, file + '.1');
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), phase, elapsedMs, chars, ...metrics }) + '\n', { mode: 0o600 });
  } catch { /* A diagnostic write must never interrupt the conversation. */ }
}

// Pi 1.11 consumes summary streams via result() only. Read deltas concurrently
// to detect actual progress. Do not consume the normal agent loop's iterator.
export type Preparation = { messagesToSummarize: AgentMessage[]; turnPrefixMessages: AgentMessage[]; previousSummary?: string; firstKeptEntryId: string };
export function monitorCompaction(session: Pick<AgentSession, 'agent' | 'subscribe'>,
  progress: (phase: Phase, elapsedMs: number, chars: number) => void,
  dir?: string, idleMs = SUMMARY_IDLE_MS, maxMs = 1_200_000,
  parts = new Pieces(), project?: (p: Preparation, model: { id: string; provider: string; baseUrl: string }) => Preparation) {
  const original = session.agent.streamFunction;
  let active: { start: number; manual: boolean } | undefined;
  let serialUntil = 0;
  let lastDone = 0;
  const finishedParts = new Set<string>();
  let emergency = false;
  let boundary = '';
  const running = new Map<string, number>();
  session.subscribe(event => {
    if (event.type === 'compaction_start') {
      running.clear();
      finishedParts.clear();
      emergency = false;
      if (lastDone && Date.now() - lastDone < 120_000 && event.reason !== 'manual') recordCompaction(dir, 'rapid_refill', Date.now() - lastDone, 0);
      active = { start: Date.now(), manual: event.reason === 'manual' };
      recordCompaction(dir, active.manual ? 'manual' : 'auto', 0, 0);
    } else if (event.type === 'compaction_end' && active) {
      const success = event.result && !event.aborted;
      if (success) {
        parts.committed(); lastDone = Date.now();
        const result = event.result!;
        if (result.estimatedTokensAfter != null && result.estimatedTokensAfter >= result.tokensBefore * .9) recordCompaction(dir, 'low_gain', lastDone - active.start, 0);
      }
      recordCompaction(dir, success ? 'done' : event.aborted ? 'cancelled' : 'failed', Date.now() - active.start, 0);
      active = undefined;
    }
  });
  session.agent.streamFunction = async (model, context, options) => {
    const run = active;
    const last = context.messages.at(-1);
    const block = last?.role === 'user' && Array.isArray(last.content) ? last.content[0] : undefined;
    const prompt = block?.type === 'text' ? block.text : '';
    const phase = prompt.startsWith('<conversation>') ? 'history' : prompt.startsWith('# Conversation\n') ? 'prefix' : null;
    if (!run || !phase || last?.role !== 'user' || !Array.isArray(last.content) || last.content.length !== 1 || options?.cacheRetention !== 'none') return original(model, context, options);
    // Soft targets only. A hard output cap can turn a usable summary into a length error.
    const budget = emergency && !finishedParts.has(phase) ? (phase === 'history' ? 950 : 450) : phase === 'history' ? 2200 : 750;
    const guidance = `\n\nAim for about ${budget} tokens. Give priority to the active task and unresolved blockers. Combine shipped work into one line per release. Merge repeated facts, omit obsolete steps and repeated file lists. Earlier details are available via session_history. Preserve user requirements, unresolved work, decisions, exact identifiers and recovery steps. Exceed the target when needed for accuracy. Respect any requested focus.`;
    const request = { ...context, messages: [...context.messages.slice(0, -1),
      { ...last, content: [{ type: 'text' as const, text: prompt + guidance }] }] };
    const signal = options.signal;
    const elapsed = () => Date.now() - run.start;
    const started = Date.now();
    let firstMs = -1;
    let chars = 0;
    const report = (stage: Phase) => {
      recordCompaction(dir, stage, elapsed(), chars);
      running.set(phase, chars);
      if (run.manual) progress(running.size > 1 ? 'both' : stage, elapsed(), [...running.values()].reduce((a,b) => a+b,0));
    };
    // Only this SDK session can reuse its own complete history on an exact retry.
    // Exclude the fresh message timestamp and random transport session ID.
    const key = digest([boundary, model.provider, model.id, model.baseUrl, options.reasoning,
      context.messages.slice(0, -1), prompt, guidance]);
    signal?.throwIfAborted();
    const text = parts.get(phase, key);
    if (text) {
      finishedParts.add(phase);
      const stage = phase === 'history' ? 'reuse' : 'reuse_prefix';
      recordCompaction(dir, stage, elapsed(), text.length);
      if (run.manual) progress(stage, elapsed(), text.length);
      const cached = createAssistantMessageEventStream();
      cached.end({ role: 'assistant', api: model.api, provider: model.provider, model: model.id,
        timestamp: Date.now(), stopReason: 'stop', content: [{ type: 'text', text }],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } as AssistantMessage);
      return cached;
    }
    report(phase);
    let lastReport = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop!: (error: Error) => void;
    const interrupted = new Promise<never>((_, reject) => { stop = reject; });
    const cancel = () => stop(new Error('Compaction aborted'));
    signal?.addEventListener('abort', cancel, { once: true });
    const controller = new AbortController();
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const limit = elapsed() >= maxMs;
        recordCompaction(dir, limit ? 'deadline' : 'idle', elapsed(), chars);
        stop(new Error(limit ? 'Compaction time limit reached' : 'Compaction stalled without model output. Retry /compact.'));
        controller.abort();
      }, Math.max(0, Math.min(idleMs, maxMs - elapsed())));
    };
    arm();
    let finished = false;
    try {
      const stream = await Promise.race([original(model, request, { ...options,
        signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal }), interrupted]);
      void (async () => {
        for await (const event of stream) {
          if (finished || active !== run) break;
          if ((event.type === 'text_delta' || event.type === 'thinking_delta') && event.delta) {
            if (firstMs < 0) firstMs = Date.now() - started;
            chars += event.delta.length;
            running.set(phase, chars);
            arm();
            if (Date.now() - lastReport >= 15_000) { report(phase); lastReport = Date.now(); }
          }
        }
      })().catch(stop);
      const message = await Promise.race([stream.result(), interrupted]);
      signal?.throwIfAborted();
      if (message.stopReason === 'stop') {
        if (!message.content.some(c => c.type === 'text' && c.text.trim())) throw new Error('Empty compaction summary');
        if (key && active === run && message.content.every(c => c.type !== 'toolCall')) {
          const text = message.content.map(c => c.type === 'text' ? c.text : '').join('\n');
          finishedParts.add(phase);
          parts.put(phase, { key, text, expires: Date.now() + CACHE_MS });
        }
      } else if (message.stopReason === 'aborted') throw new Error('Summary stream interrupted');
      const status = message.stopReason === 'stop' ? 'done' : message.stopReason === 'length' ? 'size' : failureKind(message.errorMessage);
      recordCompaction(dir, `${phase}_${status}`, elapsed(), chars, { firstMs, durationMs: Date.now() - started,
        input: message.usage?.input ?? 0, output: message.usage?.output ?? 0, cacheRead: message.usage?.cacheRead ?? 0 });
      return stream;
    } finally {
      running.delete(phase);
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  };
  Object.assign(session.agent.streamFunction, {
    craftPrepare(p: Preparation, model: Parameters<NonNullable<typeof project>>[1], focus?: string) {
      boundary = p.firstKeptEntryId;
      const work = !focus && project ? project(p, model) : p;
      if (work !== p && active?.manual) progress('incremental', Date.now() - active.start, 0);
      return { ...work, messagesToSummarize: lean(work.messagesToSummarize, emergency && !finishedParts.has('history')),
        turnPrefixMessages: emergency && !finishedParts.has('prefix') ? lean(work.turnPrefixMessages, true) : work.turnPrefixMessages };
    },
    craftPair<T>(a: () => Promise<T>, b: () => Promise<T>, signal?: AbortSignal) {
      return paired(a, b, signal, reason => {
        if (reason !== 'busy') return;
        serialUntil = Date.now() + 600_000;
        if (active?.manual) progress('serial', Date.now() - active.start, 0);
        recordCompaction(dir, 'serial', 0, 0);
      }, serialUntil > Date.now());
    },
    craftReduce(err: unknown) {
      if (emergency || failureKind(err) !== 'size') return false;
      emergency = true;
      if (active?.manual) progress('smaller', Date.now() - active.start, 0);
      recordCompaction(dir, 'smaller', 0, 0);
      return true;
    },
  });
}
