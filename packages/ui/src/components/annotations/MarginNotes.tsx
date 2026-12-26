import * as React from 'react'
import { createPortal } from 'react-dom'
import type { AnnotationV1 } from '@craft-agent/core'
import type { AnnotationOverlayChip } from './annotation-overlay-geometry'
import { getAnnotationNoteText } from './follow-up-state'

export const AnnotationNumbers = React.createContext<ReadonlyMap<string, number>>(new Map())
// Portal outside the response's clipped scrolling surface, but inside this turn.
export function MarginNotes({
  layer,
  chips,
  annotations,
  hover,
  setHover,
  open,
}: {
  layer: React.RefObject<HTMLDivElement | null>
  chips: AnnotationOverlayChip[]
  annotations: Map<string, AnnotationV1>
  hover?: string
  setHover: (id?: string) => void
  open: (id: string, index: number, x: number, y: number) => void
}) {
  const [box, setBox] = React.useState<{
    host: HTMLElement
    width: number
    top: number
    min: number
    max: number
  }>()
  React.useEffect(() => {
    const root = layer.current,
      host = root?.closest<HTMLElement>('[data-note-margin]')
    if (!root || !host || root.closest('[data-md-inline]')) return
    const clip = root.closest<HTMLElement>('[data-search-root="response"]')
    const pane = host.closest<HTMLElement>('[data-radix-scroll-area-viewport]')
    function update() {
      const h = host!.getBoundingClientRect(),
        r = root!.getBoundingClientRect(),
        v = clip?.getBoundingClientRect() ?? h
      const width = Math.min(244, (pane?.getBoundingClientRect().right ?? window.innerWidth) - h.right - 32)
      setBox({ host: host!, width, top: r.top - h.top, min: v.top - h.top, max: v.bottom - h.top })
    }
    update()
    const observer = new ResizeObserver(update)
    ;[root, host, clip, pane].forEach((el) => el && observer.observe(el))
    window.addEventListener('resize', update)
    clip?.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      clip?.removeEventListener('scroll', update)
    }
  }, [layer])
  if (!box || box.width < 128) return null
  const full = box.width >= 185
  const height = full ? 64 : 46
  let next = box.min
  return createPortal(
    <div
      data-ca-canonical-ignore="true"
      data-margin-notes
      className="absolute pointer-events-none top-0 z-[3]"
      style={{ left: 'calc(100% + 12px)', width: box.width }}
    >
      {[...chips]
        .sort((a, b) => a.top - b.top)
        .map((chip) => {
          const annotation = annotations.get(chip.id),
            y = chip.top + box.top
          if (!annotation || !chip.pendingFollowUp || y < box.min - 2 || y >= box.max) return null
          const top = Math.max(next, Math.min(y - 6, box.max - height))
          if (top + height > box.max + 1) return null
          next = top + height + 4
          const quote = annotation.target.selectors.find((s) => s.type === 'text-quote')
          const note = getAnnotationNoteText(annotation)
          return (
            <button
              key={chip.id}
              type="button"
              data-margin-note={chip.id}
              className="absolute flex w-full pointer-events-auto items-start gap-1.5 px-1.5 py-1 rounded-[6px] text-left text-[13px] leading-[18px] text-foreground/80 transition-colors select-none"
              style={{
                top,
                backgroundColor: `color-mix(in srgb, var(--foreground) ${hover === chip.id ? '6' : '2'}%, transparent)`,
              }}
              title={note}
              onMouseEnter={() => setHover(chip.id)}
              onMouseLeave={() => setHover()}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                open(chip.id, chip.index, rect.left + rect.width / 2, rect.top - 6)
              }}
            >
              <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-[4px] bg-background px-0.5 text-[10px] font-medium text-foreground shadow-minimal">
                {chip.index}
              </span>
              <span className="min-w-0">
                {full && quote?.type === 'text-quote' && (
                  <span className="block italic truncate text-foreground/55">{quote.exact}</span>
                )}
                <span className="line-clamp-2 break-words">{note}</span>
              </span>
            </button>
          )
        })}
    </div>,
    box.host,
  )
}
