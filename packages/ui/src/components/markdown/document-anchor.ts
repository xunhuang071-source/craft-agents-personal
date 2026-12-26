import type { AnnotationV1 } from '@craft-agent/core'
import { collectTextSegments } from '../annotations/annotation-core'

// Source offsets are UTF-16 indices like unist and DOM Range. Display columns count Unicode code points.
export type DocumentAnchor = { start: number; end: number; before: string; after: string; raw: string }
type Node = {
  type: string
  tagName?: string
  value?: string
  position?: { start: { offset?: number }; end: { offset?: number } }
  children?: Node[]
  properties?: Record<string, unknown>
}
export function markSourceText() {
  return (tree: Node) => {
    const visit = (parent: Node) => {
      if (
        !parent.children ||
        ['code', 'pre', 'svg', 'math', 'script', 'style'].includes(parent.tagName ?? '')
      )
        return
      parent.children = parent.children.map((child) => {
        const start = child.position?.start.offset,
          end = child.position?.end.offset
        if (child.type === 'text' && start != null && end != null && child.value?.trim())
          return {
            type: 'element',
            tagName: 'span',
            properties: { 'data-md-start': start, 'data-md-end': end },
            children: [child],
          }
        visit(child)
        return child
      })
    }
    visit(tree)
  }
}
export function captureSource(
  root: HTMLElement,
  source: string,
  annotation: AnnotationV1,
): DocumentAnchor | undefined {
  const pos = annotation.target.selectors.find((s) => s.type === 'text-position')
  if (!pos || pos.type !== 'text-position') return
  const segments = collectTextSegments(root)
  const point = (index: number) => {
    const seg = segments.find((s) => s.start <= index && index < s.end)
    const el = seg?.node.parentElement?.closest<HTMLElement>('[data-md-start]')
    if (!seg || !el) return
    const start = Number(el.dataset.mdStart),
      end = Number(el.dataset.mdEnd)
    if (source.slice(start, end) !== seg.node.data) return
    return start + index - seg.start
  }
  const start = point(pos.start),
    last = point(pos.end - 1)
  if (start === undefined || last === undefined || last < start) return
  const end = last + 1
  return {
    start,
    end,
    raw: source.slice(start, end),
    before: source.slice(Math.max(0, start - 32), start),
    after: source.slice(end, end + 32),
  }
}
export function locateSource(anchor: DocumentAnchor | undefined, original: string, current: string) {
  if (!anchor || !anchor.raw) return
  let { start, end, raw, before, after } = anchor
  if (original !== current) {
    const matches: number[] = []
    for (let i = current.indexOf(raw); i >= 0; i = current.indexOf(raw, i + 1)) {
      if (
        current.slice(Math.max(0, i - before.length), i) === before &&
        current.slice(i + raw.length, i + raw.length + after.length) === after
      )
        matches.push(i)
      if (matches.length > 1) return
    }
    if (matches.length > 1 || (!before && !after)) return
    if (matches.length === 1) {
      start = matches[0]!
      end = start + raw.length
    } else {
      const compact = (str: string) => str.replace(/\s+/gu, ' ')
      const pattern = compact(raw)
        .split(' ')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('\\s+')
      if (!pattern || pattern.length > 1024) return
      const re = new RegExp(pattern, 'gu')
      let match: RegExpExecArray | null,
        hit = false
      while ((match = re.exec(current))) {
        const i = match.index,
          j = i + match[0].length
        if (
          !compact(current.slice(Math.max(0, i - 256), i)).endsWith(compact(before)) ||
          !compact(current.slice(j, j + 256)).startsWith(compact(after))
        )
          continue
        if (hit) return
        hit = true
        start = i
        end = j
      }
      if (!hit) return
      raw = current.slice(start, end)
    }
  }
  if (current.slice(start, end) !== raw) return
  const point = (offset: number) => {
    const lines = current.slice(0, offset).split(/\r\n?|\n/)
    return `${lines.length}:${Array.from(lines.at(-1)!).length + 1}`
  }
  return { start, end, range: `${point(start)}–${point(end)}` }
}
