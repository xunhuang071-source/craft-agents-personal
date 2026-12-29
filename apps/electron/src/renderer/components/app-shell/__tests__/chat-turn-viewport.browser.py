"""Small browser regression for actual layout and native selection. No server or app build."""
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

folder = Path(__file__).resolve().parents[1]
source = subprocess.check_output([
    'bun', '-e', "console.log(new Bun.Transpiler({loader:'ts'}).transformSync(await Bun.file(process.argv[1]).text()))",
    str(folder / 'chat-turn-viewport.ts'),
], text=True).replace('export function observeChatTurns', 'function observeChatTurns')
css = (folder.parents[1] / 'index.css').read_text()
css = css[css.index('[data-chat-history]'):css.index('.spinner {', css.index('[data-chat-history]'))]

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='chrome', headless=True, args=['--disable-background-networking'])
    page = browser.new_page()
    page.set_content('''<style>
      #chatViewport { height: 340px; width: 500px; overflow: auto }
      section { padding: 8px 0 3px; border-bottom: 1px solid; box-sizing: border-box; transition: all 200ms }
      .spinner-cube { animation: pulse 1s infinite }
      @keyframes pulse { from {opacity: .5} to {opacity: 1} }
    ''' + css + '</style><div id="chatViewport"><main id="list"></main></div>')
    page.add_script_tag(content=source)
    page.evaluate('''() => {
      for (let i = 0; i < 80; ++i) {
        const row = document.createElement('section')
        row.dataset.readingTurn = i
        if (i !== 79 && i !== 3) row.dataset.chatHistory = ''
        row.innerHTML = `<span>needle${i} ${'text '.repeat(62 + i % 3)}</span><i class="spinner-cube">*</i>`
        list.append(row)
      }
      window.initialHeight = chatViewport.scrollHeight
      chatViewport.scrollTop = chatViewport.scrollHeight
      window.tracker = observeChatTurns(chatViewport, list)
    }''')
    page.wait_for_function('list.firstChild.hasAttribute("data-chat-distant")')
    page.wait_for_timeout(260)
    state = page.evaluate('''() => ({initial: initialHeight, actual: chatViewport.scrollHeight,
        paused: getComputedStyle(list.firstChild.lastChild).animationPlayState,
        active: getComputedStyle(list.lastChild.lastChild).animationPlayState,
        skipped: tracker.rows().filter(r => !r.firstChild.checkVisibility({contentVisibilityAuto: true})).length,
        annotated: getComputedStyle(list.children[3]).contentVisibility,
        bottomGap: chatViewport.scrollHeight - chatViewport.scrollTop - chatViewport.clientHeight})''')
    print(state)
    assert state['initial'] == state['actual'] and state['bottomGap'] <= 1
    assert state['paused'] == 'paused' and state['active'] == 'running'
    assert state['skipped'] > 40 and state['annotated'] == 'visible'
    page.evaluate('list.children[40].scrollIntoView({block:"center"})')
    page.wait_for_function('!list.children[40].hasAttribute("data-chat-distant")')
    assert page.evaluate('''() => {
      const selection = getSelection()
      selection.setBaseAndExtent(list.children[39].firstChild.firstChild, 0, list.children[41].firstChild.firstChild, 8)
      return [39,40,41].every(i => selection.toString().includes('needle'+i))
    }''')
    page.evaluate('getSelection().removeAllRanges(); chatViewport.style.width="330px"')
    page.wait_for_timeout(300)
    assert page.evaluate('''() => {
      const rows = tracker.rows()
      const anchor = rows.find(r => r.getBoundingClientRect().bottom > chatViewport.getBoundingClientRect().top + 1)
      const top = anchor.getBoundingClientRect().top
      const earlier = document.createElement('section')
      earlier.dataset.readingTurn = 'earlier'
      earlier.dataset.chatHistory = ''
      earlier.textContent = 'earlier page'
      list.prepend(earlier)
      chatViewport.scrollTop += anchor.getBoundingClientRect().top - top
      return Math.abs(anchor.getBoundingClientRect().top - top) < 1
    }''')
    page.wait_for_function('tracker.rows().length === 81')
    page.evaluate('list.firstChild.remove()')
    page.wait_for_function('tracker.rows().length === 80')
    page.wait_for_timeout(260)
    sizes = page.evaluate('''() => {
      const before = chatViewport.scrollHeight
      tracker.disconnect()
      return [before, chatViewport.scrollHeight]
    }''')
    print('width change', sizes)
    assert sizes[0] == sizes[1]
    assert page.evaluate('!list.querySelector("[data-chat-distant]")')
    browser.close()
