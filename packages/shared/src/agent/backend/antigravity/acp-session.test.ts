import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { AntigravitySession } from './acp-session.ts';

const fixtures: string[] = [];
afterEach(async () => {
  await Promise.all(fixtures.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

async function fakeCli(): Promise<{ cwd: string; executable: string }> {
  const cwd = await mkdtemp(join(tmpdir(), 'craft-acp-test-'));
  fixtures.push(cwd);
  const executable = join(cwd, 'agy.mjs');
  await writeFile(executable, `#!/usr/bin/env node
import { createInterface } from 'node:readline';
const send = body => console.log(JSON.stringify({jsonrpc:'2.0', ...body}));
let waiting;
const options = [{id:'model',category:'model',currentValue:'a',options:[{name:'A',value:'a'},{name:'B',value:'b'}]}];
for await (const line of createInterface({input:process.stdin})) {
  const {id,method,params} = JSON.parse(line);
  switch (method) {
    case 'initialize': send({id,result:{protocolVersion:1,agentInfo:{name:'Antigravity ACP Server',version:'1.6.4'}}}); break;
    case 'session/new': send({id,result:{sessionId:'created',configOptions:options}}); break;
    case 'session/resume': send({id,result:{configOptions:options}}); break;
    case 'session/set_config_option':
      options[0].currentValue = params.value; send({id,result:{configOptions:options}}); break;
    case 'session/prompt':
      if (params.prompt[0]?.text === 'hold') { waiting = id; break; }
      if(waiting){send({id:waiting,result:{stopReason:'end_turn'}});waiting=undefined;}
      send({method:'session/update',params:{sessionId:params.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'收到'}}}});
      send({id,result:{stopReason:'end_turn'}}); break;
    case 'session/cancel':
      if (waiting) send({id:waiting,result:{stopReason:'cancelled'}});
      waiting = undefined; break;
    case 'session/close': send({id,result:{}}); break;
  }
}
`, { mode: 0o700 });
  return { cwd, executable };
}

test('restores a session and streams the next reply after an interrupted turn', async () => {
  const cli = await fakeCli();
  const updates: unknown[] = [];
  const session = await AntigravitySession.open({ ...cli, appVersion: 'test', onUpdate: update => updates.push(update) });
  try {
    expect(session.id).toBe('created');
    expect(session.choices('model').map(model => model.name)).toEqual(['A', 'B']);
    await session.choose('model', 'b');
    const turn = session.prompt([{ type: 'text', text: 'hold' }]);
    await session.cancel();
    expect((await turn).stopReason).toBe('cancelled');
    expect((await session.prompt([{ type: 'text', text: 'next' }])).stopReason).toBe('end_turn');
    expect(updates).toContainEqual({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '收到' } });
  } finally {
    await session.close();
  }
  const resumed = await AntigravitySession.open({ ...cli, appVersion: 'test', previousSessionId: 'created' });
  try {
    expect(resumed.id).toBe('created');
  } finally {
    await resumed.close();
  }
});

test('one follow-up joins a live turn; further messages stay queued', async()=>{
  const cli=await fakeCli(); const updates:unknown[]=[];
  const session=await AntigravitySession.open({...cli,appVersion:'test',onUpdate:u=>updates.push(u)});
  try {
    expect(session.canFollowUp).toBe(false);
    const turn=session.prompt([{type:'text', text:'hold'}]);
    expect(session.follow('correct')).toBe(true);
    expect(session.follow('queue')).toBe(false);
    expect((await turn).stopReason).toBe('end_turn');
    expect(updates).toHaveLength(1);
    expect(session.canFollowUp).toBe(false);
  } finally {await session.close();}
});

test('abort a stalled handshake without waiting for the full initialization timeout',async()=>{
  const cli=await fakeCli();
  await writeFile(cli.executable,'#!/usr/bin/env node\nprocess.stdin.resume();\n');
  const signal=new AbortController();
  const open=AntigravitySession.open({...cli,appVersion:'test',signal:signal.signal});
  setTimeout(()=>signal.abort(),60);
  await expect(open).rejects.toThrow();
},3000);
