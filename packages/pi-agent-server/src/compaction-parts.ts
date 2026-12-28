import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentMessage } from '@earendil-works/pi-agent-core';

export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Piece = { key: string; text: string; expires: number; from?: string; to?: string };
// Single writer per Pi session, atomic replacement. Store only text, never credentials or thinking.
export class Pieces {
  private file?: string;
  private items: Record<string, Piece> = Object.create(null);
  constructor(dir?: string, scope?: string) {
    if (!dir || !scope) return;
    this.file = join(dir, `.pi-parts-${digest(scope).slice(0, 24)}.json`);
    try {
      if ((statSync(this.file, { throwIfNoEntry: false })?.size ?? Infinity) > 2_000_000) return;
      const data = JSON.parse(readFileSync(this.file, 'utf8'));
      for (const [slot, part] of Object.entries<Piece>(data)) {
        if (/^(history|prefix|chunk-[a-f0-9]{64})$/.test(slot) && part.expires > Date.now() &&
          typeof part.text === 'string' && part.text.trim() && digest([slot, part.key, part.text, part.expires, part.from, part.to]) === data[slot].checksum) this.items[slot] = part;
      }
    } catch { /* Missing or partial cache means a normal model call. */ }
  }
  hasChunks() { return Object.keys(this.items).some(k => k.startsWith('chunk-')); }
  get(slot: string, key: string) {
    const part = this.items[slot];
    return part && part.key === key && part.expires > Date.now() ? part.text : undefined;
  }
  put(slot: string, part: Piece) {
    this.items[slot] = { ...part, checksum: digest([slot, part.key, part.text, part.expires, part.from, part.to]) } as Piece;
    const chunks = Object.keys(this.items).filter(k => k.startsWith('chunk-'));
    for (const k of chunks.slice(0, -32)) delete this.items[k];
    this.flush();
  }
  committed() { delete this.items.history; delete this.items.prefix; this.flush(); }
  private flush() {
    for (const [k,v] of Object.entries(this.items)) if (v.expires <= Date.now()) delete this.items[k];
    if (!this.file) return;
    try {
      const tmp = this.file + '.' + randomUUID();
      writeFileSync(tmp, JSON.stringify(this.items), { mode: 0o600, flag: 'wx' });
      renameSync(tmp, this.file);
    } catch { /* In-memory recovery still works on a read-only disk. */ }
  }
}

export function failureKind(err: unknown) {
  const text = String(err);
  if (/429|too many requests|rate.limit|concurren|overloaded/i.test(text)) return 'busy';
  if (/context.{0,26}(exceed|length|limit|window)|too many tokens|token cap|input too long|413/i.test(text)) return 'size';
  if (/abort|cancel/i.test(text)) return 'cancel';
  if (/stalled|time.?out|timed out|terminated|ECONN|socket|502|503|504/i.test(text)) return 'transport';
  return 'other';
}

// Retain tool call pairs, errors and the nearest results. Only the summary input is projected.
export function lean(messages: AgentMessage[], emergency = false): AgentMessage[] {
  const tail = emergency ? 2 : 12;
  return messages.map((m, i) => {
    if (i >= messages.length - tail || m.role !== 'toolResult' || m.isError || !['bash','read','grep','ls','find','web_fetch'].includes(m.toolName)) return m;
    if (m.content.length !== 1 || m.content[0]?.type !== 'text') return m;
    const value = m.content[0].text;
    const cap = emergency ? 350 : 950;
    if (value.length < cap + 160) return m;
    const important = value.split('\n').filter(x => /\b(error|fail(?:ed)?|warning|pass(?:ed)?|exception|commit|version|exit code)\b/i.test(x)).slice(-6).join('\n');
    const text = [value.slice(0, cap * .35), `[excerpt of ${value.length} chars; use session_history to recall]`, important.slice(-Math.floor(cap * .3)), value.slice(-Math.floor(cap * .35))].join('\n');
    return { ...m, content: [{ type: 'text', text }] };
  });
}

export async function paired<T>(history: () => Promise<T>, prefix: () => Promise<T>, signal: AbortSignal | undefined,
  note: (reason: string) => void, serial: boolean) {
  const run = async (fn: () => Promise<T>) => { signal?.throwIfAborted(); return fn(); };
  if (serial) return [await run(history), await run(prefix)];
  const jobs = [history, prefix];
  const results = await Promise.allSettled(jobs.map(run));
  signal?.throwIfAborted();
  const parts: T[] = [];
  for (const [index, res] of results.entries()) {
    if (res.status === 'fulfilled') { parts.push(res.value); continue; }
    const kind = failureKind(res.reason);
    note(kind);
    if (kind !== 'busy') throw res.reason;
    // Retry only after both streams have closed. The SDK handles ordinary transport retries.
    parts.push(await run(jobs[index]!));
  }
  return parts;
}
