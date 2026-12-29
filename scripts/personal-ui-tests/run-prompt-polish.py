"""Run against the local UI fixture only, with a controllable fake provider."""
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome', headless=True)
    for theme, width in [('light', 1220), ('dark', 680)]:
        page = b.new_page(color_scheme=theme,viewport={'width':width,'height':850})
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_default_timeout(3500)
        page.add_init_script('''localStorage.setItem('craft-prompt-polish', JSON.stringify({target:{model:'test',connection:'test'},thinking:'off'}));
        localStorage.setItem('craft-chat-spells',JSON.stringify(['grill me','MECE','管理视角','视角对齐','通俗易懂','转PPT'].map((name,slot)=>({name,prompt:'模拟咒语'+slot,slot,pinned:slot<3}))));''')
        page.goto('http://127.0.0.1:5298/mentions.html?reading',wait_until='networkidle',timeout=60000)
        page.evaluate('''theme=>{document.documentElement.className=theme;window.calls=[];window.cancelled=[];
          electronAPI.polishPrompt=(id,x,sys,c)=>new Promise(resolve=>{window.calls.push({id,x:JSON.parse(x),sys,c});window.finish=resolve});
          electronAPI.cancelPromptPolish=async id=>window.cancelled.push(id)}''',theme)
        field=page.locator('[contenteditable=true]').first
        lamp=page.locator('[data-prompt-polish]');wand=page.locator('[data-chat-spell-wand]')
        def state(x):
            try: expect(lamp).to_have_attribute('data-prompt-polish',x,timeout=2200)
            except Exception:
                print('state',lamp.get_attribute('data-prompt-polish'),'dom',field.inner_html()[:450],'errors',errors,flush=True);raise
        def reply(x):page.evaluate('x=>window.finish(x)',x)
        expect(lamp).to_be_visible();state('empty');assert lamp.bounding_box()['x']<wand.bounding_box()['x']
        field.click();page.keyboard.insert_text('我刚才说的原话');state('idle');lamp.click();state('pending');reply('这是润色结果。\n\n第二段。');state('active');expect(field).to_contain_text('第二段')
        page.keyboard.press('Meta+z');state('cached');expect(field).to_have_text('我刚才说的原话')
        page.keyboard.press('Meta+Shift+z');state('active');expect(field).to_contain_text('第二段')
        page.keyboard.insert_text('手动追加');expect(field).to_contain_text('手动追加');lamp.click();state('cached');expect(field).to_have_text('我刚才说的原话')
        lamp.click();state('active');expect(field).not_to_contain_text('手动追加');assert page.evaluate('calls.length')==1
        lamp.click();page.keyboard.insert_text('改动');state('idle');lamp.click();state('pending');lamp.click();reply('过期');state('idle');expect(field).to_contain_text('改动')
        lamp.click();state('pending');page.keyboard.insert_text('继续');reply('旧稿');state('idle');expect(field).to_contain_text('继续');assert page.evaluate('cancelled.length')==2
        field.fill('');page.evaluate('setNotes(2)');state('idle');lamp.click();state('pending');req=page.evaluate('calls.at(-1).x');assert len(req['annotations'])==2 and '意见1' in req['annotations'][0]['comment'] and '原文' in req['annotations'][0]['quote'] and not req['draft'].strip(),req
        reply('共性问题。\n#1 和 #2 分别修改。');state('active');expect(page.locator('[data-follow-up-summary] button')).to_have_text('2 条批注');lamp.click();state('cached');expect(field).to_have_text('');lamp.click();state('active')
        page.keyboard.press('Enter');page.wait_for_function('!!window.sent');assert page.evaluate('sent.includes("意见2") && sent.includes("共性问题") && sent.includes("Grill Me")')
        page.evaluate('setNotes(0)');state('empty');field.click();page.keyboard.insert_text('请分析');wand.click();items=page.locator('[role=menuitemcheckbox]');expect(items).to_have_count(6);assert items.locator('svg:first-child').count()==6
        items.nth(2).click();expect(field).to_contain_text('模拟咒语2');lamp.click();state('pending');draft=page.evaluate('calls.at(-1).x.draft');assert '{{KEEP_1}}' in draft and '模拟咒语' not in draft
        reply('优化：'+draft);state('active');expect(field.locator('[data-chat-spell]')).to_have_count(1);lamp.click();state('cached');expect(field).to_contain_text('请分析');assert not errors,errors
        wand.click();page.get_by_role('menuitem',name='管理咒语').click()
        dialog=page.get_by_role('dialog');expect(dialog).to_be_visible()
        dialog.locator('[aria-label^="选择图标"]').first.click()
        page.locator('[role="menuitemradio"]').filter(has_text='文档').click()
        dialog.locator('[data-move="1"]').first.click();dialog.get_by_role('button',name='保存',exact=True).click()
        page.wait_for_timeout(180);saved=page.evaluate("JSON.parse(localStorage['craft-chat-spells'])");assert saved[1]['icon']=='document' and saved[1]['slot']==0,saved
        wand.click();expect(items.nth(1)).to_contain_text('grill me');items.nth(2).click();expect(field).not_to_contain_text('模拟咒语2')
        field.fill('最后一段');lamp.click();state('pending');reply('');state('idle');expect(field).to_have_text('最后一段')
        lamp.click();state('pending');reply('新的草稿');state('active');page.evaluate("switchTo('B')");state('idle');page.evaluate("switchTo('A')");state('active');lamp.click();expect(field).to_have_text('最后一段')
        assert not errors,errors
        print(theme, 'PASS', flush=True);page.close()
    b.close()
