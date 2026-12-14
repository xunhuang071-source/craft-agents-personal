#!/usr/bin/env python3
"""Measure and exercise a signed Craft app with a mock CLI and isolated settings."""
import json
import pathlib
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import uuid
from playwright.sync_api import sync_playwright

app=pathlib.Path(sys.argv[1]); data=pathlib.Path(sys.argv[2]); node=shutil.which('node')
candidate='--candidate' in sys.argv[3:]
with tempfile.TemporaryDirectory(prefix='craft-agy-ui-') as scratch:
 root=pathlib.Path(scratch); config=root/'config'; work=root/'workspace'; bindir=root/'.local/bin'; config.mkdir(); work.mkdir(); bindir.mkdir(parents=True)
 model={'slug':'antigravity-local','name':'Antigravity','providerType':'antigravity_acp','authType':'none','createdAt':1,'midStreamBehavior':'queue','models':[{'id':'fixture','name':'Fixture','supportsImages':True}], 'defaultModel':'fixture'}
 wid=str(uuid.uuid4()); (config/'config.json').write_text(json.dumps({'setupDeferred':True,'llmConnections':[model],'defaultLlmConnection':'antigravity-local','workspaces':[{'id':wid,'name':'ACP fixture','slug':'fixture','rootPath':str(work)}],'activeWorkspaceId':wid}))
 (config/'preferences.json').write_text(json.dumps({'locale':'en'}))
 stamps=root/'stamps.jsonl'; runner=bindir/'agy'
 runner.write_text('#!'+node+'\n'+r'''
const {createInterface}=require('node:readline'); const fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'../..');
const timefile=require('node:path').join(root,'stamps.jsonl');
const trace=(kind,value)=>fs.appendFileSync(root+'/trace.jsonl',JSON.stringify({kind,value,t:Date.now()})+'\n');
const send=body=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...body})+'\n');
const options=[{id:'m',category:'model',currentValue:'fixture',options:[{name:'Fixture',value:'fixture'}]},{id:'p',category:'mode',currentValue:'default',options:[{name:'default',value:'default'}]}];
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let active=null; let ignoreStop=false;
const update=(sessionId,update,key)=>{if(key)fs.appendFileSync(timefile,JSON.stringify([key,Date.now()])+'\n');send({method:'session/update',params:{sessionId,update}})};
async function run(id,params){
 const sid=params.sessionId;
 const text=params.prompt[0]?.text??'';
 if(text.startsWith('/compact')){
  trace('compact',text === '/compact' && params.prompt.length === 1);
  if (text!=='/compact') {send({id,error:{code:-32602,message:'Unexpected appended context'}});return;}
  if(fs.existsSync(root+'/silent-compact')){
   update(sid,{sessionUpdate:'usage_update',used:960,size:1000});
   send({id,result:{stopReason:'end_turn'}});return;
  }
  update(sid,{sessionUpdate:'compaction_update',status:'in_progress'});
  update(sid,{sessionUpdate:'usage_update',used:850,size:1000});
  await sleep(350);update(sid,{sessionUpdate:'compaction_update',status:'completed'});
  await sleep(350);update(sid,{sessionUpdate:'usage_update',used:110,size:1000});
  send({id,result:{stopReason:'end_turn'}});return;
 }
 if (text.includes('TEST RESTORE CONTEXT')) {
  update(sid,{sessionUpdate:'usage_update',used:110,size:1000});
  update(sid,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'fixture restored snapshot'}});
  send({id,result:{stopReason:'end_turn'}});return;
 }
 if(text.includes('TEST AUTO COMPACT')) {
  update(sid,{sessionUpdate:'compaction_update',compactionId:'auto',status:'in_progress'});
  update(sid,{sessionUpdate:'usage_update',used:950,size:1000});
  update(sid,{sessionUpdate:'compaction_update',compactionId:'auto',status:'completed'});
  update(sid,{sessionUpdate:'compaction_update',compactionId:'auto',status:'completed'});
  update(sid,{sessionUpdate:'usage_update',used:950,size:1000});
  await sleep(200);
  update(sid,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'fixture resumed after auto compact'}});
  update(sid,{sessionUpdate:'usage_update',used:120,size:1000});
  send({id,result:{stopReason:'end_turn'}});return;
 }
 if(text.includes('TEST NO COMPACT CAPABILITY')) {
  update(sid,{sessionUpdate:'available_commands_update',availableCommands:[]});
  update(sid,{sessionUpdate:'usage_update',used:870,size:1000});
  update(sid,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'fixture usage without compact capability'}});
  send({id,result:{stopReason:'end_turn'}});return;
 }
 if(text.includes('TEST STOP ACK') || text.includes('TEST STOP TIMEOUT')) {
  ignoreStop=text.includes('TEST STOP TIMEOUT');
  update(sid,{sessionUpdate:'tool_call',toolCallId:ignoreStop?'pending-timeout':'pending-ack',title:ignoreStop?'pending-timeout':'pending-ack',kind:'edit',status:'in_progress'});
  update(sid,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:ignoreStop?'fixture timeout partial':'fixture ack partial'}});
  return;
 }
 if(text.includes('TEST RESUME')){
  update(sid,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'fixture resumed original context'}});
  send({id,result:{stopReason:'end_turn'}});return;
 }
 if(text.includes('TEST DISTINCT MESSAGES')) {
  update(sid,{sessionUpdate:'agent_message_chunk',messageId:'fixture-a',content:{type:'text',text:'fixture first message'}});
  update(sid,{sessionUpdate:'agent_message_chunk',messageId:'fixture-b',content:{type:'text',text:'fixture second message'}});
  send({id,result:{stopReason:'end_turn'}});return;
 }
 if(text.includes('TEST PROTOCOL ERROR')){
  update(sid,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'fixture failed partial'}});
  send({id,error:{code:-32603,message:'Synthetic failed prompt'}});return;
 }
 update(sid,{sessionUpdate:'available_commands_update',availableCommands:[{name:'compact',description:'Summarize'}]});
 update(sid,{sessionUpdate:'usage_update',used:850,size:1000});
 for(let n=1;n<=24;n++){
  if(active!==id)return;
  const name='fixture-'+String(n).padStart(2,'0');
  if(n%3===0){update(sid,{sessionUpdate:'tool_call',toolCallId:name,title:name,kind:'read',status:'in_progress'},name);
    await sleep(130); update(sid,{sessionUpdate:'tool_call_update',toolCallId:name,status:'completed'}, name+':done');}
  else update(sid,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:name+' '}},name);
  await sleep(130);
 }
 await sleep(700); send({id,result:{stopReason:'end_turn'}});
}
if(process.argv.includes('--version')){console.log('agy 1.5.27');process.exit(0)}
const rl=createInterface({input:process.stdin});
rl.on('line',line=>{const {id,method,params}=JSON.parse(line);switch(method){
 case 'initialize':send({id,result:{protocolVersion:1}});break;
 case 'session/new':case 'session/resume':
  trace(method,params.sessionId??null);
  if(method==='session/resume'&&fs.existsSync(root+'/refuse-resume')){send({id,error:{code:-32002,message:'Session not found'}});break;}
  send({id,result:{sessionId:params.sessionId??'fixture-native',configOptions:options}});break;
 case 'session/set_config_option':send({id,result:{configOptions:options}});break;
 case 'session/prompt':active=id;void run(id,params);break;
 case 'session/cancel':
  trace('cancel',ignoreStop);
  if(ignoreStop){setTimeout(()=>update(params.sessionId,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'fixture stale event should be dropped'}}),150);break;}
  if(active)send({id:active,result:{stopReason:'cancelled'}});active=null;break;
 case 'session/close':send({id,result:{}});break;
}});
''');runner.chmod(0o700)
 with socket.socket() as sock: sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
 log=root/'electron.log'
 with log.open('wb') as output:
  proc=subprocess.Popen([str(app/'Contents/MacOS/Craft Agents'),f'--user-data-dir={root}/electron',f'--remote-debugging-port={port}','--remote-debugging-address=127.0.0.1'],cwd=root,env={'HOME':str(root),'USERPROFILE':str(root),'CRAFT_CONFIG_DIR':str(config),'PATH':str(bindir)+':/usr/bin:/bin:/usr/sbin:/sbin','TMPDIR':tempfile.gettempdir(),'AGY_FIXTURE_EVENTS':str(stamps)},stdout=output,stderr=output)
  try:
   url=f'http://127.0.0.1:{port}'
   for _ in range(130):
    try:
     with urllib.request.urlopen(url+'/json/version',timeout=.3): break
    except OSError:
     if proc.poll() is not None: raise RuntimeError('Electron exited')
     time.sleep(.1)
   with sync_playwright() as p:
    browser=p.chromium.connect_over_cdp(url); context=browser.contexts[0]; page=next((x for x in context.pages if '/renderer/index.html' in x.url),None)
    if page is None:
     for _ in range(60):
      page=next((x for x in context.pages if '/renderer/index.html' in x.url),None)
      if page: break
      time.sleep(.1)
    assert page,[(x.url) for x in context.pages]
    page.wait_for_function('Boolean(window.electronAPI?.getSessions)',timeout=15000)
    page.bring_to_front()
    page.get_by_role('button',name=re.compile(r'新建会话|New Session',re.I)).first.wait_for(timeout=10000)
    page.evaluate("window.dispatchEvent(new CustomEvent('craft-agent-navigate',{detail:{route:'action/new-session?name=ACP%20fixture',skipAutoSelect:false}}))")
    sid=None
    for _ in range(60):
     sid=page.evaluate("async () => (await window.electronAPI.getSessions()).find(row=>row.name==='ACP fixture')?.id ?? null")
     if sid: break
     time.sleep(.1)
    assert sid, page.url
    page.evaluate("sid=>window.dispatchEvent(new CustomEvent('craft-agent-navigate',{detail:{route:'allSessions/session/'+sid}}))",sid)
    editor=page.locator('[contenteditable="true"][role="textbox"]').last
    try: editor.wait_for(timeout=8000)
    except Exception:
     print(page.url, page.locator('body').inner_text()[-3500:],page.locator('[contenteditable]').count(),flush=True); raise
    page.evaluate(r'''() => {
      window.__agyVisible={}; window.__agyFrames={};
      const activeToolCards = new Map();
      const probe = () => {
        const now = Date.now();
        for (const match of document.body.innerText.matchAll(/fixture-\d\d/g)) window.__agyVisible[match[0]] ??= now;
        for (const button of document.querySelectorAll('button')) {
          const match = button.innerText.match(/(fixture-\d\d)\.\.\./);
          if (match) activeToolCards.set(match[1], button);
        }
        for (const [key, button] of activeToolCards) {
          if (/steps completed|步骤已完成|步驟已完成/i.test(button.innerText)) window.__agyVisible[key+':done'] ??= now;
        }
      };
      new MutationObserver(probe).observe(document.body,{subtree:true,childList:true,characterData:true});
      const paint=()=>{for(const key in window.__agyVisible)window.__agyFrames[key]??=Date.now();requestAnimationFrame(paint)};requestAnimationFrame(paint);
    }''')
    editor.fill('Run local ACP fixture')
    page.locator('[data-tutorial="send-button"]').last.click()
    page.wait_for_function("window.__agyFrames['fixture-23'] !== undefined",timeout=14000)
    page.wait_for_timeout(680)
    shown=page.evaluate('window.__agyFrames')
    receipt=dict(json.loads(line) for line in stamps.read_text().splitlines())
    assert len(receipt)==32, (receipt,shown)
    results={'text': [], 'toolStarted': [], 'toolCompleted': []}
    for key, stamp in receipt.items():
     if key.endswith(':done'):
      kind='toolCompleted'
     elif int(key[-2:])%3==0:
      kind='toolStarted'
     else:
      kind='text'
     results[kind].append(shown[key]-stamp if key in shown else None)
    page.wait_for_function('() => !!document.querySelector("[data-tutorial=send-button]")',timeout=7000)
    msg=page.evaluate('async sid=>(await window.electronAPI.getSessionMessages(sid)).messages.map(({type,role,turnId,toolName,content})=>({type,role,turnId,toolName,length:content?.length}))',sid)
    report={'from':'fixture write to first animation frame after DOM update','samples':results,'completed':msg}
    if candidate:
     assert all(sum(x is not None and 0<=x<=250 for x in samples)/len(samples)>=.95 for samples in results.values()),results
     def state(): return page.evaluate('sid=>window.electronAPI.getSessionMessages(sid)',sid)
     def messages(): return state()['messages']
     def wait_for(check,seconds=8):
      deadline=time.monotonic()+seconds
      while time.monotonic()<deadline:
       value=check()
       if value: return value
       time.sleep(.06)
      raise AssertionError('Condition did not settle')
     def received(text): return any(text in m.get('content','') for m in messages())
     def send_test(text): page.evaluate('([sid,text])=>window.electronAPI.sendMessage(sid,text)',[sid,text])
     def idle(): return not state()['isProcessing']
     initial = messages()
     assert sum(m.get('toolStatus') == 'completed' for m in initial) == 8
     ordered = re.findall(r'fixture-\d\d', ' '.join(
      m.get('toolName', '') if m['role'] == 'tool' else m['content'] for m in initial))
     assert ordered == [f'fixture-{n:02}' for n in range(1, 25)], ordered
     assert state()['tokenUsage']['contextUsage']['usedTokens']==850
     assert state()['tokenUsage']['contextUsage']['canCompact'] is True
     page.get_by_role('button',name='85%',exact=True).click()
     wait_for(lambda: any(m.get('statusType')=='compaction_complete' for m in messages()))
     wait_for(idle)
     assert state()['tokenUsage']['contextUsage']['usedTokens'] is None
     assert state()['tokenUsage']['contextUsage']['isStale'] is True
     assert sum(m.get('statusType')=='compaction_complete' for m in messages())==1
     assert any(x['kind']=='compact' and x['value'] is True for x in map(json.loads,(root/'trace.jsonl').read_text().splitlines()))
     send_test('TEST RESTORE CONTEXT')
     wait_for(lambda: received('fixture restored snapshot') and idle())
     assert state()['tokenUsage']['contextUsage']['usedTokens']==110
     assert state()['tokenUsage']['contextUsage']['isStale'] is False
     send_test('TEST AUTO COMPACT')
     wait_for(lambda: received('fixture resumed after auto compact') and idle())
     assert sum(m.get('statusType')=='compaction_complete' for m in messages())==2
     assert state()['tokenUsage']['contextUsage']['usedTokens']==120
     page.wait_for_function("() => document.body.innerText.split('Conversation Compacted').length === 3")
     page.reload()
     page.wait_for_function("() => document.body.innerText.split('Conversation Compacted').length === 3")
     (root/'silent-compact').touch()
     send_test('/compact')
     wait_for(lambda: received('Antigravity finished /compact. Waiting for updated context usage.') and idle())
     assert sum(m.get('statusType')=='compaction_complete' for m in messages())==2
     assert state()['tokenUsage']['contextUsage']['usedTokens'] is None
     assert state()['tokenUsage']['contextUsage']['isStale'] is True
     send_test('TEST NO COMPACT CAPABILITY')
     wait_for(lambda: received('fixture usage without compact capability') and idle())
     assert state()['tokenUsage']['contextUsage']['canCompact'] is False
     assert page.get_by_role('button',name='87%',exact=True).is_disabled()
     def stop_test(test,part,timeout):
      send_test(test)
      page.get_by_text(part,exact=True).first.wait_for(timeout=7000)
      started=time.monotonic()
      page.evaluate('sid=>window.electronAPI.cancelProcessing(sid)',sid)
      wait_for(idle,seconds=14)
      elapsed=time.monotonic()-started
      within_bound = 9.8 <= elapsed < 12.5 if timeout else elapsed < 2
      assert within_bound, elapsed
      assert received(part) and received('This response is incomplete.')
      assert not received('fixture stale event should be dropped')
      name='pending-timeout' if timeout else 'pending-ack'
      assert any(m.get('toolName')==name and 'outcome unconfirmed' in m.get('toolResult','') for m in messages()),name
      return round(elapsed*1000)
     report['stops']={'confirmedMs':stop_test('TEST STOP ACK','fixture ack partial',False),'deadlineMs':stop_test('TEST STOP TIMEOUT','fixture timeout partial',True)}
     (root/'refuse-resume').touch()
     send_test('TEST RESUME refusal')
     wait_for(lambda: received('Could not resume the Antigravity conversation.') and idle())
     (root/'refuse-resume').unlink()
     send_test('TEST RESUME after error')
     wait_for(lambda: received('fixture resumed original context') and idle())
     trace=list(map(json.loads,(root/'trace.jsonl').read_text().splitlines()))
     assert sum(x['kind']=='session/new' for x in trace)==1,trace
     assert [x['value'] for x in trace if x['kind']=='session/resume']==['fixture-native']*2,trace
     send_test('TEST PROTOCOL ERROR')
     wait_for(lambda: received('fixture failed partial') and idle())
     assert received('Antigravity rejected the ACP request'),messages()
     assert sum(m.get('content')=='This response is incomplete.' for m in messages())==3
     send_test('TEST DISTINCT MESSAGES')
     wait_for(lambda: received('fixture second message') and idle())
     assert [m['content'] for m in messages() if m.get('role')=='assistant'][-2:]==['fixture first message','fixture second message']
     transcript = work / 'sessions' / sid / 'session.jsonl'
     def saved():
      if not transcript.exists(): return False
      return sum(json.loads(line).get('content')=='This response is incomplete.' for line in transcript.read_text().splitlines())==3
     wait_for(saved)
     report['passed']=['flat and interleaved live text', 'tool completion', 'manual and automatic native compact with fresh window usage', 'completion history after reload', 'silent native compact without false confirmation', 'compact capability unavailable', 'confirmed stop', 'stop deadline and uncertain result', 'late chunk filtered', 'explicit failed resume and original session restored', 'partial text persisted on failure', 'separate provider messages']
    data.write_text(json.dumps(report,indent=2));print(json.dumps(report),flush=True)
  except Exception:
   print(log.read_text(errors='replace')[-5000:],file=sys.stderr)
   raise
  finally:
   proc.terminate()
   try: proc.wait(timeout=6)
   except subprocess.TimeoutExpired: proc.kill();proc.wait()
