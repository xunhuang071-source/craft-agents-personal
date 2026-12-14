import { ipcRenderer } from 'electron'
import { NOTION_QUOTE_CHANNEL, VISUAL_REVIEW_IMPORT_CHANNEL, WEB_ANNOTATION_MODE_CHANNEL, WEB_ANNOTATION_CAPTURE_CHANNEL, notionPageUrl } from '../shared/notion-browser-quote'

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

if (window.top === window && location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  window.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('workbench') && document.getElementById('add-to-chat')) {
      document.documentElement.dataset.craftReviewDesktop = 'true'
    }
  }, { once: true })
  let waitingForBatch = false
  let prepareTimeout: number | undefined
  const report = (result: { ok: boolean; missing?: number }) => {
    window.dispatchEvent(new CustomEvent('craft:review-import-result', { detail: JSON.stringify(result) }))
  }
  window.addEventListener('click', event => {
    if (!event.isTrusted || !(event.target instanceof Element)) return
    const button = event.target.closest<HTMLButtonElement>('button#add-to-chat')
    if (!button || button.disabled || !document.getElementById('workbench')) return
    waitingForBatch = true
    clearTimeout(prepareTimeout)
    prepareTimeout = window.setTimeout(() => {
      waitingForBatch = false
      report({ ok: false })
    }, 30_000)
  }, true)
  window.addEventListener('craft:review-batch-cancelled', () => {
    waitingForBatch = false
    clearTimeout(prepareTimeout)
  })
  window.addEventListener('craft:review-batch-ready', async event => {
    if (!waitingForBatch || !(event instanceof CustomEvent) || typeof event.detail !== 'string' || event.detail.length > 200) return
    waitingForBatch = false
    clearTimeout(prepareTimeout)
    try {
      const { id, assetId } = JSON.parse(event.detail)
      report(await ipcRenderer.invoke(VISUAL_REVIEW_IMPORT_CHANNEL, id, assetId))
    } catch {
      report({ ok: false })
    }
  })
}

if (window.top === window && ['http:', 'https:'].includes(location.protocol)) {
  let mode: 'off' | 'element' | 'region' = 'off'
  let start: { x: number; y: number } | undefined
  const box = document.createElement('div')
  Object.assign(box.style, { position: 'fixed', pointerEvents: 'none', display: 'none', zIndex: '2147483647', outline: '2px solid #8067db', background: '#8067db26', borderRadius: '4px' })
  const paint = (x: number, y: number, width: number, height: number) => {
    if (!box.isConnected) document.documentElement.append(box)
    Object.assign(box.style, { display: 'block', left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` })
  }
  ipcRenderer.on(WEB_ANNOTATION_MODE_CHANNEL, (_event, next) => {
    mode = next
    start = undefined
    box.style.display = 'none'
  })
  window.addEventListener('pointermove', event => {
    if (!event.isTrusted || !(event.target instanceof Element) || mode === 'off') return
    if (start) paint(Math.min(start.x, event.clientX), Math.min(start.y, event.clientY), Math.abs(event.clientX - start.x), Math.abs(event.clientY - start.y))
    else if (mode === 'element') {
      const rect = event.target.getBoundingClientRect()
      paint(rect.x, rect.y, rect.width, rect.height)
    }
  }, true)
  window.addEventListener('pointerdown', event => {
    if (event.isTrusted && event.button === 0 && mode === 'region') {
      event.preventDefault()
      start = { x: event.clientX, y: event.clientY }
    }
  }, true)
  window.addEventListener('pointerup', event => {
    if (!event.isTrusted || event.button !== 0 || !start) return
    const x = Math.min(start.x, event.clientX), y = Math.min(start.y, event.clientY)
    const width = Math.abs(event.clientX - start.x), height = Math.abs(event.clientY - start.y)
    start = undefined
    box.style.display = 'none'
    if (width >= 4 && height >= 4) ipcRenderer.send(WEB_ANNOTATION_CAPTURE_CHANNEL, location.href, '网页框选区域', { x, y, width, height })
  }, true)
  window.addEventListener('pointercancel', () => { start = undefined; box.style.display = 'none' }, true)
  window.addEventListener('click', event => {
    if (!event.isTrusted || mode === 'off' || !(event.target instanceof Element)) return
    if (mode === 'element' && window.getSelection()?.toString().trim()) {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!notionPageUrl(location.href)) ipcRenderer.send(WEB_ANNOTATION_CAPTURE_CHANNEL, location.href, window.getSelection()?.toString(), null)
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    if (mode === 'region') return
    const target = event.target
    const bounds = target.getBoundingClientRect()
    box.style.display = 'none'
    const text = (target.textContent?.trim() || target.getAttribute('aria-label') || target.getAttribute('alt') || target.localName).slice(0, 2000)
    ipcRenderer.send(WEB_ANNOTATION_CAPTURE_CHANNEL, location.href, text, { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height })
  }, true)
  window.addEventListener('pointerleave', () => { if (!start) box.style.display = 'none' }, true)
}
