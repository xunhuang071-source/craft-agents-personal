import { RegionEditor } from './region-editor.js';
import { installHtmlReview } from './html-bridge.js';
const ids=['asset','mode','brush','brush-value','brush-label','undo','redo','clear','visibility','smaller','larger','fit-width','fit-view','zoom-level','hint','stage','target','note','add','save-draft','draft-state','notes','submit','status','transfer','handoff','copy','add-to-chat','viewer','comment-editor','close-editor','finish-selection','workbench','comments-toggle','comments-close','comments-title','empty-list','command-field','located-selection'];
const ui=Object.fromEntries(ids.map(id=>[id,document.getElementById(id)]));
const assets=await(await fetch('assets')).json();
let active,editor,scene,frame,channel,anchor=null,operations=[],annotations=[],scale=1,image,wrap,loading=0,ready=false,timer,saving=Promise.resolve();
const requests=new Map();
const htmlWidth=900;
let fitMode='width', pageHeight=0, editingIndex=null;
let htmlScroll={x:0,y:0}, submission=null, submitting=false, captureState=null, savingComment=false;
const frameRequestTimeout=1500;
const modeButtons=[...document.querySelectorAll('[data-mode]')];
const brief=a=>a.kind==='text-range'?`文字「${a.quote}」` : a.kind==='element'?`元素 ${a.selector}` : a.kind==='region'?`区域 · ${a.operations?.length||0} 笔` : `点位 (${a.x}, ${a.y})`;
const tell=data=>frame?.contentWindow.postMessage({channel,...data},'*');
function anchorBox(value) {
  if (!value) return null;
  if (value.bbox) return value.bbox;
  if (value.rects?.length) {
    const left=Math.min(...value.rects.map(rect=>rect.x));
    const top=Math.min(...value.rects.map(rect=>rect.y));
    const right=Math.max(...value.rects.map(rect=>rect.x+rect.width));
    const bottom=Math.max(...value.rects.map(rect=>rect.y+rect.height));
    return {x:left,y:top,width:right-left,height:bottom-top};
  }
  if (Number.isFinite(value.x)&&Number.isFinite(value.y)) return {x:value.x,y:value.y,width:1,height:1};
  const points=value.operations?.filter(op=>op.tool!=='erase').flatMap(op=>op.points)??[];
  if (!points.length) return null;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for (const [x,y] of points) { left=Math.min(x,left);top=Math.min(y,top);right=Math.max(x,right);bottom=Math.max(y,bottom); }
  return {x:left,y:top,width:Math.max(1,right-left),height:Math.max(1,bottom-top)};
}
function screenBox(box) {
  const rect=(frame||wrap)?.getBoundingClientRect();
  if(!rect||!box)return null;
  const scroll=frame?htmlScroll:{x:0,y:0};
  return {x:rect.left+(box.x-scroll.x)*scale,y:rect.top+(box.y-scroll.y)*scale,width:box.width*scale,height:box.height*scale};
}
function positionEditor() {
  const box=screenBox(anchorBox(anchor));
  const viewer=ui.viewer.getBoundingClientRect(), stage=ui.stage.getBoundingClientRect();
  const highlight=ui['located-selection'];
  highlight.hidden=true;
  if (box&&editingIndex!==null) {
    const x=Math.max(stage.left,box.x),y=Math.max(stage.top,box.y);
    const right=Math.min(stage.right,box.x+Math.max(8,box.width)),bottom=Math.min(stage.bottom,box.y+Math.max(8,box.height));
    if(right>x&&bottom>y){
      Object.assign(highlight.style,{left:`${x-viewer.left}px`,top:`${y-viewer.top}px`,width:`${right-x}px`,height:`${bottom-y}px`});
      highlight.hidden=false;
    }
  }
  if (ui['comment-editor'].hidden) return;
  const panel=ui['comment-editor'].getBoundingClientRect();
  const pad=8;
  const preferredX=box?(box.x+box.width+pad+panel.width<=stage.right?box.x+box.width+pad:box.x):pad+viewer.left;
  const preferredY=box?(preferredX>box.x?box.y:box.y+box.height+pad):stage.top+pad;
  const x=Math.max(pad,Math.min(preferredX-viewer.left,stage.right-viewer.left-panel.width-pad));
  const maxY=stage.bottom-viewer.top-panel.height-pad;
  const y=Math.max(pad,Math.min(preferredY-viewer.top,maxY));
  ui['comment-editor'].style.left=`${x}px`;
  ui['comment-editor'].style.top=`${y}px`;
}
function openEditor(focus=true) {
  if (!anchor) return;
  ui['comment-editor'].hidden=false;
  ui['finish-selection'].hidden=true;
  positionEditor();
  if(focus)ui.note.focus({preventScroll:true});
}
function closeEditor() {
  ui['comment-editor'].hidden=true;
  schedule();
}
function pick(value) {
  anchor=value;
  ui.target.textContent=value?brief(value):'';
  ui.add.disabled=!value||(value.kind==='region'&&!value.operations?.length);
  ui['finish-selection'].hidden=!value||!ui['comment-editor'].hidden;
  ui['finish-selection'].disabled=ui.add.disabled;
  positionEditor();
}
function accept(value,reason) {
  if ((value.kind==='point'||value.kind==='text-range'||value.kind==='element')&&ui.note.value.trim()&&anchor&&anchor.kind!==value.kind) {
    ui.status.textContent='请先保存正在编辑的批注。';
    return;
  }
  if(value.kind==='region')operations=value.operations;
  pick(value);
  if(value.kind!=='region'||reason==='rect')openEditor();
  ui['finish-selection'].hidden=!anchor||!ui['comment-editor'].hidden;
  schedule();
}
function draft(){return{assetId:active.id,revision:active.revision,annotations,note:ui.note.value,pendingOperations:operations,pendingAnchor:anchor,mode:ui.mode.value,editingIndex};}
async function saveDraft(){
  if(!ready)return;
  const payload=JSON.stringify(draft());
  // Serialize writes so a slow older request cannot overwrite the newest draft.
  saving=saving.catch(()=>{}).then(async()=>{
    const r=await fetch('draft',{method:'POST',headers:{'Content-Type':'application/json'},body:payload});
    const result=await r.json();if(!r.ok)throw new Error(result.error);
    ui['draft-state'].textContent='草稿已保存在本机。';
  });
  try{await saving;}catch(e){ui['draft-state'].textContent='草稿未保存：'+e.message;}
}
function schedule(){if(!ready)return;clearTimeout(timer);ui['draft-state'].textContent='正在保存草稿…';timer=setTimeout(saveDraft,650);}
function configure(){
  const mode=ui.mode.value,size=Number(ui.brush.value);
  ui['brush-value'].value=size;
  ui['brush-label'].hidden=!['brush','erase'].includes(mode);
  const selected=modeButtons.find(button=>button.dataset.mode===mode);
  for(const button of modeButtons)button.setAttribute('aria-pressed',String(button===selected));
  ui.hint.textContent=`${selected?.title||''} · ${mode==='text-range'?'拖动框选文字':mode==='element'?'悬停查看范围，点击选中':mode==='point'?'点击定位':mode==='rect'?'拖出矩形范围':mode==='erase'?'拖动擦除已选区域':'拖动画出要修改的区域'}`;
  if(editor){editor.tool=mode;editor.brushSize=size/scale;const diameter=Math.min(124,size+4);const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${diameter}" height="${diameter}"><circle cx="50%" cy="50%" r="${size/2}" fill="none" stroke="black" stroke-width="1"/></svg>`;editor.canvas.style.cursor=['brush','erase'].includes(mode)?`url("data:image/svg+xml,${encodeURIComponent(svg)}") ${diameter/2} ${diameter/2}, crosshair`:'crosshair';}
  tell({type:'configure',mode,size,scale});
  tell({type:'theme',accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()});
}
async function editAnnotation(index){
  const value=annotations[index];if(!value)return;
  if(ui.note.value.trim()&&editingIndex!==index){
    openEditor();
    ui.status.textContent='请先保存正在编辑的批注。';
    return;
  }
  editingIndex=index;ui.add.textContent='保存修改';
  ui.note.value=value.text;operations=structuredClone(value.anchor.operations||[]);
  ui.mode.value=value.anchor.kind==='region'?'brush':value.anchor.kind;
  editor?.restore(operations);tell({type:'restore',operations});
  pick(value.anchor);configure();list();schedule();
  if(matchMedia('(max-width:739px)').matches)setCommentsOpen(false);
  await locate(anchorBox(value.anchor));
  openEditor();
}
function markerPosition(anchor){
  const box=anchorBox(anchor);
  return box?{x:box.x,y:box.y}:{x:anchor.x,y:anchor.y};
}
function setCommentsOpen(open) {
  ui.workbench.toggleAttribute('data-comments-open',open);
  ui['comments-toggle'].setAttribute('aria-expanded',String(open));
}
function list() {
  ui.notes.replaceChildren();
  for(const [index,item] of annotations.entries()) {
    const li=document.createElement('li');
    const entry=document.createElement('button');
    entry.className='review-entry';
    entry.textContent=item.text;
    const target=document.createElement('small');
    target.textContent=brief(item.anchor);
    entry.append(target);
    entry.onclick=()=>void editAnnotation(index);
    const remove=document.createElement('button');
    remove.className='remove';
    remove.textContent='移除';
    remove.setAttribute('aria-label',`移除批注 ${index+1}`);
    remove.onclick=()=>{
      annotations.splice(index,1);
      if(editingIndex===index){resetEditor();}
      else if(editingIndex!==null&&editingIndex>index)editingIndex--;
      list();schedule();
    };
    li.append(entry,remove);
    ui.notes.append(li);
  }
  renderMarkers();
  const label=`批注 ${annotations.length}`;
  ui['comments-title'].textContent=label;
  ui['comments-toggle'].textContent=label;
  ui['empty-list'].hidden=annotations.length>0;
  ui.submit.disabled=ui['add-to-chat'].disabled=submitting||!annotations.length;
}
function resetEditor() {
  editingIndex=null;
  operations=[];
  ui.note.value='';
  ui.add.textContent='加入批注';
  ui['comment-editor'].hidden=true;
  pick(null);
  editor?.restore([]);
  tell({type:'restore',operations:[]});
}
function renderMarkers(){
  const markers=annotations.map(({anchor},index)=>({...markerPosition(anchor),index})).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
  tell({type:'markers',markers});
  if(editor&&wrap){
    wrap.querySelectorAll('.review-marker').forEach(marker=>marker.remove());
    for(const {x,y,index} of markers){
      const button=document.createElement('button');button.className='review-marker';button.textContent=index+1;
      button.style.left=x*scale+'px';button.style.top=y*scale+'px';button.onclick=()=>editAnnotation(index);wrap.append(button);
    }
  }
}
function previewWidth(){return frame?htmlWidth:image?.width;}
function widthScale(){
  const width=previewWidth();
  return width?Math.min(3,Math.max(1,ui.stage.clientWidth-2)/width):1;
}
function resize(next){
  const originalWidth=previewWidth();
  if(!originalWidth)return;
  scale=next;
  const width=Math.max(1,Math.floor(originalWidth*scale));
  const height=frame?ui.stage.clientHeight:Math.max(1,Math.round(image.height*scale));
  wrap.style.width=width+'px';
  wrap.style.height=height+'px';
  if(frame){
    // Keep the layout width fixed and use the full available preview height.
    frame.style.height=Math.floor(height/scale)+'px';
    frame.style.transform=`scale(${scale})`;
  }else{
    scene.setDimensions({width,height});
    scene.setZoom(scale);
  }
  ui['zoom-level'].value=`${Math.round(scale*100)}%`;
  configure();
  if(editor)renderMarkers();
  positionEditor();
}
function fitScale(){
  const height=frame?pageHeight:image?.height;
  return fitMode==='view'&&height?Math.min(widthScale(),Math.max(1,ui.stage.clientHeight-2)/height):widthScale();
}
function zoom(next,x,y){
  if(!wrap)return;
  const previous=wrap.getBoundingClientRect();
  const sourceX=(x-previous.left)/scale,sourceY=(y-previous.top)/scale;
  fitMode=null;resize(Math.min(3,Math.max(Math.min(.1,fitScale()),next)));
  const current=wrap.getBoundingClientRect();
  ui.stage.scrollLeft+=current.left+sourceX*scale-x;
  if(!frame)ui.stage.scrollTop+=current.top+sourceY*scale-y;
  else tell({type:'scroll-anchor',delta:sourceY-(y-current.top)/scale});
}
new ResizeObserver(()=>requestAnimationFrame(()=>{if(previewWidth()&&(fitMode||frame))resize(fitMode?fitScale():scale);positionEditor();})).observe(ui.stage);
ui.stage.addEventListener('scroll',positionEditor,{passive:true});
ui.stage.addEventListener('wheel',event=>{
  if(!event.ctrlKey&&!event.metaKey)return;
  event.preventDefault();
  const unit=event.deltaMode===1?16:event.deltaMode===2?ui.stage.clientHeight:1;
  zoom(scale*Math.pow(2,-event.deltaY*unit*.01),event.clientX,event.clientY);
},{passive:false});
async function html(source,ticket){
  const doc=new DOMParser().parseFromString(source,'text/html');
  for(const node of doc.querySelectorAll('base,meta[http-equiv],iframe,object,embed,script'))node.remove();
  const bridge=doc.createElement('script');channel=crypto.randomUUID();
  bridge.textContent=`const RegionEditor=${RegionEditor.toString()};(${installHtmlReview.toString()})(RegionEditor,${JSON.stringify(channel)}).catch(error=>parent.postMessage({channel:${JSON.stringify(channel)},type:'error',message:error.message},'*'));`;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(bridge.textContent));
  if(ticket!==loading)return;
  const policy=doc.createElement('meta');policy.httpEquiv='Content-Security-Policy';policy.content=`default-src 'none'; script-src 'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'`;
  doc.head.prepend(policy);doc.head.append(bridge);
  wrap=document.createElement('div');wrap.className='html-wrap';ui.stage.append(wrap);
  frame=document.createElement('iframe');frame.title='HTML 文字与图形批注';frame.setAttribute('sandbox','allow-scripts');
  frame.style.width=htmlWidth+'px';
  frame.srcdoc='<!doctype html>'+doc.documentElement.outerHTML;wrap.append(frame);
  resize(widthScale());
}
addEventListener('message',event=>{
  if(!frame||event.source!==frame.contentWindow||event.data?.channel!==channel)return;
  const data=event.data;
  if(data.type==='error')ui.status.textContent=data.message;
  if(data.type==='ready'){pageHeight=data.pageHeight;tell({type:'restore',operations});configure();list();}
  if(data.type==='scroll'){htmlScroll={x:data.x,y:data.y};positionEditor();}
  if(data.type==='located'){const done=requests.get(data.requestId);if(done){requests.delete(data.requestId);done({x:data.x,y:data.y});}}
  if(data.type==='marker')editAnnotation(data.index);
  if(data.type==='zoom'){
    const rect=frame.getBoundingClientRect();
    zoom(scale*Math.pow(2,-data.delta*.01),rect.left+data.x*scale,rect.top+data.y*scale);
  }
  if(data.type==='anchor')accept(data.anchor,data.reason);
  if(data.type==='export'){const done=requests.get(data.requestId);if(done){requests.delete(data.requestId);done(data.anchor);}}
});
async function exportAnchor(){
  if(anchor?.kind!=='region')return structuredClone(anchor);
  if(editor)return editor.export();
  return new Promise((resolve,reject)=>{const requestId=crypto.randomUUID();const timeout=setTimeout(()=>{requests.delete(requestId);reject(new Error('HTML 选区尚未就绪，请稍后重试'));},5000);requests.set(requestId,value=>{clearTimeout(timeout);resolve(value);});tell({type:'export',requestId});});
}
async function openAsset(){
  clearTimeout(timer);if(ready)await saveDraft();ready=false;const ticket=++loading;
  if(scene)await scene.dispose();scene=editor=frame=image=wrap=null;channel=null;
  active=assets[Number(ui.asset.value)];ui.stage.replaceChildren();ui['command-field'].hidden=ui.copy.hidden=true;ui.status.textContent='';
  htmlScroll={x:0,y:0};submission=null;ui['comment-editor'].hidden=true;
  annotations=[];operations=[];editingIndex=null;ui.add.textContent='加入批注';ui.note.value='';pick(null);
  for(const button of modeButtons)button.hidden=active.mime!=='text/html'&&['text-range','element'].includes(button.dataset.mode);
  fitMode='width';pageHeight=0;
  const stored=await(await fetch(`draft/${active.id}`)).json();if(ticket!==loading)return;
  if(stored){annotations=stored.annotations||[];operations=stored.pendingOperations||[];ui.note.value=stored.note||'';pick(stored.pendingAnchor||null);
    if(Number.isInteger(stored.editingIndex)&&annotations[stored.editingIndex]){editingIndex=stored.editingIndex;ui.add.textContent='保存修改';}
  }
  ui.mode.value=stored?.mode||(active.mime==='text/html'?'text-range':'brush');
  if(active.mime==='text/html')await html(await(await fetch(`asset/${active.id}`)).text(),ticket);
  else{
    const loaded=await fabric.FabricImage.fromURL(`asset/${active.id}`);if(ticket!==loading)return;
    image=loaded;image.set({selectable:false,evented:false});
    wrap=document.createElement('div');wrap.className='image-wrap';ui.stage.append(wrap);
    const base=document.createElement('canvas');wrap.append(base);
    scene=new fabric.StaticCanvas(base,{enableRetinaScaling:false});scene.add(image);
    const overlay=document.createElement('canvas');wrap.append(overlay);
    editor=new RegionEditor(overlay,image.width,image.height,accept);editor.restore(operations);
    resize(widthScale());
  }
  if(ticket!==loading)return;ready=true;configure();list();positionEditor();
  if(anchor&&(ui.note.value||editingIndex!==null))openEditor(false);
  ui['draft-state'].textContent=stored?'已恢复本机草稿。':'草稿会自动保存在本机。';
}
for(const item of assets)ui.asset.add(new Option(item.name,item.id));
const requested=new URLSearchParams(location.search).get('asset');if(assets.some(a=>String(a.id)===requested))ui.asset.value=requested;
ui.asset.onchange=()=>openAsset().catch(e=>ui.status.textContent=e.message);
ui.mode.onchange=()=>{configure();schedule();};
for(const button of modeButtons)button.onclick=()=>{ui.mode.value=button.dataset.mode;ui.mode.onchange();};ui.brush.oninput=configure;
for(const name of ['undo','redo','clear','visibility'])ui[name].onclick=()=>{if(editor)editor.command(name);else tell({type:'command',command:name});};
function zoomStep(factor){
  const rect=ui.stage.getBoundingClientRect();
  zoom(scale*factor,rect.left+rect.width/2,rect.top+rect.height/2);
}
ui.smaller.onclick=()=>zoomStep(1/1.25);ui.larger.onclick=()=>zoomStep(1.25);
ui['fit-width'].onclick=()=>{fitMode='width';resize(fitScale());};
ui['fit-view'].onclick=()=>{fitMode='view';resize(fitScale());};
ui.note.oninput=schedule;
ui['save-draft'].onclick=saveDraft;
ui['comments-toggle'].onclick=()=>setCommentsOpen(!ui.workbench.hasAttribute('data-comments-open'));
ui['comments-close'].onclick=()=>{setCommentsOpen(false);ui['comments-toggle'].focus();};
ui['close-editor'].onclick=()=>{closeEditor();ui['finish-selection'].hidden=!anchor;};
ui['finish-selection'].onclick=async()=>{
  if(anchor?.kind==='region') {
    try {
      const value=await exportAnchor();
      if(!value){ui.status.textContent='选区为空，请先涂抹或框选。';return;}
      pick(value);
    } catch(error){ui.status.textContent=error.message;return;}
  }
  openEditor();ui['finish-selection'].hidden=true;
};
ui.note.addEventListener('keydown',event=>{
  if(event.key==='Escape') { event.preventDefault();ui['close-editor'].click(); }
  if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)) { event.preventDefault();ui.add.click(); }
});
ui.add.onclick=async()=>{
  const text=ui.note.value.trim();if(!text){ui.note.focus();return;}
  if(savingComment||!anchor)return;
  savingComment=true;
  const ticket=loading;
  try{
    const value=await exportAnchor();
    if(ticket!==loading)return;
    if(!value)throw new Error('选区为空，请先选择区域。');
    const annotation={intent:'feedback',text,anchor:value};
    if(editingIndex===null)annotations.push(annotation);else annotations[editingIndex]=annotation;
    resetEditor();list();await saveDraft();
  }catch(e){ui.status.textContent=e.message;}finally{savingComment=false;}
};

const waitForPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
async function locate(box,capture=false) {
  if(!box||!wrap)return false;
  if(frame){
    const pos=await new Promise(resolve=>{
      const requestId=crypto.randomUUID();
      const timer=setTimeout(()=>{requests.delete(requestId);resolve(null);},frameRequestTimeout);
      requests.set(requestId,value=>{clearTimeout(timer);resolve(value);});
      tell({type:capture?'capture':'locate',requestId,box});
    });
    if(!pos)return false;
    htmlScroll=pos;
  }else{
    const bounds=screenBox(box),stage=ui.stage.getBoundingClientRect();
    ui.stage.scrollBy({left:bounds.x+bounds.width/2-stage.left-stage.width/2,top:bounds.y+bounds.height/2-stage.top-stage.height/2,behavior:'instant'});
  }
  await waitForPaint();
  return true;
}
function endCapture() {
  if(!captureState)return;
  const {left,top,commentHidden,commentsOpen}=captureState;
  captureState=null;
  ui.workbench.removeAttribute('data-capturing');
  ui.stage.scrollTo({left,top,behavior:'instant'});
  tell({type:'end-capture'});
  ui['comment-editor'].hidden=commentHidden;
  setCommentsOpen(commentsOpen);positionEditor();
}
// Called by the desktop host for a batch prepared by a trusted click.
window.craftVisualReviewCapture=async(id,index)=>{
  if(submission?.id!==id)return null;
  if(index===null){endCapture();return null;}
  const box=anchorBox(submission.annotations[index]?.anchor);
  if(!box)return null;
  if(!captureState){
    captureState={left:ui.stage.scrollLeft,top:ui.stage.scrollTop,commentHidden:ui['comment-editor'].hidden,commentsOpen:ui.workbench.hasAttribute('data-comments-open')};
    ui.workbench.setAttribute('data-capturing','');
    ui['comment-editor'].hidden=true;
    setCommentsOpen(false);
  }
  if(!await locate(box,true))return null;
  const mark=screenBox(box),stage=ui.stage.getBoundingClientRect(),surface=(frame||wrap).getBoundingClientRect();
  const left=Math.max(stage.left,surface.left,mark.x-24),top=Math.max(stage.top,surface.top,mark.y-24);
  const right=Math.min(stage.right,surface.right,mark.x+mark.width+24),bottom=Math.min(stage.bottom,surface.bottom,mark.y+mark.height+24);
  return right>left&&bottom>top?{x:left,y:top,width:right-left,height:bottom-top}:null;
};
async function createFeedback() {
  if(submitting||!annotations.length)return null;
  if(ui.note.value.trim()){
    openEditor();ui.status.textContent='请先保存正在编辑的批注。';return null;
  }
  submitting=true;list();ui.asset.disabled=true;
  const entries=structuredClone(annotations);
  try{
    await saveDraft();
    const response=await fetch('feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assetId:active.id,revision:active.revision,annotations:entries})});
    const result=await response.json();if(!response.ok)throw new Error(result.error);
    submission={id:result.submissionId,annotations:entries};
    ui.handoff.value=result.prompt;ui['command-field'].hidden=ui.copy.hidden=false;
    return result;
  }catch(error){ui.status.textContent=error.message;return null;}
}
function finishSubmission() { endCapture();submitting=false;ui.asset.disabled=false;list(); }
ui.submit.onclick=async()=>{
  try{if(await createFeedback())ui.status.textContent='回传指令已生成。';}
  finally{finishSubmission();}
};
const transferResult=event=>{
  const {ok,missing}=JSON.parse(event.detail);
  finishSubmission();
  if(ok)ui.status.textContent=missing?`已加入对话草稿，${missing} 条批注未取得截图。`:'已加入对话草稿。';
  else{ui.transfer.open=true;ui.status.textContent='未找到可接收的对话，可以复制回传指令。';}
};
window.addEventListener('craft:review-import-result',transferResult);
ui['add-to-chat'].onclick=async()=>{
  const result=await createFeedback();
  if(!result){window.dispatchEvent(new Event('craft:review-batch-cancelled'));finishSubmission();return;}
  if(document.documentElement.dataset.craftReviewDesktop!=='true'){
    ui.transfer.open=true;ui.status.textContent='请复制回传指令到对话。';finishSubmission();return;
  }
  ui.status.textContent='正在准备批注截图…';
  window.dispatchEvent(new CustomEvent('craft:review-batch-ready',{detail:JSON.stringify({id:result.submissionId,assetId:active.id})}));
};
ui.copy.onclick=async()=>{ui.handoff.select();try{await navigator.clipboard.writeText(ui.handoff.value);ui.status.textContent='回传指令已复制。';}catch{ui.status.textContent='回传指令已选中，可以手动复制。';}};
if(document.documentElement.dataset.craftReviewDesktop!=='true')ui.transfer.open=true;
try{await openAsset();}catch(error){ui.status.textContent=error.message;}
