#!/usr/bin/env python3
"""Exercise the signed auxiliary candidate with isolated settings and a loopback model server."""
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

app=pathlib.Path(sys.argv[1]).resolve(); data=pathlib.Path(sys.argv[2]); node=shutil.which('node')
candidate='--candidate' in sys.argv[3:]
with tempfile.TemporaryDirectory(prefix='craft-agy-ui-') as scratch:
 root=pathlib.Path(scratch); config=root/'config'; work=root/'workspace'; bindir=root/'.local/bin'; config.mkdir(); work.mkdir(); bindir.mkdir(parents=True)
 import threading,http.server
 calls=[];reject=[];tools=[];large=[]
 class Mock(http.server.BaseHTTPRequestHandler):
  def do_POST(self):
   q=json.loads(self.rfile.read(int(self.headers['Content-Length'])));calls.append(q['model']); print('called',q['model'],flush=True)
   if reject and q['model']=='luna-model':
    self.send_error(400);return
   self.send_response(200); self.send_header('Content-Type','text/event-stream');self.end_headers()
   if q['model']=='primary-model' and tools:
    tool=next(x['function']['name'] for x in q['tools'] if x['function']['name'].endswith('call_llm'))
    chunks=[({'role':'assistant','tool_calls':[{'index':0,'id':'call_'+uuid.uuid4().hex[:8],'type':'function','function':{'name':tool,'arguments':json.dumps(tools.pop())}}]},None),({},'tool_calls')]
   else: chunks=[({'role' :'assistant','content':('word '*14500 if q['model']=='luna-model' and large and large.pop() else 'Project Overview' if q['model']=='luna-model' else 'Main response')},None),({},'stop')]
   for d,f in chunks:
    r={'id':'chatcmpl-1','object':'chat.completion.chunk','created':123,'model':q['model'],'choices':[{'index':0,'delta':d,'finish_reason':f}]}
    self.wfile.write(('data: '+json.dumps(r)+chr(10)*2).encode())
   self.wfile.write(b'data: [DONE]'+bytes([10,10]));self.close_connection=True
 mock=http.server.ThreadingHTTPServer(('127.0.0.1',0),Mock); threading.Thread(target=mock.serve_forever,daemon=True).start()
 def conn(slug): return {'slug':slug,'name':slug,'providerType':'pi_compat','authType':'none','baseUrl':'http://127.0.0.1:'+str(mock.server_port)+'/v1','customEndpoint':{'api':'openai-completions'},'createdAt':1,'models':[slug+'-model'],'defaultModel':slug+'-model'}
 wid=str(uuid.uuid4()); cfg=config/'config.json';cfg.write_text(json.dumps({'setupDeferred':True,'decisionLayer':{'enabled':False},'llmConnections':[conn('primary'),conn('luna')],'defaultLlmConnection':'primary','workspaces':[{'id':wid,'name':'Fixture','slug':'fixture','rootPath':str(work)}],'activeWorkspaceId':wid}))
 logs=config/'logs';logs.mkdir()
 for name in ['decisions.jsonl','decisions.prev.jsonl','keep.jsonl']:(logs/name).write_text('{}')
 (config/'preferences.json').write_text(json.dumps({'locale':'en'}));stamps=root/'stamps.jsonl'
 with socket.socket() as sock: sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
 log=root/'electron.log'
 with log.open('wb') as output:
  proc=subprocess.Popen([str(app/'Contents/MacOS/Craft Agents'),f'--user-data-dir={root}/electron',f'--remote-debugging-port={port}','--remote-debugging-address=127.0.0.1','--disable-renderer-backgrounding','--disable-background-timer-throttling'],cwd=root,env={'HOME':str(root),'USERPROFILE':str(root),'CRAFT_CONFIG_DIR':str(config),'PATH':str(bindir)+':/usr/bin:/bin:/usr/sbin:/sbin','TMPDIR':tempfile.gettempdir(),'AGY_FIXTURE_EVENTS':str(stamps)},stdout=output,stderr=output)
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
    page.evaluate("window.dispatchEvent(new CustomEvent('craft-agent-navigate',{detail:{route:'settings/ai',skipAutoSelect:false}}))")
    page.wait_for_timeout(1300)
    print('ui',page.locator('body').inner_text()[-660:],flush=True)
    assert page.get_by_text(re.compile('^Auxiliary model$|^辅助模型$')).count()
    assert 'Jev' not in page.locator('body').inner_text()
    assert 'decisionLayer' not in json.loads(cfg.read_text()) and (logs/'keep.jsonl').exists() and not list(logs.glob('decisions*'))
    assert page.evaluate('window.electronAPI.getAuxiliary()')=={'thinking':'off'}
    pref={'target':{'connection':'luna','model':'luna-model'},'thinking':'low'}
    page.get_by_text(re.compile('^跟随当前会话模型$|^Follow conversation model$')).last.click(timeout=4000)
    page.wait_for_timeout(350);print('MENU',page.locator('body').inner_text()[-520:],flush=True)
    page.get_by_text(re.compile('· luna$',re.I)).last.click(timeout=4000)
    page.wait_for_timeout(350)
    page.get_by_text(re.compile('^无思考$|^Off$')).last.click(timeout=4000)
    page.get_by_text(re.compile('^低$|^Low$|^低思考$')).last.click(timeout=4000)
    page.wait_for_timeout(350)
    assert page.evaluate('window.electronAPI.getAuxiliary()')==pref
    page.get_by_role('button',name=re.compile('^测试$|^Test$')).last.click(timeout=4000)
    page.get_by_text(re.compile('测试成功|Connected.*luna-model')).last.wait_for(timeout=10000)
    assert calls==['luna-model'];assert json.loads(cfg.read_text())['auxiliaryModel']==pref
    reject.append(True)
    assert page.evaluate('id=>window.electronAPI.testAuxiliary(id).then(()=>false,()=>true)',wid)
    assert set(calls)=={'luna-model'};reject.clear();calls.clear()
    sid=page.evaluate("async id=>(await window.electronAPI.createSession(id,{llmConnection:'primary',model:'primary-model'})).id",wid)
    page.evaluate("id=>window.electronAPI.sendMessage(id,'Draft our project overview')",sid)
    page.wait_for_timeout(450)
    for _ in range(60):
     if 'primary-model' in calls and 'luna-model' in calls: break
     time.sleep(.1)
    print('sessions',page.evaluate('async ()=> (await window.electronAPI.getSessions()).map(s=>[s.name,s.model,s.llmConnection])'),flush=True)
    assert 'primary-model' in calls and 'luna-model' in calls,calls
    print('cross connection OK',calls,flush=True)
    time.sleep(.9)
    assert page.evaluate("async id=>(await window.electronAPI.getSessions()).find(s=>s.id===id)?.name",sid)=='Project Overview'
    calls.clear(); tools.append({'prompt':'summarize mock','_displayName':'Review','_intent':'Summarize fixture'})
    page.evaluate("id=>window.electronAPI.sendMessage(id,'Use the secondary model')",sid)
    for _ in range(130):
     if len(calls)>=3: break
     time.sleep(.1)
    assert calls==['primary-model','luna-model','primary-model'],calls
    print('real tool path OK',calls,flush=True)
    def tool_turn(expected,params={}):
     time.sleep(.7);calls.clear()
     tools.append({'prompt':'Review local fixture','_displayName':'Analyze','_intent':'Extract facts',**params})
     page.evaluate("id=>window.electronAPI.sendMessage(id,'Run the fixture tool')",sid)
     for _ in range(95):
      if len(calls)>=len(expected): break
      time.sleep(.1)
     time.sleep(.3)
     if calls!=expected:
      print(page.evaluate("async id=>(await window.electronAPI.getSessionMessages(id)).messages.map(m=>[m.role,m.content?.slice(0,100),m.toolStatus]).slice(-7)",sid))
      print([str(x.relative_to(root)) for x in root.rglob('*.log')][:20]);print('tools',tools)
     assert calls==expected,(calls,expected)
    primary='primary-model';aux='luna-model'
    large.append(True);tool_turn([primary,aux,aux,primary])
    reject.append(True);tool_turn([primary,aux,primary,primary])
    tool_turn([primary,aux,primary],pref['target']);reject.clear()
    page.evaluate("()=>window.electronAPI.setAuxiliary({thinking:'low'})")
    tool_turn([primary,primary,primary]);tool_turn([primary,primary],{'listModels':True})
    print('PASS large result summary, fallback, explicit rejection, live changes and model directory')
    data.write_text(json.dumps({'passed':['settings','cleanup','persistence','isolated test','cross-connection title','subtask','summary','fallback','explicit failure','live changes','model directory'],'calls':calls}))
  except Exception:
   print(log.read_text(errors='replace')[-5000:],file=sys.stderr)
   raise
  finally:
   proc.terminate()
   try: proc.wait(timeout=6)
   except subprocess.TimeoutExpired: proc.kill();proc.wait()
