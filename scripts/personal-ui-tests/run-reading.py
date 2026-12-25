from playwright.sync_api import sync_playwright,expect
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    for theme in ['light','dark']:
        p=browser.new_page(color_scheme=theme,device_scale_factor=2,viewport={'width':960,'height':640},reduced_motion='reduce' if theme=='dark' else 'no-preference')
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.set_default_timeout(3500)
        p.goto('http://127.0.0.1:5298/mentions.html?reading',wait_until='networkidle',timeout=25000)
        v=p.locator('[data-radix-scroll-area-viewport]').first
        gap=p.locator('[data-reading-spacer]');rows=p.locator('[data-reading-turn]')
        def dist():return v.evaluate('v=>v.scrollHeight-v.scrollTop-v.clientHeight')
        def settle():p.wait_for_timeout(430)
        def anchor():return v.evaluate('''v=>{let top=v.getBoundingClientRect().top;let r=[...v.querySelectorAll('[data-reading-turn]')].find(e=>e.getBoundingClientRect().bottom>top+1);return [r.dataset.readingTurn,Math.round(r.getBoundingClientRect().top-top)]}''')
        settle();print(theme,dist(),rows.count(),gap.bounding_box(),errors,flush=True);assert dist()<=2
        rows.last.evaluate("e=>e.style.height='520px'");p.wait_for_timeout(120);assert dist()<=2
        v.evaluate('v=>v.scrollTop=60');settle();assert rows.count()==40,rows.count();before=anchor();print('anchor',before,flush=True)
        p.evaluate("switchTo('B')");settle();assert dist()<=2
        p.evaluate('grow(72)');settle();assert dist()<=2
        p.evaluate("switchTo('A')");settle();print('restored',anchor(),flush=True);assert before==anchor()
        field=p.locator('[contenteditable=true]').first;field.click();p.keyboard.insert_text('这是草稿');settle();old=dist();assert old>50
        def hint():return gap.evaluate('e=>getComputedStyle(e,"::after").opacity')
        p.mouse.move(20,20);p.wait_for_timeout(180);gap.hover();p.wait_for_timeout(180)
        assert gap.evaluate('e=>getComputedStyle(e).cursor')=='default'
        assert float(gap.evaluate('e=>getComputedStyle(e,"::before").opacity'))>0
        assert hint()=='0',hint()
        p.wait_for_timeout(440);assert hint()=='0.35',hint()
        assert '双击回到底部' in gap.evaluate('e=>getComputedStyle(e,"::after").content')
        p.mouse.move(20,20);p.wait_for_timeout(180);assert hint()=='0'
        gap.click();p.wait_for_timeout(120);assert abs(dist()-old)<2;expect(field).to_be_focused()
        gap.dblclick();assert dist()<=2;expect(field).to_have_text('这是草稿');expect(field).to_be_focused()
        if theme=='dark':assert not gap.evaluate("e=>e.classList.contains('reading-pulse')")
        p.wait_for_timeout(600);assert hint()=='0';assert gap.evaluate('e=>getComputedStyle(e).cursor')=='default'
        rows.last.evaluate("e=>e.style.height='600px'");p.wait_for_timeout(100);assert dist()<=2
        v.evaluate('v=>v.scrollTop-=450');p.wait_for_timeout(130);a=anchor();rows.last.evaluate("e=>e.style.height='900px'");p.wait_for_timeout(130);assert a==anchor()
        p.keyboard.press('Enter');settle();print(dist(),rows.last.inner_text(),field.inner_text(),errors);assert dist()<=2;assert not errors,errors
        p.evaluate("findText('消息 15 测试')");settle();expect(p.locator('[data-reading-turn="user-A15"]')).to_be_in_viewport()
        p.evaluate("findText('')");settle();gap.dblclick();settle();assert dist()<=2
        p.mouse.move(450,265);p.mouse.wheel(0,-350);settle();assert dist()>160
        gap.dblclick();settle();assert dist()<=2;assert not errors,errors
        print('passed',theme);p.close()
    browser.close()
