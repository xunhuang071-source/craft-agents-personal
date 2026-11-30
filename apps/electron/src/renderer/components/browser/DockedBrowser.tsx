// Main-window BrowserView positioning follows Craft Agents OSS PR #495.
import { useCallback, useEffect, useRef, useState } from 'react'
import { PanelRightClose, Plus, SquareArrowOutUpRight, X, Scan, ScanLine } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { BrowserDockAction, BrowserDockState } from '../../../shared/types'
import { RADIUS_EDGE, RADIUS_INNER } from '../app-shell/panel-constants'

const WIDTH_KEY = 'craft-browser-dock-width'
const DEFAULT_WIDTH = 520
const MIN_WIDTH = 240
const clampWidth = (width: number) => Math.max(MIN_WIDTH, Math.min(window.innerWidth * 0.52, width))

export function DockedBrowser({ state, maxWidth, onError }: { state: BrowserDockState; maxWidth?: number; onError: () => void }) {
  const { t } = useTranslation()
  const page = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; width: number } | null>(null)
  const draggedTab = useRef<string | null>(null)
  const [dropMarker, setDropMarker] = useState<{ id: string; after: boolean } | null>(null)
  const [annotationModes, setAnnotationModes] = useState<Record<string, 'element' | 'region'>>({})
  const toggleAnnotation = (mode: 'element' | 'region') => {
    const id = state.activeId
    if (!id) return
    const next = annotationModes[id] === mode ? 'off' : mode
    void window.electronAPI.browserDock?.setAnnotationMode(next).then(() => setAnnotationModes(modes => {
      const updated = { ...modes }
      if (next === 'off') delete updated[id]
      else updated[id] = next
      return updated
    })).catch(() => toast.error(t('toast.failedToCreateBrowser')))
  }
  const [width, setWidth] = useState(() => clampWidth(Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH))

  useEffect(() => {
    const api = window.electronAPI.browserDock
    const element = page.current
    if (!api || !element) return
    let lastBounds: { x: number; y: number; width: number; height: number } | undefined
    let frame: number | undefined
    const sync = () => {
      frame = undefined
      const rect = element.getBoundingClientRect()
      const bounds = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }
      if (!bounds.width || !bounds.height) return
      if (lastBounds && bounds.x === lastBounds.x && bounds.y === lastBounds.y
        && bounds.width === lastBounds.width && bounds.height === lastBounds.height) return
      const action = lastBounds ? 'resize' : 'open'
      lastBounds = bounds
      void api.update(action, bounds).catch(() => {
        toast.error(t('toast.failedToCreateBrowser'))
        onError()
      })
    }
    const schedule = () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(sync)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(element)
    window.addEventListener('resize', schedule)
    sync()
    return () => {
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
    }
  }, [onError, t])

  const resize = useCallback((value: number) => {
    const next = clampWidth(value)
    setWidth(next)
    localStorage.setItem(WIDTH_KEY, String(next))
  }, [])

  const act = (action: BrowserDockAction, id?: string, targetIndex?: number) => {
    void window.electronAPI.browserDock?.update(action, undefined, id, targetIndex).catch(() => toast.error(t('toast.failedToCreateBrowser')))
  }
  const activeUrl = state.tabs.find(tab => tab.id === state.activeId)?.url ?? ''
  const canAnnotate = /^https?:\/\//i.test(activeUrl) && !/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f-]{36}\//i.test(activeUrl)
  const controlClass = 'grid size-7 shrink-0 place-items-center rounded-lg bg-background text-foreground/65 shadow-minimal hover:bg-foreground/10 focus-visible:outline focus-visible:outline-2'

  return (
    <aside aria-label={t('browserDock.title')} className="relative z-panel flex min-h-0 shrink-0 flex-col" style={{ width: `min(${Math.min(width, maxWidth ?? Infinity)}px, 52vw)` }}>
      <div
        role="separator"
        aria-label={t('browserDock.resize')}
        aria-orientation="vertical"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={Math.max(MIN_WIDTH, Math.floor(window.innerWidth * 0.52))}
        aria-valuenow={Math.floor(width)}
        tabIndex={0}
        className="absolute -left-1 top-0 bottom-0 z-10 w-3 cursor-col-resize touch-none rounded-full hover:bg-border/70 focus-visible:bg-ring"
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
      <div className="ml-2 flex min-h-0 flex-1 flex-col overflow-hidden bg-background shadow-middle" style={{ borderRadius: `${RADIUS_INNER}px ${RADIUS_INNER}px ${RADIUS_EDGE}px ${RADIUS_INNER}px` }}>
        <header className="flex min-w-0 shrink-0 items-center gap-1 px-2 py-1.5">
          <div role="tablist" aria-label={t('browserDock.title')} className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]" onDragLeave={() => setDropMarker(null)}>
            {state.tabs.map((tab, index) => (
              <div key={tab.id}
                className={`relative flex min-w-20 max-w-44 shrink-0 items-center rounded-lg ${tab.id === state.activeId ? 'bg-foreground/10' : 'hover:bg-foreground/5'}`}
                onDragOver={event => {
                  if (!draggedTab.current || draggedTab.current === tab.id) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  const rect = event.currentTarget.getBoundingClientRect()
                  setDropMarker({ id: tab.id, after: event.clientX >= rect.left + rect.width / 2 })
                }}
                onDrop={event => {
                  if (!draggedTab.current) return
                  event.preventDefault()
                  const from = state.tabs.findIndex(item => item.id === draggedTab.current)
                  const rect = event.currentTarget.getBoundingClientRect()
                  const slot = index + (event.clientX >= rect.left + rect.width / 2 ? 1 : 0)
                  if (from >= 0) act('move-tab', draggedTab.current, slot > from ? slot - 1 : slot)
                  draggedTab.current = null
                  setDropMarker(null)
                }}>
                <button role="tab" aria-selected={tab.id === state.activeId} title={tab.url === 'about:blank' ? undefined : tab.url}
                  className="min-w-0 flex-1 cursor-grab truncate px-2 py-1.5 text-left text-xs active:cursor-grabbing"
                  draggable={state.tabs.length > 1}
                  onDragStart={event => {
                    draggedTab.current = tab.id
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', tab.id)
                  }}
                  onDragEnd={() => { draggedTab.current = null; setDropMarker(null) }}
                  onClick={() => act('select-tab', tab.id)}
                  onKeyDown={event => {
                    if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
                    event.preventDefault()
                    act('move-tab', tab.id, index + (event.key === 'ArrowLeft' ? -1 : 1))
                  }}>
                  {tab.url === 'about:blank' ? t('browserDock.newTab') : tab.title || tab.url}
                </button>
                <button aria-label={t('browserDock.closeTab')} className="mx-1 grid size-5 shrink-0 place-items-center rounded hover:bg-foreground/10" onClick={() => act('close-tab', tab.id)}><X className="size-3" /></button>
                {dropMarker?.id === tab.id && <span aria-hidden="true" className={`pointer-events-none absolute inset-y-1 w-0.5 rounded bg-accent ${dropMarker.after ? 'right-0' : 'left-0'}`} />}
              </div>
            ))}
          </div>
          {canAnnotate && (
            <>
              <button className={controlClass + ' aria-pressed:bg-accent/25'} title={t('browserDock.annotateElement')} aria-label={t('browserDock.annotateElement')} aria-pressed={!!state.activeId && annotationModes[state.activeId] === 'element'} onClick={() => toggleAnnotation('element')}><ScanLine className="size-3.5" /></button>
              <button className={controlClass + ' aria-pressed:bg-accent/25'} title={t('browserDock.annotateRegion')} aria-label={t('browserDock.annotateRegion')} aria-pressed={!!state.activeId && annotationModes[state.activeId] === 'region'} onClick={() => toggleAnnotation('region')}><Scan className="size-3.5" /></button>
            </>
          )}
          <button className={controlClass} title={t('browserDock.newTab')} aria-label={t('browserDock.newTab')} onClick={() => act('new-tab')}><Plus className="size-3.5" /></button>
          <button className={controlClass} title={t('browserDock.collapse')} aria-label={t('browserDock.collapse')} onClick={() => act('collapse')}>
            <PanelRightClose className="size-3.5" />
          </button>
          <button className={controlClass} title={t('browserDock.popOut')} aria-label={t('browserDock.popOut')} onClick={() => act('pop-out')}>
            <SquareArrowOutUpRight className="size-3.5" />
          </button>
          <button className={controlClass} title={t('browserDock.close')} aria-label={t('browserDock.close')} onClick={() => act('close')}>
            <X className="size-3.5" />
          </button>
        </header>
        {/* The native page sits inside the card, with a gutter clear of the full-height sash. */}
        <div ref={page} className="mx-1.5 mb-2 min-h-0 flex-1" />
      </div>
    </aside>
  )
}
