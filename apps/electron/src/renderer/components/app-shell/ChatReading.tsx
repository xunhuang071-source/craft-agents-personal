import * as React from 'react'
import './chat-reading.css'

type Position = { top: number; count: number; total: number; anchor?: string; offset: number }
// No transcript or user text. Missing entries follow the tail, including new chats.
const positions = new Map<string, Position>()
export function readingCount(key: string, page: number, total: number) {
  const pos = positions.get(key)
  return pos ? Math.max(page, pos.count + Math.max(0, total - pos.total)) : page
}
export type ReadingControl = { jump: () => void; pause: () => void }
export const ReadingContext = React.createContext<(() => void) | null>(null)

// Mount inside the loaded motion node: AnimatePresence may keep the old session
// on screen for several frames before the new session's turns exist.
export function ChatReading({
  id,
  control,
  following,
  search,
  total,
  more,
}: {
  id: string
  control: React.MutableRefObject<ReadingControl | null>
  following: React.MutableRefObject<boolean>
  search: boolean
  total: number
  more: () => void
}) {
  const marker = React.useRef<HTMLSpanElement>(null)
  const full = React.useRef(total)
  full.current = total
  const load = React.useRef(more)
  load.current = more
  React.useLayoutEffect(() => {
    const viewport = marker.current?.closest<HTMLElement>('[data-radix-scroll-area-viewport]')
    const content = viewport?.firstElementChild
    if (!viewport || !content) return
    const rows = () => Array.from(content.querySelectorAll<HTMLElement>('[data-reading-turn]'))
    const saved = positions.get(id)
    following.current = !saved && !search
    let lastHeight = viewport.scrollHeight
    let lastSize = viewport.clientHeight
    let previous = viewport.scrollTop
    const unstick = (event: WheelEvent) => {
      if (event.deltaY < 0 && !event.ctrlKey && viewport.scrollTop > 0) pause()
    }
    let pending = search ? undefined : saved
    let loading = false
    const show = () =>
      viewport
        .closest('[data-focus-zone="chat"]')
        ?.toggleAttribute(
          'data-can-jump',
          viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 2,
        )
    const record = () => {
      if (following.current) {
        positions.delete(id)
        return
      }
      const turns = rows(),
        top = viewport.getBoundingClientRect().top
      // Only measure log(n) boxes on long, paginated histories.
      let lo = 0,
        hi = turns.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (turns[mid]!.getBoundingClientRect().bottom > top + 1) hi = mid
        else lo = mid + 1
      }
      const row = turns[lo]
      positions.delete(id)
      positions.set(id, {
        top: viewport.scrollTop,
        count: turns.length,
        total: full.current,
        anchor: row?.dataset.readingTurn,
        offset: row ? row.getBoundingClientRect().top - top : 0,
      })
      if (positions.size > 200) positions.delete(positions.keys().next().value!)
    }
    const align = () => {
      if (!viewport.clientHeight) return
      if (following.current) viewport.scrollTop = viewport.scrollHeight
      else if (pending) {
        const row = pending.anchor
          ? content.querySelector<HTMLElement>(`[data-reading-turn="${CSS.escape(pending.anchor)}"]`)
          : null
        viewport.scrollTop = row
          ? viewport.scrollTop +
            row.getBoundingClientRect().top -
            viewport.getBoundingClientRect().top -
            pending.offset
          : pending.top
      }
      lastHeight = viewport.scrollHeight
      lastSize = viewport.clientHeight
      previous = viewport.scrollTop
      show()
    }
    const jump = () => {
      pending = undefined
      following.current = true
      positions.delete(id)
      align()
    }
    const pause = () => {
      pending = undefined
      following.current = false
    }
    const scroll = () => {
      // Chromium can anchor a layout shift before the ResizeObserver runs.
      if (following.current && (lastHeight !== viewport.scrollHeight || lastSize !== viewport.clientHeight)) {
        align()
        return
      }
      const top = viewport.scrollTop
      if (Math.abs(top - previous) < 0.5) {
        show()
        return
      }
      const up = top < previous
      previous = top
      pending = undefined
      following.current = viewport.scrollHeight - top - viewport.clientHeight <= 2
      record()
      show()
      if (
        up &&
        top < 100 &&
        !loading &&
        !following.current &&
        (positions.get(id)?.count ?? 0) < full.current
      ) {
        loading = true
        pending = positions.get(id)
        load.current()
      }
    }
    const observer = new ResizeObserver(() => {
      const prepended = loading
      loading = false
      align()
      if (prepended && pending) {
        record()
        pending = positions.get(id)
      }
    })
    const owner = { jump, pause }
    control.current = owner
    align()
    observer.observe(content)
    observer.observe(viewport)
    viewport.addEventListener('wheel', unstick, { passive: true })
    viewport.addEventListener('scroll', scroll)
    return () => {
      observer.disconnect()
      viewport.removeEventListener('wheel', unstick)
      viewport.removeEventListener('scroll', scroll)
      if (control.current === owner) {
        control.current = null
        viewport.closest('[data-focus-zone="chat"]')?.removeAttribute('data-can-jump')
      }
    }
  }, [id, control, following])
  return <span hidden ref={marker} />
}

// Match the round joins and 2/24 stroke of the composer's Lucide ArrowUp.
function cursor(el: HTMLElement, landed: boolean) {
  const color = getComputedStyle(el).color
  const shape = `<path transform="translate(0 ${landed ? 2 : 0})" d="M12 3v13 M5.5 9.5 12 16l6.5-6.5"/><path d="M5 21h14"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="${getComputedStyle(el).getPropertyValue('--background').trim() || 'white'}" stroke-width="4">${shape}</g><g stroke="${color}" stroke-width="2">${shape}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 10 17, pointer`
}
export function ReadingSpacer() {
  const jump = React.useContext(ReadingContext)
  if (!jump) return <div className="flex-1" />
  return (
    <div
      className="flex-1 self-stretch reading-spacer"
      data-reading-spacer=""
      onPointerEnter={(e) => {
        const el = e.currentTarget
        el.style.setProperty('--rest', cursor(el, false))
        el.style.setProperty('--land', cursor(el, true))
      }}
      onPointerMove={(e) => {
        const el = e.currentTarget
        el.style.setProperty('--spot', `${e.clientX - el.getBoundingClientRect().left}px`)
      }}
      onMouseDown={(e) => {
        if (e.button === 0 && e.currentTarget.closest('[data-can-jump]')) e.preventDefault()
      }}
      onDoubleClick={(e) => {
        const el = e.currentTarget
        if (e.button !== 0 || !el.closest('[data-can-jump]')) return
        e.preventDefault()
        e.stopPropagation()
        jump()
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
          el.classList.add('reading-pulse')
        }
      }}
      onAnimationEnd={(e) => {
        if (e.animationName === 'reading-bloom') e.currentTarget.classList.remove('reading-pulse')
      }}
    />
  )
}
