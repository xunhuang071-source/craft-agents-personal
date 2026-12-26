from playwright.sync_api import sync_playwright,expect
import json
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    for theme in ['light','dark']:
        p=b.new_page(color_scheme=theme,viewport={'width':1520,'height':885});p.set_default_timeout(8500)
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto('http://127.0.0.1:5298/mentions.html?reading',wait_until='networkidle',timeout=60000)
        p.wait_for_timeout(500)
        p.evaluate('s=>{window.testMarkdown=s;setNotes(-1)}','# 项目方案\n\n你好，**你好**，你好，第四个你好，第五个你好。\n\n|目标|\n|---|\n|绩效|\n\n后文')
        inline=p.locator('[data-md-inline]');modal=p.locator('[data-ca-overlay-surface]');summary=p.locator('[data-follow-up-summary] button')
        def select(target,note):
            expect(target).to_be_visible();p.wait_for_timeout(350);rect=target.bounding_box();y=rect['y']+rect['height']/2
            p.mouse.move(rect['x']+1,y);p.mouse.down();p.mouse.move(rect['x']+rect['width']-1,y,steps=9);p.mouse.up()
            island=p.locator('[data-ca-annotation-island]');expect(island).to_have_count(1)
            island.get_by_text('追问',exact=True).click();field=island.locator('textarea:not([readonly])').first;field.fill(note);field.press('Enter');p.wait_for_timeout(520)
        select(inline.locator('strong span'),'改第二个');expect(summary).to_have_text('1 条批注')
        p.locator('[title="展开预览"]').click();expect(modal.locator('[data-ca-annotation-index]')).to_have_count(1);expect(modal.locator('[data-margin-note]')).to_have_count(1)
        select(modal.locator('td [data-md-start]').first,'核对表格');expect(modal.locator('[data-ca-annotation-index]')).to_have_count(2)
        p.keyboard.press('Escape');expect(modal).to_have_count(0);expect(summary).to_have_text('2 条批注');expect(inline.locator('[data-ca-annotation-index]')).to_have_count(2)
        summary.click();p.locator('[data-follow-up-item]').first.get_by_text('1',exact=True).click();expect(modal.locator('[data-ca-annotation-index]')).to_have_count(2);p.wait_for_timeout(300);p.keyboard.press('Escape');expect(modal).to_have_count(0)
        if theme=='dark':p.evaluate('window.testMarkdown="新增一行\\n"+window.testMarkdown')
        field=p.locator('[contenteditable=true]').first;field.click();p.keyboard.insert_text('按意见修改');p.keyboard.press('Enter');p.wait_for_function('!!window.anchors');sent,anchors=p.evaluate('[window.sent,window.anchors]');meta=json.loads(anchors);print(theme,sent,meta,flush=True)
        delta=int(theme=='dark');assert meta[0]['range']==f'{3+delta}:6–{3+delta}:8';assert meta[1]['range']==f'{7+delta}:2–{7+delta}:4';assert 'example.md' not in sent and '改第二个' in sent and '核对表格' in sent
        expect(summary).to_have_count(0);assert not errors,errors;p.close()
    b.close()
