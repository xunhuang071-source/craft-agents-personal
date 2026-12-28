import { createHash } from 'node:crypto';
import { appendFileSync, statSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createAssistantMessageEventStream, type AssistantMessage } from '@earendil-works/pi-ai';
import type { AgentSession } from '@earendil-works/pi-coding-agent';

export const SUMMARY_IDLE_MS = 360_000;
const CACHE_MS = 30 * 60_000;
export type Phase = 'history' | 'prefix' | 'reuse' | 'waiting';

// Per-session numeric telemetry only. Never log content, model options or provider errors.
export function recordCompaction(dir: string | undefined, phase: string, elapsedMs: number, chars: number) {
  if (!dir) return;
  const file = join(dir, 'pi-compaction.log');
  try {
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 128 * 1024) renameSync(file, file + '.1');
    appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), phase, elapsedMs, chars }) + '\n', { mode: 0o600 });
  } catch { /* A diagnostic write must never interrupt the conversation. */ }
}

// Pi 1.11 consumes summary streams via result() only. Read deltas concurrently
// to detect actual progress. Do not consume the normal agent loop's iterator.
export function monitorCompaction(session: Pick<AgentSession, 'agent' | 'subscribe'>,
  progress: (phase: Phase, elapsedMs: number, chars: number) => void,
  dir?: string, idleMs = SUMMARY_IDLE_MS, maxMs = 1_200_000) {
  const original = session.agent.streamFunction;
  let active: { start: number; manual: boolean } | undefined;
  let saved: { key: string; message: AssistantMessage; expires: number } | undefined;
  session.subscribe(event => {
    if (event.type === 'compaction_start') {
      active = { start: Date.now(), manual: event.reason === 'manual' };
      recordCompaction(dir, active.manual ? 'manual' : 'auto', 0, 0);
    } else if (event.type === 'compaction_end' && active) {
      const success = event.result && !event.aborted;
      if (success) saved = undefined;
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
    const budget = phase === 'history' ? 3000 : 1000;
    const guidance = `\n\nAim for about ${budget} tokens. Merge repeated facts, condense completed work and omit obsolete details. Preserve user requirements, unresolved work, decisions, exact identifiers and recovery steps. Exceed the target when needed for accuracy. Respect any requested focus.`;
    const request = { ...context, messages: [...context.messages.slice(0, -1),
      { ...last, content: [{ type: 'text' as const, text: prompt + guidance }] }] };
    const signal = options.signal;
    const elapsed = () => Date.now() - run.start;
    let chars = 0;
    const report = (stage: Phase) => {
      recordCompaction(dir, stage, elapsed(), chars);
      if (run.manual) progress(stage, elapsed(), chars);
    };
    // Only this SDK session can reuse its own complete history on an exact retry.
    // Exclude the fresh message timestamp and random transport session ID.
    const key = phase === 'history' ? createHash('sha256').update(JSON.stringify([
      model.provider, model.id, model.baseUrl, options.reasoning, context.messages.slice(0, -1), prompt,
    ])).digest('hex') : '';
    signal?.throwIfAborted();
    if (key && saved && saved.key === key && saved.expires > Date.now()) {
      report('reuse');
      const cached = createAssistantMessageEventStream();
      // Reuse incurs no new provider usage.
      cached.end({ ...saved.message, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0,
        totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } });
      return cached;
    }
    if (key) saved = undefined;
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
            chars += event.delta.length;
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
          saved = { key, message, expires: Date.now() + CACHE_MS };
        }
      } else if (message.stopReason === 'aborted') throw new Error('Summary stream interrupted');
      recordCompaction(dir, message.stopReason === 'stop' ? 'part_done' : 'part_failed', elapsed(), chars);
      return stream;
    } finally {
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  };
}
