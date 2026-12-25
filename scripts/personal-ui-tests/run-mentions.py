from playwright.sync_api import sync_playwright,expect
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    for theme in ['light','dark']:
        page=browser.new_page(color_scheme=theme,viewport={'width':800,'height':660})
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:print(m.text[:250]) if m.type=='error' else None)
        page.goto('http://127.0.0.1:5298/mentions.html',wait_until='networkidle')
        print('errors',errors,flush=True)
        page.evaluate('(theme)=>document.documentElement.className=theme',theme)
        field=page.get_by_label('query');field.fill('请@')
        tabs=page.get_by_role('tab');expect(tabs).to_have_text(['全部','模型','技能','数据源','对话'])
        field.press('ArrowRight');expect(tabs.nth(1)).to_have_attribute('aria-selected','true')
        trigger=page.get_by_role('button',name='思考强度')
        panel=page.locator('[data-mention-effort][data-state=open]')
        trigger.click();expect(panel).to_be_visible();page.keyboard.press('Escape')
        expect(panel).to_have_count(0);expect(tabs).to_have_count(5)
        page.locator('[data-inline-menu]').evaluate("el=>el.style.left='500px'")
        trigger.click();expect(panel).to_have_attribute('data-side','left')
        panel.locator('[data-level=high]').click();expect(tabs).to_have_count(5)
        page.get_by_text('Astra',exact=True).click()
        badge=page.locator('[data-mention-text]');expect(badge).to_contain_text('高')
        field.fill('@技术');expect(tabs.first).to_have_attribute('aria-selected','true');tabs.nth(1).click();expect(page.get_by_role('option')).to_have_count(0)
        tabs.last.click();expect(field).to_have_value('@技术');field.press('Enter');expect(badge).to_contain_text('技术方案');badge.click()
        page.get_by_text('仅此条').first.click();page.get_by_text('选至此处').click();page.locator('summary').click();page.get_by_text('data/成果.txt').click();page.get_by_text('确定',exact=True).click();expect(badge).to_contain_text('已选内容')
        field.fill('@');field.press('Escape');expect(tabs).to_have_count(0);assert not errors,errors
        print(theme,'passed');page.close()
    browser.close()
