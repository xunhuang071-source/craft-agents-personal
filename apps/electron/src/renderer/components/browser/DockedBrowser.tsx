// Main-window BrowserView positioning follows Craft Agents OSS PR #495.
import { useCallback, useEffect, useRef, useState } from 'react'
import { PanelRightClose, SquareArrowOutUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

const WIDTH_KEY = 'craft-browser-dock-width'
const DEFAULT_WIDTH = 520
const MIN_WIDTH = 240
const clampWidth = (width: number) => Math.max(MIN_WIDTH, Math.min(window.innerWidth * 0.52, width))

export function DockedBrowser({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const page = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const [width, setWidth] = useState(() => clampWidth(Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH))

  useEffect(() => {
    const api = window.electronAPI.browserDock
    const element = page.current
    if (!api || !element) return
    let opened = false
    let frame: number | undefined
    const sync = () => {
      const { x, y, width, height } = element.getBoundingClientRect()
      if (!width || !height) return
      const action = opened ? 'resize' : 'open'
      opened = true
      void api.update(action, { x, y, width, height }).catch(() => {
        toast.error(t('toast.failedToCreateBrowser'))
        onClose()
      })
    }
    const schedule = () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(sync)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(element)
    window.addEventListener('resize', schedule)
    const unsubscribe = api.onClosed(onClose)
    sync()
    return () => {
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      unsubscribe()
      void api.update('close')
    }
  }, [onClose, t])

  const resize = useCallback((value: number) => {
    const next = clampWidth(value)
    setWidth(next)
    localStorage.setItem(WIDTH_KEY, String(next))
  }, [])

  return (
    <aside aria-label={t('browserDock.title')} className="relative flex min-h-0 shrink-0 flex-col border-l border-border bg-background" style={{ width: `min(${width}px, 52vw)` }}>
      <div
        role="separator"
        aria-label={t('browserDock.resize')}
        aria-orientation="vertical"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={Math.max(MIN_WIDTH, Math.floor(window.innerWidth * 0.52))}
        aria-valuenow={Math.floor(width)}
        tabIndex={0}
        className="absolute -left-2 top-0 bottom-0 z-10 w-3 cursor-col-resize touch-none hover:bg-border/70 focus-visible:bg-ring"
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          drag.current = { x: event.clientX, width: event.currentTarget.parentElement!.clientWidth }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          resize(drag.current.width + drag.current.x - event.clientX)
        }}
        onLostPointerCapture={() => { drag.current = null }}
        onDoubleClick={() => resize(DEFAULT_WIDTH)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          resize((event.currentTarget.parentElement?.clientWidth ?? width) + (event.key === 'ArrowLeft' ? 24 : -24))
        }}
      />
      <header className="flex h-8 shrink-0 items-center gap-1 px-2">
        <span className="mr-auto text-xs font-medium">{t('browserDock.title')}</span>
        <Button size="icon" variant="ghost" className="size-7" title={t('browserDock.popOut')} aria-label={t('browserDock.popOut')}
          onClick={() => { void window.electronAPI.browserDock?.update('pop-out').then(onClose) }}>
          <SquareArrowOutUpRight className="size-3.5" />
        </Button>
        <Button size="icon" variant="ghost" className="size-7" title={t('browserDock.collapse')} aria-label={t('browserDock.collapse')} onClick={onClose}>
          <PanelRightClose className="size-3.5" />
        </Button>
      </header>
      <div ref={page} className="min-h-0 flex-1" />
    </aside>
  )
}
