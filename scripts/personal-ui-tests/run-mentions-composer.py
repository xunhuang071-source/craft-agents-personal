from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    for theme in ['light','dark']:
        page=browser.new_page(color_scheme=theme,viewport={'width':880,'height':720})
        page.set_default_timeout(4500)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto('http://127.0.0.1:5298/mentions.html?full',wait_until='networkidle',timeout=25000)
        page.evaluate('(theme)=>document.documentElement.className=theme',theme)
        field=page.locator('[contenteditable=true]').first
        field.click();page.keyboard.insert_text('请@')
        tabs=page.get_by_role('tab');expect(tabs).to_have_count(5)
        page.get_by_role('tab',name='对话').click();expect(page.get_by_role('option')).to_have_count(1)
        page.get_by_role('tab',name='模型').click()
        effort=page.get_by_role('button',name='思考强度',exact=True)
        panel=page.locator('[data-mention-effort][data-state=open]')
        effort.hover();expect(panel).to_be_visible();print(theme,panel.inner_text(),panel.get_attribute('data-side'),flush=True)
        expect(panel).to_have_attribute('data-side','right')
        expect(panel.locator('svg')).to_have_count(1)
        high=panel.locator('[data-level=high]');label=high.inner_text();high.click()
        expect(panel).to_have_count(0);expect(tabs).to_have_count(5);expect(effort).to_have_text(label)
        expect(field).to_be_focused();page.keyboard.press('Enter')
        badge=page.locator('[data-mention-text]');expect(badge).to_contain_text(label)
        page.wait_for_timeout(180);badge.click();expect(panel).to_be_visible();expect(page.locator('dialog')).to_have_count(0)
        low=panel.locator('[data-level=low]');label=low.inner_text();low.click();expect(badge).to_contain_text(label)
        expect(panel).to_have_count(0);field.click();page.keyboard.press('End');page.keyboard.insert_text('审查');page.keyboard.press('Enter');page.wait_for_timeout(300)
        sent=page.evaluate('window.sent');assert sent and 'low' in sent and '审查' in sent,(sent,errors)
        field.click();page.keyboard.insert_text('和@');page.get_by_role('tab',name='对话').click()
        page.get_by_role('option').click();expect(badge).to_contain_text('项目方案');badge.click()
        expect(page.locator('dialog')).to_have_count(0);expect(badge).not_to_contain_text('发送任务')
        field.click();page.keyboard.press('End');page.keyboard.insert_text('一起分析');page.keyboard.press('Enter')
        page.wait_for_function("window.sent.includes('[conversation:') && window.sent.includes('一起分析')")
        assert not errors,errors
        print(theme,'passed');page.close()
    browser.close()
