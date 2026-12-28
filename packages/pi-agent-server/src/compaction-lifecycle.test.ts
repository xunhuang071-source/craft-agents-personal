import { test, expect } from 'bun:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { convertToLlm, serializeConversation } from '@earendil-works/pi-coding-agent';
import { idleHistory, chunks, projectHistory } from './compaction-idle.ts';
import { lean, paired, Pieces, failureKind } from './compaction-parts.ts';
import { recall } from './session-history.ts';
const route = { id: 'test', provider: 'local', baseUrl: 'http://127.0.0.1' };
const user = (content: string) => ({ role: 'user' as const, content, timestamp: 0 });
const rows = [user('x'.repeat(135000)),user('tail'.repeat(24000)),user('now')].map((message,i)=>({id:`m${i}`,message}));
const prep = { firstKeptEntryId: 'after', messagesToSummarize: rows.map(r => r.message), turnPrefixMessages: [] };

test('parallel split recovers a concurrency rejection only after sibling completes', async () => {
  let n = 0, done = false;
  const parts = await paired(async () => { await Bun.sleep(15); done = true; return 'a'; }, async () => {
    if (++n === 1) { expect(done).toBeFalse(); throw Error('429 concurrent limit'); }
    expect(done).toBeTrue(); return 'b';
  }, undefined, kind => expect(kind).toBe('busy'), false);
  expect(parts).toEqual(['a','b']); expect(n).toBe(2);
  expect(failureKind('context length exceeded')).toBe('size');
  expect(failureKind('socket terminated')).toBe('transport');
});
test('cancellation cannot dispatch a fallback', async () => {
  const c = new AbortController(); let calls = 0;
  await expect(paired(async () => { await Bun.sleep(1); c.abort(); }, async () => { calls++; throw Error('429'); }, c.signal, () => {}, false)).rejects.toThrow();
  expect(calls).toBe(1);
});
test('pieces survive restart only in the same session, before expiry and with identical input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-scope-'));
  try {
    const a = new Pieces(dir, 'A');
    for (const slot of ['history','prefix']) a.put(slot, { key:slot, text:'ok', expires:Date.now()+10000 });
    const b = new Pieces(dir,'A');
    expect(b.get('history','history')).toBe('ok'); expect(b.get('prefix','prefix')).toBe('ok');
    expect(b.get('prefix','changed')).toBeUndefined(); expect(new Pieces(dir,'B').get('history','history')).toBeUndefined();
    b.committed(); expect(new Pieces(dir,'A').get('prefix','prefix')).toBeUndefined();
    expect(readFileSync(join(dir,readdirSync(dir)[0]!), 'utf8')).toBe('{}');
  } finally { rmSync(dir, { recursive:true, force:true }); }
});
test('bounded tool excerpts protect errors, tail, user and original source', () => {
  const tool = { role:'toolResult',toolName:'bash', content:[{ type:'text',text:'a'.repeat(3000)+'\nPASS 60\n'+'b'.repeat(3000) }] };
  const list:any[] = [tool,{...tool,isError:true},...Array(12).fill(tool), user('unchanged')];
  const out:any = lean(list); expect(out[0].content[0].text).toContain('PASS 60'); expect(out[0].content[0].text.length).toBeLessThan(1200);
  expect(out[1]).toBe(list[1]); expect(out.at(-2)).toBe(tool); expect(out.at(-1)).toBe(list.at(-1)); expect(tool.content[0]!.text.length).toBeGreaterThan(6000);
});
test('project only fully covered turns, matching branch, route and message contents', () => {
  const store = new Pieces(); const group = chunks(rows,route)[0]!;
  store.put('chunk-'+group.key,{ key: group.key, text:'archived', expires: Date.now()+10000 });
  const projected = projectHistory(prep, rows, route, store);
  const text = serializeConversation(convertToLlm(projected.messagesToSummarize));
  expect(text.includes('archived')).toBeTrue(); expect(text.includes('x'.repeat(800))).toBeFalse(); expect(text.endsWith('now')).toBeTrue();
  expect(projectHistory(prep, rows, {...route,id:'other'},store)).toBe(prep);
  expect(projectHistory(prep, rows.map(r=>({...r,id:'changed'})),route,store)).toBe(prep);
  expect(projectHistory(prep, rows.slice(1),route,store)).toBe(prep);
});
test('recall walks checkpoint ranges, respects edits and excludes thinking and recursion', () => {
  const branch:any[] = [ {type:'message',id:'a',message:user('old')}, {type:'message',id:'b',message:{ role:'assistant',content:[{type:'thinking',thinking:'private'},{type:'text',text:'decision'}]}},
    {type:'message',id:'c',message:user('next')}, {type:'compaction',id:'s',summary:'## Goal\nrelease v1.23.1',firstKeptEntryId:'c'},
    {type:'context_edit',targetId:'a',replacement:null}, {type:'message',id:'d',message:{role:'toolResult',toolName:'session_history',content:'old'}} ];
  expect(recall(branch,{action:'topics', query:'v1.23.1'}).topics?.[0]?.checkpoints).toEqual(['s']);
  expect(recall(branch,{action:'index'}).page?.[0]?.id).toBe('s');
  expect(recall(branch,{action:'expand',id:'s'}).page?.map(m=>m.id)).toEqual(['b']);
  expect(recall(branch,{action:'read',id:'b'}).text).toBe('decision');
  expect(recall(branch,{action:'search',query:'old'}).total).toBe(0);
  expect(recall(branch,{action:'read',id:'absent'}).error).toBeDefined();
});
for (const preempt of [false,true]) test(`idle routing preempt=${preempt}`, async () => {
  const store = new Pieces(); let signal:AbortSignal | undefined;
  const stream = createAssistantMessageEventStream();
  const fake:any = { isIdle:true,model:route, getContextUsage:()=>({tokens:350000,contextWindow:400000}),
    settingsManager:{getCompactionSettings:()=>({enabled:true, reserveTokens:10000, keepRecentTokens:20000})},
    sessionManager:{getLeafId:()=> 'm2', buildSessionProjection:()=>({entries:rows.map(r=>({sourceEntry:{type:'message',id:r.id},messages:[r.message]}))})},
    _getSummarizationRequestAuth:async()=>({model:route}), agent:{streamFunction:(_:any,ctx:any,options:any)=>{signal=options.signal;return stream;}} };
  const bg = idleHistory(fake,store,'',()=>true,5); bg.schedule(1); await Bun.sleep(40); expect(signal).toBeDefined();
  if (preempt) bg.cancel();
  stream.end({stopReason:'stop',content:[{type:'text',text:'concise'}],usage:{ input:100, output:10,cacheRead:0 }} as any);
  await Bun.sleep(25); expect(signal?.aborted).toBe(preempt); expect(bg.project(prep,route) === prep).toBe(preempt); bg.cancel();
});
