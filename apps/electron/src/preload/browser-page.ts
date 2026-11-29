import { ipcRenderer } from 'electron'
import { NOTION_QUOTE_CHANNEL, notionPageUrl } from '../shared/notion-browser-quote'

if (window.top === window && notionPageUrl(location.href)) {
  let lastText = ''
  let lastUrl = ''
  const captureSelection = (event: Event) => {
    if (!event.isTrusted) return
    const url = location.href
    window.setTimeout(() => {
      if (location.href !== url) return
      const text = window.getSelection()?.toString() ?? ''
      if (url === lastUrl && text === lastText) return
      lastUrl = url
      lastText = text
      if (text.trim()) ipcRenderer.send(NOTION_QUOTE_CHANNEL, url, text)
    }, 0)
  }
  window.addEventListener('pointerup', captureSelection, true)
  window.addEventListener('keyup', captureSelection, true)
}
