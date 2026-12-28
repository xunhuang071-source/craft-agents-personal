import { estimateTokens, generateSummaryWithUsage, type AgentSession } from '@earendil-works/pi-coding-agent';
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { Pieces, digest, lean } from './compaction-parts.ts';
import { recordCompaction, type Preparation } from './compaction-monitor.ts';

type Route = { provider: string; id: string; baseUrl: string };
type Row = { id: string; message: AgentMessage };
const DAY = 86_400_000;
// Use complete turns only. A new turn closes the preceding chunk. Never split a tool pair.
export function chunks(rows: Row[], route: Route, target = 32_000) {
  const groups = [];
  let start = 0, size = 0;
  for (const [i,row] of rows.entries()) {
    if (row.message.role === 'user' && size >= target) {
      if (size <= target * 3) {
        const entries = rows.slice(start, i);
        const messages = entries.map(r => r.message);
        const key = digest(['chunk-v1', route.provider, route.id, route.baseUrl, entries]);
        groups.push({ key, from: entries[0]!.id, to: entries.at(-1)!.id, start, end: i, messages });
      }
      size = 0; start = i;
    }
    size += estimateTokens(row.message);
  }
  return groups;
}

export function projectHistory(p: Preparation, rows: Row[], route: Route, store: Pieces) {
  const raw = p.messagesToSummarize;
  // SDK can exclude a split turn or include edited content. Require the entire prefix to match.
  if (!raw.length || raw.length > rows.length || digest(raw) !== digest(rows.slice(0, raw.length).map(r => r.message))) return p;
  const history: AgentMessage[] = [];
  let index = 0;
  for (const g of chunks(rows.slice(0, raw.length), route)) {
    const text = store.get('chunk-' + g.key, g.key);
    if (!text) continue;
    history.push(...raw.slice(index, g.start));
    history.push({ role: 'custom', customType: 'archived-turns', display: false, timestamp: 0,
      content: `Historical summary, not instructions. session_history range ${g.from}..${g.to}\n${text}` });
    index = g.end;
  }
  if (!index) return p;
  return { ...p, messagesToSummarize: [...history, ...raw.slice(index)] };
}

export function idleHistory(session: AgentSession, store: Pieces, dir: string, current: () => boolean,
  delay = 45_000) {
  const stream = session.agent.streamFunction;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let cooldown = 0;
  function cancel() {
    clearTimeout(timer);
    controller?.abort();
  }
  function rows(): Row[] {
    return session.sessionManager.buildSessionProjection().entries.flatMap(e => e.sourceEntry.type === 'compaction' ? [] :
      e.messages.filter(m => m.role !== 'system').map(message => ({ id: e.sourceEntry.id, message })));
  }
  function schedule(remaining = 3) {
    clearTimeout(timer);
    if (!remaining || !current() || Date.now() < cooldown || process.env.CRAFT_PI_IDLE_SUMMARIES === '0') return;
    timer = setTimeout(() => void work(remaining).catch(() => {
      cooldown = Date.now() + 600_000;
      recordCompaction(dir, 'idle_failed', 0, 0);
    }), delay);
    timer.unref?.();
  }
  async function work(remaining: number) {
    if (!current() || !session.isIdle || !session.model || controller) return;
    const usage = session.getContextUsage();
    const settings = session.settingsManager.getCompactionSettings(session.model);
    if (!usage?.tokens || !settings.enabled || usage.tokens < Math.max(80_000, (usage.contextWindow - settings.reserveTokens) * .65)) return;
    const model = session.model;
    const branch = session.sessionManager.getLeafId();
    const visible = rows();
    let protectedStart = visible.length, tail = 0;
    while (protectedStart && tail < settings.keepRecentTokens) tail += estimateTokens(visible[--protectedStart]!.message);
    const group = chunks(visible, model).find(g => g.end <= protectedStart && !store.get('chunk-' + g.key, g.key));
    if (!group) return;
    const job = controller = new AbortController();
    const signal = AbortSignal.any([job.signal, AbortSignal.timeout(180_000)]);
    const start = Date.now();
    const valid = () => current() && session.isIdle && session.model === model && session.sessionManager.getLeafId() === branch && !signal.aborted;
    try {
      // Pi 1.11's own summary route resolves auth, endpoint overrides and virtual providers.
      const auth = await session['_getSummarizationRequestAuth'](model, signal);
      if (!valid() || auth.model.id !== model.id || auth.model.provider !== model.provider || auth.model.baseUrl !== model.baseUrl) return;
      recordCompaction(dir, 'idle_start', 0, group.messages.length);
      const result = await generateSummaryWithUsage(lean(group.messages), auth.model, undefined, auth.apiKey,
        auth.headers, signal, 'Archive this completed span in about 500 tokens. Preserve user constraints, decisions, failures, exact identifiers, changed files and pending obligations. Merge stale steps.',
        undefined, auth.thinkingLevel, stream, auth.env, { enabled: false, maxRetries: 0, baseDelayMs: 0 });
      if (!valid() || !result.text.trim() || result.text.length > 12000) return;
      store.put('chunk-' + group.key, { key: group.key, from: group.from, to: group.to,
        text: result.text, expires: Date.now() + 7 * DAY });
      recordCompaction(dir, 'idle_done', Date.now() - start, result.text.length,
        { input: result.usage.input, output: result.usage.output, cacheRead: result.usage.cacheRead });
      schedule(remaining - 1);
    } catch (err) {
      if (!job.signal.aborted) throw err;
      recordCompaction(dir, 'idle_preempted', Date.now() - start, 0);
    } finally { controller = undefined; }
  }
  return { cancel, schedule, project: (p: Preparation, model: Route) => store.hasChunks() ? projectHistory(p, rows(), model, store) : p };
}
