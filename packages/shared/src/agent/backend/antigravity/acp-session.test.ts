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
    case 'initialize': send({id,result:{protocolVersion:1}}); break;
    case 'session/new': send({id,result:{sessionId:'created',configOptions:options}}); break;
    case 'session/resume': send({id,result:{configOptions:options}}); break;
    case 'session/set_config_option':
      options[0].currentValue = params.value; send({id,result:{configOptions:options}}); break;
    case 'session/prompt':
      if (params.prompt[0]?.text === 'hold') { waiting = id; break; }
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
