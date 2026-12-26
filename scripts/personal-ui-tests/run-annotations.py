from playwright.sync_api import sync_playwright,expect
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    for theme in ['light','dark']:
        p=b.new_page(color_scheme=theme,viewport={'width':1580,'height':880})
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.set_default_timeout(8000)
        p.goto('http://127.0.0.1:5298/mentions.html?reading',wait_until='networkidle',timeout=60000)
        p.wait_for_timeout(450)
        summary=p.locator('[data-follow-up-summary] button');margin=p.locator('[data-margin-note]');rows=p.locator('[data-follow-up-item]')
        heights=[]
        for n in [1,5,6,30]:
            p.evaluate('setNotes(%d)'%n);expect(summary).to_have_text(f'{n} 条批注');p.wait_for_timeout(440)
            heights.append(p.locator('[data-composer-content]').bounding_box()['height'])
        print(theme,heights,margin.count(),errors,flush=True);assert max(heights)-min(heights)<2
        expect(margin.first).to_be_visible();expect(margin.first).to_contain_text('意见')
        assert all('原文' not in text for text in margin.all_text_contents())
        mark=p.locator('[data-ca-highlight]').first
        def visual():
            p.wait_for_timeout(230)
            color,outline,shadow,border=mark.evaluate('e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.outlineStyle,s.boxShadow,s.borderTopWidth]}')
            assert (outline,shadow,border)==('none','none','0px'),(outline,shadow,border)
            return color
        rest=visual();margin.first.hover();lit=visual();assert lit!=rest,(lit,rest)
        margin.first.click();p.mouse.move(10,10);assert visual()==lit
        p.keyboard.press('Escape');p.wait_for_timeout(380);assert visual()==rest
        print('highlight',rest,lit,flush=True)
        boxes=[el.bounding_box() for el in margin.all()];assert all(a['y']+a['height']<=b['y']+1 for a,b in zip(boxes,boxes[1:]))
        summary.click();expect(rows).to_have_count(30);expect(rows.last).to_contain_text('意见30')
        expect(rows.first.locator('.italic')).to_contain_text('段落1原文内容')
        panel=p.locator('[data-slot=popover-content]');p.wait_for_timeout(300)
        assert rows.first.bounding_box()['y']==rows.nth(1).bounding_box()['y']
        rows.first.locator('[role=button]').hover();expect(p.get_by_role('tooltip')).to_contain_text('段落1原文内容')
        panel.hover();p.mouse.wheel(0,750);p.wait_for_timeout(420);assert panel.evaluate('e=>e.scrollTop')>0
        rows.last.click();expect(rows).to_have_count(0);expect(p.locator('[data-ca-annotation-island]').first).to_be_visible()
        p.keyboard.press('Escape');p.wait_for_timeout(400);summary.click();expect(rows).to_have_count(30);p.wait_for_timeout(280);p.keyboard.press('Escape');expect(rows).to_have_count(0)
        p.set_viewport_size({'width':830,'height':780});expect(margin).to_have_count(0);expect(p.locator('[data-ca-annotation-index]')).to_have_count(30)
        field=p.locator('[contenteditable=true]').first;field.click();p.keyboard.insert_text('汇总');p.keyboard.press('Enter');p.wait_for_function('!!window.sent');sent=p.evaluate('window.sent');assert '[#30]' in sent and '意见1' in sent and '意见30' in sent
        assert not errors,errors;p.close()
    b.close()
