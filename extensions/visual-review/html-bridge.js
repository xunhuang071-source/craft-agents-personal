// Serialized into a sandboxed frame; no filesystem/network capabilities.
export async function installHtmlReview(RegionEditor, channel) {
  await Promise.all([...document.images].map(img=>img.decode().catch(()=>{})));
  await document.fonts.ready;
  const root=document.body;
  const overlay=document.createElement('canvas');
  overlay.dataset.reviewUi='true';
  Object.assign(overlay.style,{position:'absolute',left:'0',top:'0',zIndex:'2147483646',pointerEvents:'none'});
  const width=Math.max(innerWidth,document.documentElement.scrollWidth), height=Math.max(innerHeight,document.documentElement.scrollHeight);
  document.documentElement.append(overlay);
  overlay.style.width=width+'px';overlay.style.height=height+'px';
  const viewport={width:innerWidth,height:innerHeight,documentWidth:width,documentHeight:height};
  let mode='text-range';
  const post=data=>parent.postMessage({channel,...data},'*');
  function selector(element){
    const parts=[];
    for(let node=element;node&&node.nodeType===1;node=node.parentElement){
      if(node.id&&document.querySelectorAll('#'+CSS.escape(node.id)).length===1){parts.unshift('#'+CSS.escape(node.id));break;}
      let index=1;for(let previous=node.previousElementSibling;previous;previous=previous.previousElementSibling)if(previous.localName===node.localName)index++;
      parts.unshift(node.localName+':nth-of-type('+index+')');
    }
    return parts.join(' > ');
  }
  function path(node){const indices=[];for(let n=node;n&&n!==root;n=n.parentNode)indices.unshift([...n.parentNode.childNodes].indexOf(n));return indices;}
  function bounds(element){const r=element.getBoundingClientRect();return{x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height};}
  function context(box){
    if(!box)return[];
    return [...root.querySelectorAll('img,svg,canvas,h1,h2,h3,p,button,a')].filter(e=>{
      const b=bounds(e);return b.width&&b.height&&b.x<box.x+box.width&&b.x+b.width>box.x&&b.y<box.y+box.height&&b.y+b.height>box.y;
    }).slice(0,24).map(e=>({selector:selector(e),tag:e.localName,text:(e.textContent||e.getAttribute('alt')||'').slice(0,300),bbox:bounds(e),
      ...(e instanceof HTMLImageElement?{image:{naturalWidth:e.naturalWidth,naturalHeight:e.naturalHeight,objectFit:getComputedStyle(e).objectFit,objectPosition:getComputedStyle(e).objectPosition}}:{})}));
  }
  const editor=new RegionEditor(overlay,width,height,(value,reason)=>{
    if(value.kind==='point'){
      overlay.style.pointerEvents='none';
      const element=document.elementFromPoint(value.x-scrollX,value.y-scrollY);
      overlay.style.pointerEvents='auto';
      value.elements=element?[{selector:selector(element),tag:element.localName,bbox:bounds(element),text:(element.textContent||element.getAttribute('alt')||'').slice(0,300)}]:[];
    }
    post({type:'anchor',anchor:{...value,space:'html-document',viewport},reason});
  });
  function captureText(){
    if(mode!=='text-range')return;
    const selection=getSelection();
    if(!selection?.rangeCount||selection.isCollapsed)return;
    const range=selection.getRangeAt(0);
    if(!root.contains(range.startContainer)||!root.contains(range.endContainer))return;
    const quote=selection.toString();if(!quote.trim()||quote.length>12000)return;
    const common=range.commonAncestorContainer.nodeType===1?range.commonAncestorContainer:range.commonAncestorContainer.parentElement;
    const element=common.closest('[id]')||common;
    const rects=[...range.getClientRects()].slice(0,100).map(r=>({x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height}));
    const before=range.cloneRange();before.selectNodeContents(root);before.setEnd(range.startContainer,range.startOffset);
    const after=range.cloneRange();after.selectNodeContents(root);after.setStart(range.endContainer,range.endOffset);
    post({type:'anchor',anchor:{kind:'text-range',selector:selector(element),quote,prefix:before.toString().slice(-40),suffix:after.toString().slice(0,40),
      start:{path:path(range.startContainer),offset:range.startOffset},end:{path:path(range.endContainer),offset:range.endOffset},
      offsetEncoding:'utf-16',root:'body',viewport,rects,context:element.textContent.slice(0,1000)}});
  }
  const highlight=document.createElement('div');
  Object.assign(highlight.style,{position:'fixed',pointerEvents:'none',display:'none',zIndex:'2147483645',outline:'2px solid #8067db',background:'#8067db22',borderRadius:'4px'});
  document.documentElement.append(highlight);
  const markerLayer=document.createElement('div');
  document.documentElement.append(markerLayer);
  const reportScroll=()=>post({type:'scroll',x:scrollX,y:scrollY});
  addEventListener('scroll',reportScroll,{passive:true});
  let captureState;
  const endCapture=()=>{
    if(!captureState)return;
    const {x,y}=captureState;
    captureState=undefined;
    overlay.hidden=markerLayer.hidden=false;
    scrollTo({left:x,top:y,behavior:'instant'});
  };
  document.addEventListener('pointermove',event=>{
    if(mode!=='element'||!root.contains(event.target)){highlight.style.display='none';return;}
    const rect=event.target.getBoundingClientRect();
    Object.assign(highlight.style,{display:'block',left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
  });
  document.addEventListener('pointerleave',()=>{highlight.style.display='none';});
  addEventListener('wheel',event=>{
    highlight.style.display='none';
    if(!event.ctrlKey&&!event.metaKey)return;
    event.preventDefault();
    const unit=event.deltaMode===1?16:event.deltaMode===2?innerHeight:1;
    post({type:'zoom',delta:event.deltaY*unit,x:event.clientX,y:event.clientY});
  },{passive:false});
  document.addEventListener('mouseup',()=>setTimeout(captureText,0));
  document.addEventListener('keyup',captureText);
  document.addEventListener('click',event=>{
    if(overlay===event.target||markerLayer.contains(event.target))return;
    if(event.target.closest('a,button'))event.preventDefault();
    if(mode!=='element')return;
    const element=event.target;
    post({type:'anchor',anchor:{kind:'element',selector:selector(element),text:element.textContent.trim().slice(0,300),bbox:bounds(element),viewport}});
  },true);
  addEventListener('message',event=>{
    if(event.source!==parent||event.data?.channel!==channel)return;
    const data=event.data;
    if(data.type==='configure'){
      mode=data.mode;highlight.style.display='none';editor.tool=mode;editor.brushSize=data.size/data.scale;
      overlay.style.pointerEvents=['brush','erase','rect','point'].includes(mode)?'auto':'none';
      overlay.style.cursor=mode==='brush'||mode==='erase'?`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${Math.min(120,data.size+4)}' height='${Math.min(120,data.size+4)}'><circle cx='50%' cy='50%' r='${Math.min(58,data.size/2)}' fill='none' stroke='black'/></svg>`)}") ${Math.min(60,(data.size+4)/2)} ${Math.min(60,(data.size+4)/2)}, crosshair`:'crosshair';
    }
    if(data.type==='scroll-anchor')scrollBy(0,data.delta);
    if(data.type==='locate'||data.type==='capture'){
      const {box}=data;
      if(data.type==='capture'){
        captureState??={x:scrollX,y:scrollY};
        overlay.hidden=markerLayer.hidden=true;
        highlight.style.display='none';
        getSelection()?.removeAllRanges();
      }
      scrollTo({left:box.x+box.width/2-innerWidth/2,top:box.y+box.height/2-innerHeight/2,behavior:'instant'});
      requestAnimationFrame(()=>requestAnimationFrame(()=>post({type:'located',requestId:data.requestId,x:scrollX,y:scrollY})));
    }
    if(data.type==='end-capture')endCapture();
    if(data.type==='theme')document.documentElement.style.setProperty('--review-accent',data.accent);
    if(data.type==='markers'){
      markerLayer.replaceChildren();
      for(const {x,y,index} of data.markers){
        const button=document.createElement('button');button.type='button';button.textContent=String(index+1);button.title=`编辑批注 ${index+1}`;
        Object.assign(button.style,{position:'absolute',left:x+'px',top:y+'px',zIndex:'2147483647',border:'1px solid white',borderRadius:'50%',background:'var(--review-accent, #6851b7)',color:'white',width:'30px',height:'30px',cursor:'pointer',font:'600 14px system-ui'});
        button.onclick=()=>post({type:'marker',index});markerLayer.append(button);
      }
    }
    if(data.type==='command')editor.command(data.command);
    if(data.type==='restore')editor.restore(data.operations||[]);
    if(data.type==='export'){
      const value=editor.export();
      post({type:'export',requestId:data.requestId,anchor:value?{...value,space:'html-document',viewport,elements:context(value.bbox)}:null});
    }
  });
  const firstPage=root.querySelector('.page');
  post({type:'ready',viewport,pageHeight:firstPage?.getBoundingClientRect().height||height});
}
