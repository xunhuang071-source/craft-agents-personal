import { ipcRenderer } from 'electron'
import { NOTION_QUOTE_CHANNEL, notionPageUrl } from '../shared/notion-browser-quote'

if (window.top === window && notionPageUrl(location.href)) {
  let last: { url: string; text: string; range: Range } | undefined
  const captureSelection = (event: Event) => {
    if (!event.isTrusted) return
    const url = location.href
    window.setTimeout(() => {
      if (location.href !== url) return
      const selection = window.getSelection()
      const text = selection?.toString() ?? ''
      if (!selection?.rangeCount || !text.trim()) return
      const range = selection.getRangeAt(0)
      if (last?.url === url && last.text === text && range.compareBoundaryPoints(Range.START_TO_START, last.range) === 0
        && range.compareBoundaryPoints(Range.END_TO_END, last.range) === 0) return
      last = { url, text, range: range.cloneRange() }
      ipcRenderer.send(NOTION_QUOTE_CHANNEL, url, text)
    }, 0)
  }
  document.addEventListener('selectionchange', () => {
    if (window.getSelection()?.isCollapsed) last = undefined
  })
  window.addEventListener('pointerup', captureSelection, true)
  window.addEventListener('keyup', captureSelection, true)
}
