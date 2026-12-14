import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'

const app = process.argv[2]
if (!app) throw new Error('Usage: node scripts/personal-visual-review-workbench-e2e.mjs APP_PATH [--control-styles]')
const checkControlStyles = process.argv.includes('--control-styles')
const previewDirectory = process.env.CRAFT_REVIEW_TEST_PREVIEWS
const require = createRequire(new URL('../extensions/visual-review/package.json', import.meta.url))
const { PNG } = require('pngjs')
const root = await mkdtemp(join(tmpdir(), 'craft-review-ui-'))
const config = join(root, 'config'), workspace = join(root, 'workspace')
await mkdir(config)
await mkdir(workspace)
const requestBodies = []
const fixtureModel = http.createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://127.0.0.1')
  if (request.method !== 'POST' || !['/messages', '/v1/messages'].includes(pathname)) {
    response.writeHead(404).end(`Unexpected test request: ${request.method} ${pathname}`)
    return
  }
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  requestBodies.push(JSON.parse(Buffer.concat(chunks)))
  const events = [
    { type: 'message_start', message: { id: 'review-fixture', type: 'message', role: 'assistant', model: 'fixture-model', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Fixture received' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', usage: { output_tokens: 1 } } },
    { type: 'message_stop' },
  ]
  response.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''))
})
await new Promise(resolve => fixtureModel.listen(0, '127.0.0.1', resolve))
const model = { slug: 'review-fixture', name: 'Local fixture', providerType: 'pi_compat', authType: 'api_key_with_endpoint',
  piAuthProvider: 'anthropic', baseUrl: `http://127.0.0.1:${fixtureModel.address().port}`,
  customEndpoint: { api: 'anthropic-messages' }, models: [{ id: 'fixture-model', supportsImages: true }], defaultModel: 'fixture-model', createdAt: 1,
}
const workspaceId = 'a62cdce8-cc99-4e7d-a790-995fee675834'
await writeFile(join(config, 'config.json'), JSON.stringify({ setupDeferred: true, llmConnections: [model], defaultLlmConnection: model.slug,
  workspaces: [{ id: workspaceId, name: 'Review UI fixture', slug: 'review-ui-fixture', rootPath: workspace }], activeWorkspaceId: workspaceId,
}))
const png = new PNG({ width: 640, height: 400 })
for (let index = 0; index < png.data.length; index += 4) {
  const leftHalf = (index / 4) % png.width < png.width * 0.46
  png.data.set(leftHalf ? [0x46, 0x81, 0xb8, 0xff] : [0xc7, 0x63, 0x37, 0xff], index)
}
const image = join(root, 'fixture.png'), html = join(root, 'fixture.html')
await writeFile(image, PNG.sync.write(png))
await writeFile(html, `<!doctype html><html><head><style>
body{margin:0;background:#e7f0f8;color:#132035;height:1400px}h1{position:absolute;top:42px;left:54px;margin:0;font:600 26px system-ui}p{position:absolute;top:120px;left:54px;margin:0;font:20px system-ui}
</style></head><body><h1 id="heading">Fixture heading</h1><p id="copy">Select these words for an annotation.</p></body></html>`)
const probe = net.createServer()
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve))
const port = probe.address().port
await new Promise(resolve => probe.close(resolve))
const proc = spawn(join(app,'Contents/MacOS/Craft Agents'), [`--user-data-dir=${root}/electron`, `--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1'], {
  cwd:root,env:{HOME:root,USERPROFILE:root,CRAFT_CONFIG_DIR:config,PATH:'/usr/bin:/bin:/usr/sbin:/sbin',TMPDIR:tmpdir()},
})
const exited = new Promise(resolve => proc.once('exit', resolve))
let logs=''
proc.stderr.on('data', bytes=>{logs=(logs+bytes).slice(-10000)})
const sockets = []
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
async function until(check, description, attempts=120) {
  let last
  while (attempts--) {
    if(proc.exitCode!==null) throw new Error(`Desktop exited ${proc.exitCode}`)
    try { const result=await check();if(result)return result }catch(error){last=error}
    await wait(125)
  }
  throw new Error(`Timed out: ${description}${last?` (${last.message})`:''}`)
}
async function connect(target) {
  const socket=new WebSocket(target.webSocketDebuggerUrl)
  sockets.push(socket)
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
  let sequence=0
  const callbacks=new Map()
  socket.addEventListener('message',event=>{
    const message=JSON.parse(event.data)
    const waiter=callbacks.get(message.id)
    if(waiter){callbacks.delete(message.id);waiter(message)}
  })
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence
    const timer=setTimeout(()=>{callbacks.delete(id);reject(new Error(`CDP ${method} timed out`))},6000)
    callbacks.set(id,result=>{clearTimeout(timer);if(result.error)reject(new Error(result.error.message));else resolve(result.result)})
    socket.send(JSON.stringify({id,method,params}))
  })
  const evaluate=async expression=>{
    const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
    if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text)
    return result.result.value
  }
  return {send,evaluate}
}
const targets=async()=> (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const byUrl=match=>until(async()=> (await targets()).find(target=>match(target.url)), 'renderer target')
const literal=JSON.stringify
async function mouse(tab,type,x,y,buttons=0) {
  await tab.send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'&&!buttons?'none':'left',buttons,clickCount:1})
}
async function click(tab,selector) {
  const pos=await tab.evaluate(`(()=>{const r=document.querySelector(${literal(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
  await mouse(tab,'mousePressed',pos.x,pos.y,1)
  await mouse(tab,'mouseReleased',pos.x,pos.y)
}
async function drag(tab,x1,y1,x2,y2) {
  await mouse(tab,'mousePressed',x1,y1,1)
  for(let step=1;step<=6;step++)await mouse(tab,'mouseMoved',x1+(x2-x1)*step/6,y1+(y2-y1)*step/6,1)
  await mouse(tab,'mouseReleased',x2,y2)
}
async function writeNote(tab,text) {
  await until(()=>tab.evaluate(`!document.querySelector('#comment-editor').hidden`),'local comment editor')
  await tab.evaluate(`document.querySelector('#note').focus()`)
  await tab.send('Input.insertText',{text})
  await click(tab,'#add')
}
async function savePreview(tab,name){
  if(!previewDirectory)return
  const {data}=await tab.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})
  await writeFile(join(previewDirectory,name+'.png'),Buffer.from(data,'base64'))
}
async function verifyToolbarStyles(tab){
  await click(tab,'[data-mode=brush]')
  const inspectGroups=theme=>tab.evaluate(`Array.from(document.querySelectorAll('.tool-group'),group=>{
    const box=group.getBoundingClientRect(), style=getComputedStyle(group), toolbar=group.parentElement.getBoundingClientRect();
    return {theme:${literal(theme)},top:box.top,left:box.left,right:box.right,toolbarLeft:toolbar.left,toolbarRight:toolbar.right,
      shadow:style.boxShadow,border:style.borderTopColor,radius:style.borderRadius,background:style.backgroundColor,
      children:Array.from(group.children).filter(child=>!child.hidden).map(child=>child.getBoundingClientRect().top)};
  })`)
  for(const [theme,width] of [['light',1180],['light',320],['dark',320],['dark',1180]]){
    await tab.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]})
    await tab.send('Emulation.setDeviceMetricsOverride',{width,height:720,deviceScaleFactor:1,mobile:false})
    await until(()=>tab.evaluate(`innerWidth===${width}`),`workbench at ${width} pixels`)
    const groups=await inspectGroups(theme)
    assert.equal(groups.length,3)
    for(const group of groups){
      assert.equal(group.radius,'8px')
      assert.notEqual(group.shadow,'none')
      assert.notEqual(group.background,'rgba(0, 0, 0, 0)')
      assert.notEqual(group.border,'rgba(0, 0, 0, 0)')
      assert.ok(group.left>=group.toolbarLeft&&group.right<=group.toolbarRight,JSON.stringify(group))
      assert.ok(Math.max(...group.children)-Math.min(...group.children)<9,`Controls split inside a group: ${JSON.stringify(group)}`)
    }
    const rows=new Set(groups.map(group=>group.top)).size
    if(width===320)assert.equal(rows,3)
    else assert.equal(rows,1)
    const buttons=await tab.evaluate(`(()=>{
      const button=document.querySelector('[data-mode=brush]'), unselected=document.querySelector('[data-mode=point]');
      const a=getComputedStyle(button), b=getComputedStyle(unselected);
      return {name:button.title,active:button.getAttribute('aria-pressed'),activeColor:a.backgroundColor,otherColor:b.backgroundColor,innerShadow:a.boxShadow};
    })()`)
    assert.equal(buttons.name,'画笔')
    assert.equal(buttons.active,'true')
    assert.notEqual(buttons.activeColor,buttons.otherColor)
    assert.equal(buttons.innerShadow,'none')
    await savePreview(tab,`toolbar-${theme}-${width}`)
  }
  await tab.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9})
  await tab.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9})
  assert.equal(await tab.evaluate(`document.activeElement.matches('button:focus-visible') && getComputedStyle(document.activeElement).outlineWidth === '2px'`),true)
  const point=await tab.evaluate(`(()=>{const rect=document.querySelector('[data-mode=point]').getBoundingClientRect();return {x:rect.x+rect.width/2,y:rect.y+rect.height/2}})()`)
  await mouse(tab,'mouseMoved',point.x,point.y)
  await until(()=>tab.evaluate(`document.querySelector('[data-mode=point]').matches(':hover') && document.querySelector('[data-mode=point]').title==='点位'`),'existing point tooltip target')
  await tab.send('Emulation.clearDeviceMetricsOverride')
  console.log('Toolbar groups, styles, focus and tooltip targets verified at 320 and 1180 pixels in both themes')
}
const waitForMarks=(tab,size)=>until(()=>tab.evaluate(`document.querySelectorAll('#notes li').length===${size}`),`${size} comments`)
try {
  const desktop=await connect(await byUrl(url=>url.includes('/renderer/index.html')))
  await until(()=>desktop.evaluate(`Boolean(window.electronAPI?.browserDock)`),'desktop RPC')
  await until(()=>desktop.evaluate(`!!document.querySelector('[aria-label="Add panel menu"], [aria-label="添加面板"]')`),'main toolbar')
  const configured=await desktop.evaluate(`window.electronAPI.setupLlmConnection({slug:'review-fixture',credential:'local-fixture-key',updateOnly:true})`)
  assert.equal(configured.success,true,JSON.stringify(configured))
  const route=`window.dispatchEvent(new CustomEvent('craft-agent-navigate',{detail:{route:'action/new-session?name=Review%20test',skipAutoSelect:false}}))`
  await desktop.evaluate(route)
  const sessionId=await until(()=>desktop.evaluate(`new URL(location.href).searchParams.get('nav')?.match(/session\\/([a-z0-9-]+)/i)?.[1] || window.electronAPI.getSessions().then(rows=>rows.find(row=>row.name==='Review test')?.id)`),'test chat')
  await desktop.evaluate(`window.dispatchEvent(new CustomEvent('craft-agent-navigate',{detail:{route:${literal('allSessions/session/'+sessionId)}}}))`)
  await desktop.evaluate(`window.reviewImports=[];window.electronAPI.browserDock.onNotionQuote(event=>{if(event.kind==='review-batch')window.reviewImports.push(event)});true`)
  const input='[contenteditable="true"][role="textbox"]'
  await until(()=>desktop.evaluate(`!!document.querySelector(${literal(input)})`),'chat composer')
  await desktop.evaluate(`document.querySelector(${literal(input)}).focus()`)
  await desktop.send('Input.insertText',{text:'Original chat draft'})
  const originalAttachment = PNG.sync.write(png).toString('base64')
  await desktop.evaluate(`(()=>{const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(${literal(originalAttachment)}),character=>character.charCodeAt(0))],'original-attachment.png',{type:'image/png'}));document.querySelector(${literal(input)}).dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))})()`)
  await until(()=>desktop.evaluate(`!!document.querySelector('[alt="original-attachment.png"], [title="original-attachment.png"]')`),'original draft attachment')


  const runtime=await until(async()=>JSON.parse(await readFile(join(config,'visual-review/runtime.json'),'utf8')),'review host')
  const response=await fetch(runtime.url+'/open',{method:'POST',headers:{Authorization:`Bearer ${runtime.token}`,'Content-Type':'application/json'},body:JSON.stringify({outputDirectory:join(root,'feedback'),files:[image,html]})})
  assert.equal(response.status,200)
  const review=await response.json()
  assert.equal(await desktop.evaluate(`window.electronAPI.browserDock.openTarget(${literal(review.links[0].url)},'url')`),true)
  const target=await byUrl(url=>url.startsWith(review.url))
  const panel=await connect(target)
  await until(()=>panel.evaluate(`document.querySelector('.image-wrap') && document.documentElement.dataset.craftReviewDesktop==='true'`),'image workbench')
  const bounds=await panel.evaluate(`(()=>{const r=document.querySelector('.image-wrap').getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height}})()`)
  const px=(fraction)=>bounds.x+bounds.width*fraction
  const py=(fraction)=>bounds.y+bounds.height*fraction
  await drag(panel,px(.2),py(.2),px(.35),py(.25))
  await drag(panel,px(.28),py(.25),px(.4),py(.31))
  assert.equal(await panel.evaluate(`document.querySelector('#comment-editor').hidden`),true)
  await click(panel,'#undo')
  await click(panel,'#redo')
  await panel.evaluate(`document.querySelector('[data-mode=erase]').click()`)
  await drag(panel,px(.3),py(.24),px(.36),py(.27))
  await click(panel,'#finish-selection')
  await writeNote(panel,'Retain the two painted areas, remove the erased part')
  await waitForMarks(panel,1)
  await panel.evaluate(`document.querySelector('[data-mode=rect]').click()`)
  await drag(panel,px(.5),py(.35),px(.69),py(.48))
  await writeNote(panel,'Change the rectangle')
  await waitForMarks(panel,2)

  if(await panel.evaluate(`matchMedia('(max-width:739px)').matches && !document.querySelector('#workbench').hasAttribute('data-comments-open')`))await click(panel,'#comments-toggle')
  await click(panel,'#add-to-chat')
  await until(()=>desktop.evaluate(`window.reviewImports.length===1`),'draft batch received')
  const first=await desktop.evaluate(`window.reviewImports[0].items.map(item=>({note:item.note,reference:item.reference,screenshot:item.screenshot}))`)
  assert.equal(first.length,2)
  const cropCenters=first.map(item=>{
    assert.ok(item.screenshot?.base64)
    const crop=PNG.sync.read(Buffer.from(item.screenshot.base64,'base64'))
    const center=(Math.floor(crop.height/2)*crop.width+Math.floor(crop.width/2))*4
    return [...crop.data.subarray(center,center+4)]
  })
  // macOS can convert screenshot colors through the display profile.
  assert.ok(cropCenters[0][2] - cropCenters[0][0] > 60, 'first crop is from the blue area')
  assert.ok(cropCenters[1][0] - cropCenters[1][2] > 60, 'second crop is from the red area')
  const batch=JSON.parse(await readFile(first[0].reference,'utf8'))
  assert.deepEqual(batch.annotations[0].anchor.operations.map(op=>op.tool),['brush','brush','erase'])
  assert.equal(batch.annotations[1].anchor.operations[0].tool,'rect')
  assert.ok(batch.annotations.every(item=>item.anchor.maskPath))
  console.log('Image brush, eraser, rectangle, masks, and two PNG attachments verified')
  assert.equal(await desktop.evaluate(`window.electronAPI.getSessionMessages(${literal(sessionId)}).then(session=>session.messages.length)`),0)
  await until(()=>panel.evaluate(`document.querySelector('#status').textContent.includes('已加入对话草稿')`),'import confirmation')
  if(await panel.evaluate(`matchMedia('(max-width:739px)').matches && !document.querySelector('#workbench').hasAttribute('data-comments-open')`))await click(panel,'#comments-toggle')
  await click(panel,'#add-to-chat')
  await until(()=>desktop.evaluate(`window.reviewImports.length===2`),'same asset reimport')
  assert.equal(await desktop.evaluate(`window.reviewImports[0].key===window.reviewImports[1].key`),true)
  await until(()=>panel.evaluate(`document.querySelector('#status').textContent.includes('已加入对话草稿')`),'second confirmation')

  await panel.evaluate(`(()=>{const asset=document.querySelector('#asset');asset.value='1';asset.dispatchEvent(new Event('change'))})()`)
  await until(()=>panel.evaluate(`!!document.querySelector('iframe') && document.querySelectorAll('[data-mode=element]:not([hidden])').length===1`),'HTML workbench')
  if(await panel.evaluate(`getComputedStyle(document.querySelector('#comments-close')).display !== 'none' && document.querySelector('#workbench').hasAttribute('data-comments-open')`))await click(panel,'#comments-close')
  await wait(550)
  const geometry=await panel.evaluate(`(()=>{const node=document.querySelector('iframe'),r=node.getBoundingClientRect();return {left:r.left,top:r.top,scale:r.width/900}})()`)
  const hx=x=>geometry.left+x*geometry.scale,hy=y=>geometry.top+y*geometry.scale
  const preview=await connect(await byUrl(url=>url==='about:srcdoc'))
  await until(()=>preview.evaluate(`!!document.querySelector('canvas[data-review-ui]')`),'HTML annotation bridge ready')
  await mouse(panel,'mouseMoved',hx(69),hy(132))
  await drag(panel,hx(56),hy(132),hx(217),hy(132))
  await writeNote(panel,'Edit the selected sentence')
  await waitForMarks(panel,1)
  await panel.evaluate(`document.querySelector('[data-mode=element]').click()`)
  await mouse(panel,'mousePressed',hx(88),hy(50),1)
  await mouse(panel,'mouseReleased',hx(88),hy(50))
  await writeNote(panel,'Edit only the heading')
  await waitForMarks(panel,2)
  if(await panel.evaluate(`matchMedia('(max-width:739px)').matches && !document.querySelector('#workbench').hasAttribute('data-comments-open')`))await click(panel,'#comments-toggle')
  await click(panel,'#add-to-chat')
  await until(()=>desktop.evaluate(`window.reviewImports.length===3`),'HTML draft batch')
  const htmlDraft=await desktop.evaluate(`window.reviewImports[2].items.map(item=>({reference:item.reference,screenshot:!!item.screenshot}))`)
  assert.equal(htmlDraft.length,2)
  assert.ok(htmlDraft.every(item=>item.screenshot))
  const htmlBatch=JSON.parse(await readFile(htmlDraft[0].reference,'utf8'))
  assert.equal(htmlBatch.annotations[0].anchor.kind,'text-range')
  assert.match(htmlBatch.annotations[0].anchor.quote,/Select/)
  assert.equal(htmlBatch.annotations[1].anchor.selector,'#heading')
  await until(()=>panel.evaluate(`document.querySelector('#status').textContent.includes('已加入对话草稿')`),'HTML confirmation')

  await panel.evaluate(`document.querySelector('#comments-close').click()`)
  if(checkControlStyles)await verifyToolbarStyles(panel)
  await panel.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]})
  assert.equal(await panel.evaluate(`getComputedStyle(document.body).backgroundColor`),'rgb(239, 237, 240)')
  await panel.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'dark'}]})
  assert.equal(await panel.evaluate(`getComputedStyle(document.body).backgroundColor`),'rgb(30, 27, 35)')
  await panel.send('Emulation.setDeviceMetricsOverride',{width:520,height:720,deviceScaleFactor:1,mobile:false})
  assert.equal(await panel.evaluate(`getComputedStyle(document.querySelector('#comments-toggle')).display !== 'none'`),true)
  assert.equal(await panel.evaluate(`getComputedStyle(document.querySelector('#comments')).display`),'none')
  await panel.send('Emulation.setDeviceMetricsOverride',{width:1000,height:720,deviceScaleFactor:1,mobile:false})
  assert.equal(await panel.evaluate(`getComputedStyle(document.querySelector('#comments')).display`),'flex')
  await waitForMarks(panel,2)
  await preview.evaluate(`scrollTo(0,document.documentElement.scrollHeight)`)
  await click(panel,'#notes li:nth-child(2) .review-entry')
  await until(()=>panel.evaluate(`!document.querySelector('#located-selection').hidden && document.querySelector('#note').value.includes('heading')`),'annotation list locates the heading')
  if(checkControlStyles){
    const controls=await panel.evaluate(`Array.from(document.querySelectorAll('#add, #close-editor, #add-to-chat, #save-draft, #notes .remove'),control=>{
      const style=getComputedStyle(control);
      return {id:control.id,shadow:style.boxShadow,radius:style.borderRadius,background:style.backgroundColor};
    })`)
    for(const control of controls){assert.equal(control.radius,'8px');assert.notEqual(control.shadow,'none')}
    assert.notEqual(controls.find(control=>control.id==='add').background,controls.find(control=>control.id==='close-editor').background)
    assert.notEqual(controls.find(control=>control.id==='add-to-chat').background,controls.find(control=>control.id==='save-draft').background)
    await savePreview(panel,'editor-and-list-dark')
  }

  await panel.evaluate(`document.querySelector('#add').click()`)
  await until(()=>panel.evaluate(`document.querySelector('#draft-state').textContent.includes('已保存在本机')`),'saved edit after resizing')
  await panel.send('Emulation.clearDeviceMetricsOverride')
  await panel.evaluate(`location.replace(location.pathname+'?asset=1')`)
  await waitForMarks(panel,2)
  assert.equal(await desktop.evaluate(`window.electronAPI.getSessionMessages(${literal(sessionId)}).then(session=>session.messages.length)`),0)
  assert.equal(requestBodies.length,0)
  assert.match(await desktop.evaluate(`document.querySelector(${literal(input)}).textContent`),/Original chat draft/)
  await until(()=>desktop.evaluate(`!!document.querySelector('[data-tutorial="send-button"]:not([disabled])')`),'manual send enabled')
  await click(desktop,'[data-tutorial="send-button"]')
  const message=await until(()=>desktop.evaluate(`window.electronAPI.getSessionMessages(${literal(sessionId)}).then(session=>session.messages.find(item=>item.role==='user'))`),'manually sent user message')
  assert.match(message.content,/Original chat draft/)
  assert.match(message.content,/Edit only the heading/)
  assert.equal((message.content.match(/Retain the two painted areas/g)||[]).length,1)
  assert.equal(message.attachments.length,5)
  assert.ok(message.attachments.some(attachment=>attachment.name==='original-attachment.png'))
  assert.equal(message.attachments.filter(attachment=>attachment.name.startsWith('批注-')).length,4)
  const modelCall=await until(()=>requestBodies.find(body=>JSON.stringify(body).includes('Edit only the heading')),'local model accepted message')
  const blocks=modelCall.messages.flatMap(item=>item.content)
  assert.equal(blocks.filter(block=>block.type==='image').length,5)
  await until(()=>desktop.evaluate(`window.electronAPI.getSessionMessages(${literal(sessionId)}).then(session=>session.messages.some(item=>item.role==='assistant'&&item.content.includes('Fixture received')))`),'local model finished')

  await panel.evaluate(`(()=>{const prepare=window.craftVisualReviewCapture;window.craftVisualReviewCapture=(id,index)=>index===1?null:prepare(id,index)})()`)
  if(await panel.evaluate(`matchMedia('(max-width:739px)').matches && !document.querySelector('#workbench').hasAttribute('data-comments-open')`))await click(panel,'#comments-toggle')
  await click(panel,'#add-to-chat')
  await until(()=>panel.evaluate(`document.querySelector('#status').textContent.includes('1 条批注未取得截图')`),'missing screenshot status')
  const incomplete=await desktop.evaluate(`window.reviewImports[3].items.map(item=>({note:item.note,reference:item.reference,hasScreenshot:!!item.screenshot}))`)
  assert.deepEqual(incomplete.map(item=>item.hasScreenshot),[true,false])
  assert.equal(incomplete[1].note,'Edit only the heading')
  assert.ok(incomplete[1].reference)

  await desktop.evaluate(`window.electronAPI.browserDock.update('pop-out')`)
  const standalone=await connect(await byUrl(url=>url===review.links[1].url))
  await waitForMarks(standalone,2)
  if(await standalone.evaluate(`matchMedia('(max-width:739px)').matches && !document.querySelector('#workbench').hasAttribute('data-comments-open')`))await click(standalone,'#comments-toggle')
  await standalone.evaluate(`document.querySelector('#transfer').open=true`)
  await click(standalone,'#submit')
  await until(()=>standalone.evaluate(`document.querySelector('#handoff').value.includes('fixture.html') || !document.querySelector('#command-field').hidden`),'standalone copy handoff')
  console.log(JSON.stringify({imageMaskCases:2,htmlAnchorCases:2,attachedScreenshots:4,matchingCropColors:true,missingScreenshotKeepsAnnotation:true,reimportKeyStable:true,manualSend:true,existingAttachmentPreserved:true,lightAndDarkThemes:true,narrowAndWide:true,localDraftRestored:true,standaloneHandoff:true,localModelRequests:requestBodies.length}))
} catch(error){console.error(error);console.error(logs);process.exitCode=1}
finally{
  for(const socket of sockets)socket.close()
  if(proc.exitCode===null&&proc.signalCode===null)proc.kill()
  await exited
  fixtureModel.closeAllConnections()
  await new Promise(resolve=>fixtureModel.close(resolve))
  await rm(root,{recursive:true,force:true})
}
