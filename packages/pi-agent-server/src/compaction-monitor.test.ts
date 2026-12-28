import { expect, test } from 'bun:test';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { monitorCompaction } from './compaction-monitor.ts';

function fixture(idle = 1000, total = 2000) {
  let emit!: (event: any) => void;
  const phases: string[] = [];
  const streams: ReturnType<typeof createAssistantMessageEventStream>[] = [];
  const session: any = { subscribe(fn: any) { emit = fn; }, agent: { streamFunction() {
    const stream = createAssistantMessageEventStream(); streams.push(stream); return stream;
  } } };
  monitorCompaction(session, phase => phases.push(phase), undefined, idle, total);
  const run = (text = 'abc', signal?: AbortSignal) => session.agent.streamFunction({ id: 'fixture' }, {
    messages: [{ role: 'user', content: [{ type: 'text', text: '<conversation>' + text }] }],
  }, { cacheRetention: 'none', signal });
  const begin = () => emit({ type: 'compaction_start', reason: 'manual' });
  const finish = () => streams.at(-1)!.end({ stopReason: 'stop', content: [{ type: 'text', text: 'checkpoint' }] } as any);
  const delta = () => streams.at(-1)!.push({ type: 'text_delta', delta: 'x' } as any);
  return { phases, streams, run, begin, emit, finish, delta };
}

test('ordinary stream passes through without waiting for result or consuming events', async () => {
  const f = fixture(); const stream = await f.run(); f.delta(); f.finish();
  expect(stream).toBe(f.streams[0]); expect(f.phases).toEqual([]);
  expect((await stream[Symbol.asyncIterator]().next()).value.delta).toBe('x');
});
test('silence releases the caller even when transport ignores abort', async () => {
  const f = fixture(25); f.begin(); await expect(f.run()).rejects.toThrow('stalled');
  f.finish(); const next = f.run(); f.finish(); await next;
  expect(f.phases).toEqual(['history', 'history']);
});
test('progress renews idle timer but cannot extend total deadline', async () => {
  const f = fixture(100, 240); f.begin(); const pending = f.run();
  const beat = setInterval(f.delta, 15);
  try { await expect(pending).rejects.toThrow('time limit'); } finally { clearInterval(beat); f.finish(); }
});
test('stop while provider hangs, then accept a fresh request', async () => {
  const f = fixture(); f.begin(); const abort = new AbortController();
  const first = f.run('abc', abort.signal); abort.abort(); await expect(first).rejects.toThrow('aborted'); f.finish();
  const second = f.run(); f.finish(); await second;
  expect(f.streams.length).toBe(2);
});
test('changed prompt and a committed checkpoint both invalidate reuse', async () => {
  const f = fixture(); f.begin(); const a = f.run(); f.finish(); await a;
  const b = f.run('xyz'); f.finish(); await b;
  f.emit({ type: 'compaction_end', result: {} }); f.begin();
  const c = f.run('xyz'); f.finish(); await c; expect(f.streams.length).toBe(3);
});
test('empty text cannot replace history', async () => {
  const f = fixture(); f.begin(); const first = f.run();
  f.streams[0]!.end({ stopReason: 'stop', content: [] } as any);
  await expect(first).rejects.toThrow('Empty');
});
