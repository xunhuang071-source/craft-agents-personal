from playwright.sync_api import sync_playwright, expect
from statistics import median

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    for theme in ['light','dark']:
        p = browser.new_page(color_scheme=theme,viewport={'width':1320,'height':850})
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.goto('http://127.0.0.1:5298/mentions.html?reading',wait_until='networkidle',timeout=60000)
        p.wait_for_function('!!window.setNotes')
        p.evaluate('''()=>{
          window.imageText='第一行 **强调** 这里有一段要选的文字。\\n\\n第二行 这一段用于测试追问。\\n\\n第三段是最后一行。';setNotes(-2)
          document.addEventListener('mouseup',()=>{
            const start=window.lastRelease=performance.now();window.readyAt=null
            function tick(){
              if(lastRelease!==start||performance.now()-start>1000)return
              const el=document.querySelector('[data-ca-island-visible=true] button')
              if(el){const r=el.getBoundingClientRect()
                if(r.width>48&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))){
                  window.readyAt=Math.round(performance.now()-start);return
                }}
              requestAnimationFrame(tick)
            }
            requestAnimationFrame(tick)
          },true)
        }''')
        p.wait_for_timeout(600)
        root=p.locator('[data-ca-annotation-root]').last
        island=p.locator('[data-ca-island-visible=true]')
        def xy(i,dx=3):
            r=root.locator('p').nth(i).bounding_box()
            return r['x']+dx,r['y']+r['height']/2
        def drag(start,end):
            p.mouse.move(*start);p.mouse.down();p.mouse.move(*end,steps=6);p.mouse.up()
        def ready():
            p.wait_for_function('window.readyAt!==null',timeout=1800)
            expect(island).to_have_count(1)
            expect(island.get_by_text('追问',exact=True)).to_be_visible()
            return p.evaluate('window.readyAt')
        def clear():
            p.keyboard.press('Escape');p.wait_for_timeout(500)
        times=[]
        for i in range(12):
            line=i%2
            drag(xy(line,-9 if i%3==0 else 3),xy(line,115+i))
            times.append(ready())
        clear()
        drag(xy(2,134),xy(0));times.append(ready());clear()
        drag(xy(2),(xy(2,145)[0],xy(2)[1]+26));times.append(ready());clear()
        p.mouse.click(*xy(1));p.wait_for_timeout(300);expect(island).to_have_count(0)
        p.mouse.dblclick(*xy(1,65));times.append(ready());clear()
        p.evaluate('setNotes(3)');p.wait_for_timeout(650)
        drag(xy(0,0),xy(0,185));expect(island.locator('textarea').first).to_have_value('意见1');clear()
        p.evaluate('''()=>{window.imageText=('第一行 **强调** 这里有一段要选的文字。\\n\\n').repeat(650);setNotes(-2)}''')
        p.wait_for_timeout(1050);root.locator('p').last.scroll_into_view_if_needed();p.wait_for_timeout(350)
        drag(xy(-1),xy(-1,166));long=ready()
        island.get_by_text('追问',exact=True).click();expect(island.locator('textarea').first).to_be_visible()
        print(theme,'ready ms',times,'median',median(times),'650 paragraphs',long,flush=True)
        assert not errors,errors
        p.close()
    browser.close()
