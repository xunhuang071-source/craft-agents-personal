#!/usr/bin/env python3
"""Exercise the signed shutter candidate with isolated settings and a loopback model server."""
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
   else: chunks=[({'role' :'assistant','content':('word '*14500 if q['model']=='luna-model' and large and large.pop() else 'Project Overview' if q['model']=='luna-model' else '## 业务架构设计\n\nMain response 补充说明。本段用于测试选区保存。\n\n- 第一项\n- 第二项')},None),({},'stop')]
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
    page.set_default_timeout(6000)
    page.on('pageerror',lambda e:print('ERROR',str(e)[:200]))
    sid=page.evaluate("async id=>(await window.electronAPI.createSession(id,{llmConnection:'primary',model:'primary-model'})).id",wid)
    page.evaluate("id=>window.electronAPI.sendMessage(id,'Draft our project overview')",sid)
    page.wait_for_timeout(2600)
    page.evaluate("id=>window.dispatchEvent(new CustomEvent('craft-agent-navigate',{detail:{route:'allSessions/session/'+id,skipAutoSelect:false}}))",sid)
    page.wait_for_timeout(1200)
    print(page.locator('body').inner_text()[:650],flush=True)
    area=page.locator('[data-ca-annotation-root]').last
    area.wait_for()
    x,y,w=area.evaluate('''el=>{let w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);while(w.nextNode()){let n=w.currentNode;if(n.data.includes('Main response')){let r=document.createRange();r.setStart(n,0);r.setEnd(n,13);let b=r.getBoundingClientRect();return [b.x+1,b.y+b.height/2,b.width-2]}}}''')
    page.wait_for_timeout(500)
    page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+w,y,steps=15);page.mouse.up();page.wait_for_timeout(450)
    print('buttons',page.get_by_text('快门',exact=True).count())
    page.locator('button').filter(has_text='追问').last.locator('..').get_by_text('快门',exact=True).click()
    page.locator('.turn-action-btn').filter(has_text='快门').last.click()
    page.wait_for_timeout(500)
    page.locator('.turn-action-btn').filter(has_text='快门').last.click()
    assert page.evaluate("async ()=> (await window.shutter({op:'list'})).notes[0].meta.marks.length")==2
    assert page.evaluate("()=>CSS.highlights.get('shutter')?.size")==1
    page.reload();page.wait_for_function('Boolean(window.electronAPI?.getSessions)');page.wait_for_timeout(1600)
    page.evaluate("id=>window.dispatchEvent(new CustomEvent('craft-agent-navigate',{detail:{route:'allSessions/session/'+id,skipAutoSelect:false}}))",sid)
    page.wait_for_function("CSS.highlights.get('shutter')?.size===1",timeout=8000)
    assert page.locator('.turn-action-btn[aria-pressed=true]').count()==1
    print('PASS reload, deduplication, source highlight')
    page.get_by_text('快门',exact=True).first.click()
    page.locator('.shutter-card').first.wait_for();page.wait_for_timeout(500)
    page.screenshot(path=str(data/'cards.png'));page.locator('.shutter-card').first.click();page.wait_for_timeout(300);page.screenshot(path=str(data/'read.png'))
    assert '第二项' in page.locator('.shutter-book article').inner_text()
    page.set_viewport_size({'width':660,'height':680})
    page.evaluate("document.documentElement.classList.remove('light');document.documentElement.classList.add('dark')")
    page.wait_for_timeout(400);page.screenshot(path=str(data/'dark.png'))
    assert page.locator('.shutter-book').evaluate('e=>e.scrollWidth<=e.clientWidth')
    page.get_by_label('更多操作').click();page.get_by_text('重命名笔记',exact=True).click()
    page.locator('[role=dialog] input').last.fill('架构笔记');page.get_by_role('button',name='保存',exact=True).last.click()
    page.locator('article h1').filter(has_text='架构笔记').first.wait_for()
    print('PASS document, narrow layout, rename')
    page.get_by_label('新建分组').last.click()
    page.locator('[role=dialog] input').last.fill('我的书摘');page.get_by_role('button',name='保存',exact=True).last.click()
    page.locator('.shutter-row').filter(has_text='全部摘录').click();page.locator('.shutter-card').first.click()
    page.get_by_label('更多操作').click();page.get_by_text('移动到',exact=True).click();page.locator('form button').filter(has_text='我的书摘').last.click()
    page.wait_for_timeout(400)
    assert page.evaluate("async ()=> (await window.shutter({op:'list'})).notes[0].group")== '我的书摘'
    page.get_by_label('更多操作').click();page.get_by_text('在访达中显示',exact=True).click()
    page.wait_for_timeout(950)
    assert page.locator('.shutter-book article').is_visible()
    print('PASS reveal menu and preserved reading view')
    if '--finder' in sys.argv:
     result=subprocess.run(['osascript','-e','tell application "Finder" to get POSIX path of (item 1 of (selection as alias list))'],capture_output=True,text=True,timeout=8)
     assert result.returncode==0 and pathlib.Path(result.stdout.strip()).samefile(work/'shutter'/'我的书摘'/'架构笔记.md'), 'Finder selection not verified'
     print('PASS Finder selected moved and renamed Markdown')
    page.bring_to_front()
    page.locator('.shutter-book header button').first.click()
    page.get_by_label('更多操作').click();page.get_by_text('删除分组',exact=True).click();page.get_by_role('button',name='删除',exact=True).last.click()
    page.wait_for_timeout(400)
    assert page.evaluate("async ()=> (await window.shutter({op:'list'})).notes[0].group")== '未分类'
    page.locator('.shutter-card').first.click();page.get_by_label('更多操作').click();page.get_by_text('删除整份笔记',exact=True).click();page.get_by_role('button',name='删除',exact=True).last.click()
    page.wait_for_timeout(400);assert page.evaluate("async ()=> (await window.shutter({op:'list'})).notes.length")==0
    page.keyboard.press('Escape');page.wait_for_timeout(500);assert page.locator('.turn-action-btn[aria-pressed=true]').count()==0
    print('PASS create, move, remove group, remove note and clear marks')
  except Exception:
   print(log.read_text(errors='replace')[-5000:],file=sys.stderr)
   raise
  finally:
   proc.terminate()
   try: proc.wait(timeout=6)
   except subprocess.TimeoutExpired: proc.kill();proc.wait()
