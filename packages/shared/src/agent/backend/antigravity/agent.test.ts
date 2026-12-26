import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpClientPool } from '../../../mcp/mcp-pool.ts';
import { McpPoolServer } from '../../../mcp/pool-server.ts';
import { EventQueue } from '../event-queue.ts';
import { AntigravityAgent } from './agent.ts';

const sourceTool = 'mcp__fixture__fetch';
const callTool = 'mcp__call_tool';

async function testSource(run: (context: {
  agent: AntigravityAgent;
  guide: string;
  callSource: () => Promise<{ content: string; isError: boolean }>;
}) => Promise<void>) {
  const workspace = await mkdtemp(join(tmpdir(), 'craft-acp-source-guide-'));
  const guide = join(workspace, 'sources', 'fixture', 'guide.md');
  const server = { type: 'http', url: 'http://localhost:1' } as const;
  const pool = {
    sync: async () => [],
    disconnectAll: async () => {},
    getProxyToolDefs: (slugs: string[]) => slugs.includes('fixture')
      ? [{ name: sourceTool, description: 'Read fixture', inputSchema: { type: 'object' } }]
      : [],
    callTool: async () => ({ content: 'Fixture data', isError: false }),
  } as unknown as McpClientPool;
  const agent = new AntigravityAgent({
    provider: 'pi',
    providerType: 'antigravity_acp',
    workspace: { id: workspace, name: 'Fixture', slug: 'fixture', rootPath: workspace, createdAt: 0 },
    mcpPool: pool,
  });
  try {
    await mkdir(join(workspace, 'sources', 'fixture'), { recursive: true });
    await writeFile(guide, 'Read fixture data using the fetch tool.');
    await agent.setSourceServers({ fixture: server }, {}, ['fixture']);
    agent.setPermissionMode('allow-all');
    agent['queue'] = new EventQueue();
    await run({ agent, guide, callSource: () => agent['executeCraftTool'](callTool, { name: sourceTool, arguments: {} }) });
  } finally {
    agent.destroy();
    await rm(workspace, { recursive: true, force: true });
  }
}

test('agy read_file with Path unlocks the first Craft MCP call and respects a disabled source', async () => {
  await testSource(async ({ agent, callSource }) => {
    agent['receiveUpdate']({ sessionUpdate: 'tool_call', toolCallId: 'read', title: 'read_file',
      kind: 'read', rawInput: { Path: 'sources/fixture/guide.md' } });
    agent['receiveUpdate']({ sessionUpdate: 'tool_call_update', toolCallId: 'read', status: 'completed' });
    expect(await callSource()).toEqual({ content: 'Fixture data', isError: false });
    await agent.setSourceServers({}, {}, []);
    expect((await callSource()).isError).toBe(true);
  });
});

test('agy can report a successful read location in a later update', async () => {
  await testSource(async ({ agent, guide, callSource }) => {
    agent['receiveUpdate']({ sessionUpdate: 'tool_call', toolCallId: 'read', kind: 'read' });
    agent['receiveUpdate']({ sessionUpdate: 'tool_call_update', toolCallId: 'read', locations: [{ path: guide }] });
    agent['receiveUpdate']({ sessionUpdate: 'tool_call_update', toolCallId: 'read', status: 'completed' });
    expect(await callSource()).toEqual({ content: 'Fixture data', isError: false });
  });
});

test('an existing session discovers a new MCP source and drops it when disabled', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'craft-acp-live-source-'));
  const guide = join(workspace, 'sources', 'atlas', 'guide.md');
  const token = 'atlas-fixture';
  const fixture = new McpPoolServer({
    getProxyToolDefs: () => [{ name: 'mcp__fetch-record', description: 'Fetch a record', inputSchema: { type: 'object', properties: {} } }],
    callTool: async () => ({ content: 'Atlas record', isError: false }),
  } as unknown as McpClientPool, { token });
  const pool = new McpClientPool();
  const agent = new AntigravityAgent({
    provider: 'pi', providerType: 'antigravity_acp', mcpPool: pool,
    workspace: { id: workspace, name: 'Fixture', slug: 'fixture', rootPath: workspace, createdAt: 0 },
  });
  try {
    await mkdir(join(workspace, 'sources', 'atlas'), { recursive: true });
    await writeFile(guide, 'Use the fetch-record tool.');
    const url = await fixture.start();
    agent.setPermissionMode('allow-all');
    const name = 'mcp__atlas__fetch-record';
    const search = () => agent['executeCraftTool']('mcp__search_tools', { query: name });
    const call = () => agent['executeCraftTool'](callTool, { name, arguments: {} });
    agent['queue'] = new EventQueue();
    expect((await search()).content).toBe('[]');
    agent['queue'] = undefined;

    await agent.setSourceServers({ atlas: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } }, {}, ['atlas']);
    agent['queue'] = new EventQueue();
    expect(JSON.parse((await search()).content)[0].name).toBe(name);
    expect((await call()).content).toContain('You must read the source guide');
    agent['receiveUpdate']({ sessionUpdate: 'tool_call', toolCallId: 'read', kind: 'read', rawInput: { Path: guide } });
    agent['receiveUpdate']({ sessionUpdate: 'tool_call_update', toolCallId: 'read', status: 'completed' });
    expect(await call()).toEqual({ content: 'Atlas record', isError: false });
    agent['queue'] = undefined;

    await agent.setSourceServers({}, {}, []);
    agent['queue'] = new EventQueue();
    expect((await search()).content).toBe('[]');
    expect((await call()).isError).toBe(true);
  } finally {
    agent.destroy();
    await pool.disconnectAll();
    await fixture.stop();
    await rm(workspace, { recursive: true, force: true });
  }
});

