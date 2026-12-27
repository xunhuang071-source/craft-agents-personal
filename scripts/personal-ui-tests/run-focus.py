from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    for theme, motion in [('light','no-preference'),('dark','no-preference'),('dark','reduce')]:
        p=browser.new_page(color_scheme=theme,reduced_motion=motion)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto('http://127.0.0.1:5298/focus.html',wait_until='networkidle',timeout=60000)
        print(theme,motion,errors,flush=True)
        p.evaluate('theme=>document.documentElement.classList.toggle("dark",theme==="dark")',theme)
        btn=p.locator('button[aria-pressed]'); expect(btn).to_have_attribute('aria-label','专注一下')
        assert btn.bounding_box()['width']==btn.bounding_box()['height']==26
        def dots():
            return btn.locator('circle').evaluate_all('cs=>cs.map(c=>[c.cx.baseVal.value,c.r.baseVal.value,+getComputedStyle(c).opacity])')
        original=dots(); print(original,flush=True)
        btn.hover();expect(p.get_by_role('tooltip')).to_contain_text('专注一下');assert dots()==original
        print(p.get_by_role('tooltip').inner_text(),flush=True)
        btn.click();p.wait_for_timeout(95);mid=dots();p.wait_for_timeout(330);after=dots();print(mid,after,flush=True)
        assert (mid==after)==(motion=='reduce')
        assert after[0]==[4.625,.875,.35] and after[-1][1]==2.25
        p.mouse.move(200,200);btn.hover();expect(p.get_by_role('tooltip')).to_contain_text('回到全局')
        p.keyboard.press('Meta+Period');p.wait_for_timeout(420);assert dots()==original
        for _ in range(4):btn.click()
        p.wait_for_timeout(450);assert dots()==original
        p.goto('http://127.0.0.1:5298/focus.html?active',wait_until='networkidle');assert dots()==after
        assert not errors, errors
        p.close()
    browser.close()
