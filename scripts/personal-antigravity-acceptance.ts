// Explicit, opt-in real CLI smoke test. Only synthetic data in fresh workspaces.
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { AntigravityAgent } from '../packages/shared/src/agent/backend/antigravity/agent.ts';
import type { FileAttachment } from '../packages/shared/src/utils/files.ts';
const model = process.argv[2];
if (!model || !process.env.CRAFT_CONFIG_DIR) throw Error('Pass a model and set CRAFT_CONFIG_DIR for the official CLI profile');
async function exercise(index:number) {
  const rootPath = await mkdtemp(join(tmpdir(),'craft-agy-check-'));
  const id=randomUUID(); const marker=randomUUID().slice(0,8);
  const create=()=>new AntigravityAgent({provider:'pi',providerType:'antigravity_acp',model,
    workspace:{id,name:'CLI test',slug:'fixture',rootPath,createdAt:0},session:{id,workingDirectory:rootPath}});
  let agent=create();
  async function run(prompt:string, attachments?:FileAttachment[]) {
    agent.setPermissionMode('safe'); let text='';let errors=0;let complete=0;
    const timer=setTimeout(()=>void agent.abort(),90000);
    try {
      for await(const event of agent.chat(prompt,attachments)) {
        if(event.type==='text_delta') text+=event.text;
        if(event.type==='error'||event.type==='typed_error') errors++;
        if(event.type==='complete') complete++;
      }
      return !errors && complete===1 && text.trim().includes(marker);
    } finally {clearTimeout(timer);}
  }
  try {
    const first=await run('Remember the marker in the attached text. Reply with the marker only. Do not call tools.',
      [{name:'样本 文件.txt',type:'text',mimeType:'text/plain',text:marker,path:join(rootPath,'样本 文件.txt'),size:8}]);
    const sdk=agent.getSessionId();
    await agent['session']?.close(); agent.destroy();
    if(!sdk) throw Error('Missing session id');
    agent=create();agent.setSessionId(sdk);
    const resumed=await run('What was the marker? Reply only with that value. Do not use tools.');
    const sameId=agent.getSessionId()===sdk;
    console.log(JSON.stringify({index,first,resumed,sameId}));
    if(!first||!resumed||!sameId) process.exitCode=1;
  } finally {await agent['session']?.close();agent.destroy();await rm(rootPath,{recursive:true,force:true});}
}
await Promise.all([exercise(1),exercise(2)]);
