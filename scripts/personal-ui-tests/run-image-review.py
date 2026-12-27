from playwright.sync_api import sync_playwright,expect
from PIL import Image,ImageChops
import io,base64,json

def decode(data):return Image.open(io.BytesIO(base64.b64decode(data.split(',')[-1]))).convert('RGB')
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 for theme in ['light','dark']:
    p=b.new_page(color_scheme=theme,viewport={'width':1480 if theme=='light' else 940,'height':900});p.set_default_timeout(6000)
    errors=[];p.on('pageerror',lambda e: (errors.append(str(e)),print(e,flush=True)))
    p.goto('http://127.0.0.1:5298/mentions.html?reading',wait_until='networkidle',timeout=60000);p.wait_for_function('!!window.setNotes')
    data=p.evaluate('''()=>{const c=document.createElement('canvas');c.width=1600;c.height=800;const g=c.getContext('2d');for(let j=0;j<800;j++){g.fillStyle=`rgb(34,${j%256},117)`;g.fillRect(0,j,1600,1)}g.fillStyle='red';g.fillRect(420,214,58,36);window.crops=[];window.images={'/tmp/test.png':c.toDataURL()};window.imageText='[结果](/tmp/test.png) [同图](/tmp/test.png)';setNotes(-2);return c.toDataURL()}''')
    pic=p.locator('[data-delivered-images] img');expect(pic).to_have_count(1);pic.click();toggle=p.locator('[data-image-review] button');layer=p.locator('[data-image-layer]');summary=p.locator('[data-follow-up-summary] button');regions=p.locator('[data-image-region]');toggle.click();p.wait_for_timeout(350)
    p.mouse.move(550,460);p.mouse.wheel(30,10);p.wait_for_timeout(200);p.keyboard.press('Meta+=');p.wait_for_timeout(450)
    print(theme,layer.bounding_box(),flush=True)
    def drag(a,b,c,d):
        p.mouse.move(a,b);p.mouse.down();p.mouse.move(c,d,steps=6);p.mouse.up();p.wait_for_timeout(250)
    def make(x,y,w,h,note):
        r=layer.bounding_box();a=r['x']+r['width']*x;b=r['y']+r['height']*y;drag(a,b,a+w*r['width'],b+h*r['height']);field=p.locator('[data-ca-annotation-island] textarea:not([readonly])').first;field.fill(note);field.press('Enter');p.wait_for_timeout(300)
    make(.24,.24,.12,.1,'核对数字');expect(regions).to_have_count(1)
    make(.65,.52,.14,.14,'调整');expect(regions).to_have_count(2)
    r=regions.last.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2;drag(x,y,x+16,y+15);expect(p.locator('[data-handle]')).to_have_count(4)
    h=p.locator('[data-handle=se]').bounding_box();drag(h['x']+4,h['y']+4,h['x']+44,h['y']+24);assert regions.last.bounding_box()['width']>r['width']+25
    p.keyboard.press('Delete');expect(regions).to_have_count(1);toggle.click();expect(regions).to_have_count(1);p.locator('[data-image-number]').first.hover();expect(p.get_by_role('tooltip')).to_contain_text('核对数字');p.mouse.move(10,10);expect(p.get_by_role('tooltip')).to_have_count(0);p.wait_for_timeout(350);p.keyboard.press('Escape');expect(layer).to_have_count(0);expect(summary).to_have_text('1 条批注')
    p.evaluate('switchTo("B")');expect(summary).to_have_count(0);p.evaluate('switchTo("A")');expect(summary).to_have_text('1 条批注');summary.click();p.locator('[data-follow-up-item]').first.click();field=p.locator('[data-ca-annotation-island] textarea:not([readonly])').first;expect(field).to_have_value('核对数字');field.fill('核对工时');field.press('Enter');p.wait_for_timeout(300);p.keyboard.press('Escape');p.wait_for_timeout(250);p.keyboard.press('Escape');expect(layer).to_have_count(0)
    if theme=='dark':
        p.evaluate('setNotes(29)');expect(summary).to_have_text('30 条批注')
        p.evaluate('window.images["/tmp/test.png"]=document.createElement("canvas").toDataURL()')
        field=p.locator('[contenteditable=true]').first;field.click();p.keyboard.insert_text('核对版本');field.press('Enter');p.wait_for_timeout(550)
        assert p.evaluate('!window.sent && !window.crops.length');expect(summary).to_have_text('30 条批注')
        p.evaluate('s=>window.images["/tmp/test.png"]=s',data)
    field=p.locator('[contenteditable=true]').first;field.click();p.keyboard.insert_text('改图');field.press('Enter');p.wait_for_function('!!window.anchors');sent,anchors,crops,files=p.evaluate('[window.sent,JSON.parse(window.anchors),window.crops,window.sentFiles]');print(theme,len(anchors),anchors[-1],flush=True);assert '核对工时' in sent and len(files)==len(crops)==1 and crops[0]['owner']=='A'
    a=anchors[-1];assert a['index']==(30 if theme=='dark' else 1);box=a['box'];assert abs(box['x']-384)<=2 and abs(box['y']-192)<=2 and abs(box['width']-192)<=3
    c=a['cropBox'];assert c['x']<box['x'];img=decode(data);expected=img.crop((c['x'],c['y'],c['x']+c['width'],c['y']+c['height']));actual=decode(crops[0]['file']['base64']);assert actual.size==expected.size and not ImageChops.difference(actual,expected).getbbox();assert ImageChops.difference(decode(files[0]['base64']),img).getbbox();
    if theme=='dark':
        p.wait_for_function('window.fixtureSent.size===29');expect(summary).to_have_text('29 条批注');p.evaluate('setNotes(0)')
    expect(summary).to_have_count(0);assert not errors,errors
    if theme=='light':
        p.evaluate('setNotes(0)');p.wait_for_timeout(480)
        p.evaluate('''()=>{window.images['/tmp/next.png']=images['/tmp/test.png'];window.imageText='[结果](/tmp/test.png)\\n\\n```image-preview\\n{"items":[{"src":"/tmp/test.png"},{"src":"/tmp/next.png"}]}\\n```';setNotes(-2)}''')
        expect(p.locator('[data-delivered-images]')).to_have_count(0);p.locator('[data-search-root=response] button').filter(has=p.locator('svg.lucide-maximize-2')).first.click();toggle.click();p.wait_for_timeout(350)
        make(.002,.002,.15,.13,'边缘');p.locator('button:has(svg.lucide-chevron-right)').filter(visible=True).last.click();expect(regions).to_have_count(0);expect(toggle).to_be_visible();expect(toggle).to_have_text('批注')
        p.locator('button:has(svg.lucide-chevron-left)').filter(visible=True).last.click();expect(regions).to_have_count(1);p.keyboard.press('Escape');expect(layer).to_have_count(0);expect(summary).to_have_text('1 条批注');p.evaluate('window.anchors=null');field.click();field.press('Enter');p.wait_for_function('window.crops.length===2 && !!window.anchors');print('edge',p.evaluate('window.anchors'),flush=True);assert json.loads(p.evaluate('window.anchors'))[0]['cropBox']['x']==0
    if theme=='dark':
        result=p.evaluate("""async a=>{window.crops=[];const group=Array.from({length:30},(_,i)=>({...a,id:String(i),note:'edit',box:{x:i%6*250,y:Math.floor(i/6)*150,width:100,height:65}}));const {attachments,locations}=await imagePayload('A',group,0);return [attachments.length,locations.length,crops.length,new Set(locations.map(l=>l.cropPath)).size]}""",a)
        print('batch',result,flush=True);assert result==[1,30,30,30]
    assert p.evaluate("""()=>{const data=JSON.stringify({type:'file_download',path:'/tmp/file.png'});const rows=[{role:'tool',toolName:'browser_tool',content:data},{role:'assistant',id:'skip'},{role:'tool',toolName:'export',content:data},{role:'assistant',id:'yes'}];const read=deliveredFiles(rows);return read('skip').length===0&&read('yes')[0]==='/tmp/file.png'}""")
    assert not errors,errors;p.close()
 b.close()
