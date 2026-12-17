/// <reference path="./turndown.d.ts" />
import * as React from 'react'
import { Camera } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { resolveRangeFromOffsets } from '../annotations/annotation-core'
import './shutter.css'

type Mark = { mid: string; start?: number; end?: number; quote?: string }
type Selection = { selectedText: string; start: number; end: number }
export function Lens({ saved = false }: { saved?: boolean }) {
  return (
    <span className="relative inline-flex">
      <Camera className="size-3.5" />
      {saved && (
        <svg
          className="shutter-flash absolute -right-1 -top-1"
          viewBox="0 0 10 10"
          width="9"
          height="9"
        >
          <path
            fill="currentColor"
            d="M5 0Q5.5 4.5 10 5Q5.5 5.5 5 10Q4.5 5.5 0 5Q4.5 4.5 5 0"
          />
        </svg>
      )}
    </span>
  )
}
async function markdown(range: Range, quote: string) {
  try {
    const { default: Turndown } = await import('turndown')
    const box = document.createElement('div')
    let fragment: Node = range.cloneContents()
    for (let p = range.commonAncestorContainer; p; p = p.parentNode!) {
      if (
        p instanceof HTMLElement &&
        /^(STRONG|EM|B|I|A|CODE|S|DEL|H[1-6])$/.test(p.tagName)
      ) {
        const wrapper = p.cloneNode(false)
        wrapper.appendChild(fragment)
        fragment = wrapper
      }
      if (p instanceof HTMLElement && p.hasAttribute('data-ca-annotation-root'))
        break
    }
    box.appendChild(fragment)
    const converter = new Turndown({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
    })
    converter.remove(['button', 'script', 'style'])
    converter.addRule('table', {
      filter: 'table',
      replacement: (_s: string, node: HTMLTableElement) => {
        const rows = Array.from(
          node.rows,
          (r) =>
            '| ' +
            Array.from(r.cells, (c) =>
              c.textContent?.replaceAll('|', '\\|'),
            ).join(' | ') +
            ' |',
        )
        if (rows.length)
          rows.splice(1, 0, '|' + ' --- |'.repeat(node.rows[0]!.cells.length))
        return '\n\n' + rows.join('\n') + '\n\n'
      },
    })
    return converter.turndown(box.innerHTML) || quote
  } catch {
    return quote
  }
}
export function useShutter(
  sid: string | undefined,
  mid: string | undefined,
  text: string,
  root: React.RefObject<HTMLDivElement | null>,
) {
  const [marks, set] = React.useState<Mark[]>([])
  const { i18n } = useTranslation()
  const label = i18n.language?.startsWith('zh') ? '快门' : 'Shutter'
  const enabled = !!(sid && mid && 'shutter' in window)
  React.useEffect(() => {
    if (!enabled) return
    const refresh = () =>
      set(
        ((window as any).shutterMarks?.get(sid) || []).filter(
          (m: Mark) => m.mid === mid,
        ),
      )
    refresh()
    window.addEventListener('shutter:refresh', refresh)
    return () => window.removeEventListener('shutter:refresh', refresh)
  }, [enabled, sid, mid])
  React.useEffect(() => {
    const registry = (CSS as any).highlights
    if (!root.current || !registry || !marks.length) return
    if (!registry.has('shutter'))
      registry.set('shutter', new (window as any).Highlight())
    const h = registry.get('shutter'),
      ranges: Range[] = []
    const draw = () => {
      ranges.splice(0).forEach((r) => h.delete(r))
      for (const m of marks)
        if (m.start != null && m.end != null && root.current) {
          const r = resolveRangeFromOffsets(root.current, m.start, m.end)
          if (r && r.toString() === m.quote) {
            h.add(r)
            ranges.push(r)
          }
        }
    }
    draw()
    const observer = new MutationObserver(draw)
    observer.observe(root.current, {
      subtree: true,
      childList: true,
      characterData: true,
    })
    return () => {
      observer.disconnect()
      ranges.forEach((r) => h.delete(r))
    }
  }, [marks, root, text])
  async function capture(sel?: Selection) {
    const range =
      sel &&
      root.current &&
      resolveRangeFromOffsets(root.current, sel.start, sel.end)
    const value = sel
      ? range && range.toString() === sel.selectedText
        ? await markdown(range, sel.selectedText)
        : sel.selectedText
      : text
    window.dispatchEvent(
      new CustomEvent('shutter:capture', {
        detail: {
          sid,
          mid,
          text: value,
          start: sel?.start,
          end: sel?.end,
          quote: sel?.selectedText,
        },
      }),
    )
  }
  return { enabled, label, capture, saved: marks.some((m) => m.start == null) }
}