test('a failed read does not satisfy the data source guide requirement', async () => {
  await testSource(async ({ agent, guide, callSource }) => {
    agent['receiveUpdate']({ sessionUpdate: 'tool_call', toolCallId: 'read', kind: 'read', rawInput: { Path: guide } });
    agent['receiveUpdate']({ sessionUpdate: 'tool_call_update', toolCallId: 'read', status: 'failed' });
    const result = await callSource();
    expect(result.isError).toBe(true);
    expect(result.content).toContain('You must read the source guide');
  });
});

import { mergeSessionScopedToolCallbacks, unregisterSessionScopedToolCallbacks } from '../../session-scoped-tool-callback-registry.ts';

test('ACP contacts the current group and authorized mentions, preserving queue and permissions', async () => {
  await testSource(async ({ agent }) => {
    const sid = agent['_sessionId'];
    const name = 'mcp__session__send_agent_message';
    const reports: string[] = [];
    let groupOwnerId: string | undefined = 'owner';
    mergeSessionScopedToolCallbacks(sid, {
      getSessionInfoFn: () => ({ id: sid, name: 'Neon', status: 'todo', labels: [], permissionMode: 'allow-all', createdAt: 0, isActive: true, groupOwnerId }),
      sendAgentMessageFn: async (id, message) => { reports.push(id + message); return { delivery: 'queued' }; },
    });
    try {
      const send = (sessionId: string) => agent['executeCraftTool'](callTool, { name, arguments: { sessionId, message: 'review complete' } });
      expect((await agent['executeCraftTool']('mcp__search_tools', { query: 'send_agent_message' })).content).toContain(name);
      expect((await send('owner')).content).toContain('queued');
      expect(reports[0]).toContain('review complete');
      expect(reports[0]).toContain(sid);
      mergeSessionScopedToolCallbacks(sid, { canContactReferenceFn: id => id === 'mentioned' });
      expect((await send('mentioned')).content).toContain('queued');
      expect((await send('unrelated')).isError).toBe(true);
      groupOwnerId = undefined;
      expect((await send('owner')).isError).toBe(true);
      groupOwnerId = 'new-owner';
      expect((await send('owner')).isError).toBe(true);
      expect((await send('new-owner')).isError).toBe(false);
      agent.setPermissionMode('safe');
      expect((await send('new-owner')).isError).toBe(true);
      expect(reports.length).toBe(3);
    } finally { unregisterSessionScopedToolCallbacks(sid); }
  });
});

test('tool snapshots survive a late completion, suppress duplicates and redact credentials', async () => {
  await testSource(async ({agent}) => {
    const update = (params: Record<string, unknown>) => agent['receiveUpdate']({ sessionUpdate: 'tool_call_update', toolCallId: 't', ...params });
    update({title:'lookup', status:'in_progress', rawInput:{password:'do-not-store'}, content:[{type:'content',content:{type:'text',text:'answer=42 token=hidden'}}]});
    update({status:'completed'});
    update({status:'completed'});
    const queue = agent['queue']!;
    queue.complete();
    const events = await Array.fromAsync(queue.drain());
    expect(events.filter(e=>e.type==='tool_result')).toHaveLength(1);
    expect(JSON.stringify(events)).toContain('answer=42');
    expect(JSON.stringify(events)).not.toMatch(/do-not-store|hidden/);
  });
});

test('end_turn does not close the queue before the foreground tool and trailing text', async () => {
  await testSource(async ({agent}) => {
    const session = {prompt:async()=>{
      agent['receiveUpdate']({sessionUpdate:'tool_call',toolCallId:'a',title:'read',status:'in_progress'});
      setTimeout(()=>{
        agent['receiveUpdate']({sessionUpdate:'tool_call_update',toolCallId:'a',status:'completed',rawOutput:'late result'});
        agent['receiveUpdate']({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'late reply'}});
      }, 20);
      return {stopReason:'end_turn'};
    }};
    await agent['sendPrompt'](session as never, []);
    const queue=agent['queue']!; queue.complete();
    const events=await Array.fromAsync(queue.drain());
    expect(events.map(e=>e.type)).toEqual(['tool_start','status','tool_result','text_delta']);
    expect(JSON.stringify(events)).toContain('late result');
  });
});

test('Craft child dispatch uses the host and rejects malformed requests and safe mode', async () => {
  await testSource(async ({agent}) => {
    const calls:string[]=[];
    agent.onSpawnSession=async request=>{calls.push(request.prompt); return {sessionId:'child-1'} as never;};
    const spawn=(args:Record<string, unknown>)=>agent['executeCraftTool'](callTool,{name:'mcp__session__spawn_session',arguments:args});
    expect((await spawn({prompt:'check',permissionMode:'invalid'})).isError).toBe(true);
    expect((await spawn({prompt:'check'})).content).toContain('child-1');
    agent.setPermissionMode('safe');
    expect((await spawn({prompt:'denied'})).isError).toBe(true);
    expect(calls).toEqual(['check']);
  });
});

test('background task listing is limited to the current session and its own children',async()=>{
  await testSource(async ({agent})=>{
    const sid=agent['_sessionId'];
    mergeSessionScopedToolCallbacks(sid,{listBackgroundTasksFn:()=>[]});
    try {
      const list=(sessionId:string)=>agent['executeCraftTool']('mcp__session__list_background_tasks',{sessionId});
      expect((await list(sid)).isError).toBe(false);
      expect((await list('foreign')).isError).toBe(true);
    } finally {unregisterSessionScopedToolCallbacks(sid);}
  });
});

test('reconnect before delivery only, never replay an uncertain prompt', async () => {
  await testSource(async ({agent}) => {
    let opens=0, prompts=0;
    const fake={choices:()=>[],choose:async()=>{},close:async()=>{},prompt:async()=>{prompts++; throw Error('connection closed after submit');}};
    agent['openProviderSession']=async()=>{ if (++opens===1) throw Error('CLI closed'); return fake as never; };
    agent['queue']=undefined;
    const events=await Array.fromAsync(agent.chat('test'));
    expect(opens).toBe(2); expect(prompts).toBe(1);
    expect(events.filter(e=>e.type==='error')).toHaveLength(1);
    expect(events.filter(e=>e.type==='complete')).toHaveLength(1);
  });
});

test('a CLI usage report does not certify manual compression',async()=>{
  await testSource(async ({agent})=>{
    agent['queue']=undefined;
    agent['openProviderSession']=async()=>({choices:()=>[],choose:async()=>{},close:async()=>{},prompt:async()=>{
      agent['receiveUpdate']({sessionUpdate:'usage_update',used:23000,size:100000});
      return {stopReason:'end_turn'};
    }} as never);
    const events=await Array.fromAsync(agent.chat('/compact'));
    expect(events.some(e=>e.type==='context_usage' && e.contextUsage.usedTokens===23000)).toBe(true);
    expect(events.filter(e=>e.type==='compaction_unconfirmed')).toHaveLength(1);
    expect(events.some(e=>e.type==='compaction_failed')).toBe(false);
  });
});

test('source activation must recheck its guide and disabled tools cannot run',async()=>{
  await testSource(async ({agent,guide,callSource})=>{
    const config={slug:'fixture',name:'Fixture',enabled:true};
    agent.setAllSources([{config} as never]);
    await agent.setSourceServers({}, {}, []);
    let attempts=0;
    agent.onSourceActivationRequest=async slug=>{
      attempts++;
      await agent.setSourceServers({fixture:{type:'http',url:'http://localhost:1'}},{},[slug]);
      return true;
    };
    agent['setCurrentTurnUserMessage']('no explicit source');
    expect((await callSource()).isError).toBe(true); expect(attempts).toBe(0);
    agent['setCurrentTurnUserMessage']('read fixture');
    expect((await callSource()).isError).toBe(true); expect(attempts).toBe(1);
    agent['receiveUpdate']({sessionUpdate:'tool_call',kind:'read',toolCallId:'read',rawInput:{Path:guide},status:'completed'});
    expect((await callSource()).content).toBe('Fixture data');
  });
});

test('ACP session info forwards reference queries only through the bound host', async()=>{
  await testSource(async({agent})=>{
    const sid=agent['_sessionId']; const tool='mcp__session__get_session_info';
    mergeSessionScopedToolCallbacks(sid,{getSessionInfoFn:(id,q,offset)=>{
      if(id && !(id==='granted'&&q==='selected'&&offset===2))return null;
      return {id:id??sid,name:'sample',labels:[],status:'read',createdAt:1,permissionMode:'safe',isActive:true};
    }});
    try{
      const query=(sessionId:string)=>agent['executeCraftTool'](tool,{sessionId,referenceQuery:'selected',referenceOffset:2});
      expect((await query('granted')).isError).toBe(false);
      expect((await query('unrelated')).isError).toBe(true);
      expect((await agent['executeCraftTool'](tool,{sessionId:'granted'})).isError).toBe(true);
    }finally{unregisterSessionScopedToolCallbacks(sid)}
  });
});
