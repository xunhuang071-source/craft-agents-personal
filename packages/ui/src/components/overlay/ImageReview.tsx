import * as React from 'react'
import { MessageSquarePlus } from 'lucide-react'
import { PreviewHeaderBadge } from '../ui/PreviewHeader'
import { AnnotationIslandMenu } from '../annotations/AnnotationIslandMenu'
import { buildAnnotationChipEntryTransition } from '../annotations/island-motion'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip'
export type Box = { x: number; y: number; width: number; height: number }
export type ImageNote = {
  id: string
  path: string
  revision: string
  note: string
  box: Box
  width: number
  height: number
}
export type ImageHost = {
  rows: ImageNote[]
  offset: number
  resolve: (s: string) => string
  save: (row: ImageNote) => void
  remove: (id: string) => void
  focus?: string
  edit?: boolean
  files?: (id: string) => string[]
}
export const ImageReviewContext = React.createContext<ImageHost | null>(null)
export const ImageBadge = React.createContext<React.ReactNode>(null)
export async function imageRevision(url: string) {
  const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max))
type Point = { x: number; y: number }
export function dragBox(start: Point, end: Point, w: number, h: number, base?: Box, edge = ''): Box {
  if (base && !edge)
    return {
      ...base,
      x: clamp(base.x + end.x - start.x, w - base.width),
      y: clamp(base.y + end.y - start.y, h - base.height),
    }
  const a = base
    ? {
        x: base.x + (edge.includes('w') ? base.width : 0),
        y: base.y + (edge.includes('n') ? base.height : 0),
      }
    : start
  const b = { x: clamp(end.x, w), y: clamp(end.y, h) }
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  }
}
export function useImageReview(path: string, url: string | undefined, open: boolean, scale: number) {
  const host = React.useContext(ImageReviewContext)
  const [mode, toggle] = React.useState(false),
    [revision, version] = React.useState(''),
    [selected, select] = React.useState(''),
    [hover, highlight] = React.useState('')
  const [editor, edit] = React.useState<ImageNote>(),
    [draft, type] = React.useState(''),
    [temp, draw] = React.useState<Box>()
  const layer = React.useRef<HTMLDivElement>(null),
    drag = React.useRef<{ start: Point; row?: ImageNote; edge: string; pointer: number } | undefined>(
      undefined,
    ),
    img = React.useRef<HTMLImageElement>(null)
  const [anchor, place] = React.useState<Point | null>(null)
  const supported =
    !!host &&
    open &&
    !!url &&
    /^data:image\/(png|jpeg|webp);base64,/i.test(url) &&
    /\.(png|jpe?g|webp)$/i.test(path)
  const rows = host?.rows.filter((n) => n.path === path) ?? []
  const stale = rows.some((n) => n.revision !== revision)
  const close = () => {
    highlight('')
    edit(undefined)
    place(null)
    draw(undefined)
    drag.current = undefined
  }
  const show = (n: ImageNote) => {
    const el = layer.current
    if (!el) return
    const r = el.getBoundingClientRect(),
      b = n.box,
      top = r.top + (b.y * r.height) / n.height
    place({
      x: r.left + ((b.x + b.width / 2) * r.width) / n.width,
      y: Math.max(
        160,
        Math.min(
          window.innerHeight - 20,
          top > 190 ? top - 6 : r.top + ((b.y + b.height) * r.height) / n.height + 150,
        ),
      ),
    })
    type(n.note)
    edit(n)
    select(n.id)
  }
  React.useEffect(() => {
    let live = true
    close()
    select('')
    toggle(false)
    version('')
    if (supported && url)
      imageRevision(url)
        .then((v) => {
          if (live) version(v)
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [path, supported, url])
  React.useEffect(() => {
    if (!revision || !host?.focus) return
    const n = rows.find((x) => x.id === host.focus)
    if (n && !stale) {
      select(n.id)
      if (host.edit) {
        toggle(true)
        show(n)
      }
    }
  }, [revision, host?.focus])
  React.useEffect(() => {
    if (!mode) return
    const key = (e: KeyboardEvent) => {
      if (e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (editor || drag.current) {
          close()
          select('')
        } else {
          toggle(false)
          select('')
        }
      }
      if (
        !editor &&
        selected &&
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !(e.target as HTMLElement)?.closest('input,textarea,[contenteditable=true]')
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        host?.remove(selected)
        select('')
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [mode, editor, selected, host])
  if (!supported || !host || !revision) return { img, mode: false }
  const badge = (
    <span data-image-review aria-pressed={mode} className="shrink-0">
      <PreviewHeaderBadge
        icon={MessageSquarePlus}
        label={rows.length ? `批注 ${rows.length}` : '批注'}
        onClick={() => {
          close()
          toggle(!mode)
          select('')
        }}
        className={mode ? 'bg-foreground/10 text-foreground' : 'hover:bg-foreground/5'}
      />
    </span>
  )
  const point = (e: React.PointerEvent) => {
    const r = layer.current!.getBoundingClientRect(),
      i = img.current!
    return {
      x: clamp(Math.round(((e.clientX - r.left) * i.naturalWidth) / r.width), i.naturalWidth),
      y: clamp(Math.round(((e.clientY - r.top) * i.naturalHeight) / r.height), i.naturalHeight),
    }
  }
  const start = (e: React.PointerEvent, row?: ImageNote, edge = '') => {
    if (e.altKey || e.button !== 0 || !mode || editor || stale || !img.current?.naturalWidth || drag.current)
      return
    e.stopPropagation()
    e.preventDefault()
    layer.current!.setPointerCapture(e.pointerId)
    drag.current = { start: point(e), row, edge, pointer: e.pointerId }
    select(row?.id ?? '')
    draw(row?.box)
  }
  const move = (e: React.PointerEvent, done = false) => {
    const d = drag.current,
      i = img.current
    if (!d || !i || e.pointerId !== d.pointer) return
    const b = dragBox(d.start, point(e), i.naturalWidth, i.naturalHeight, d.row?.box, d.edge)
    if (!done) {
      draw(b)
      return
    }
    drag.current = undefined
    draw(undefined)
    if (b.width < 1 || b.height < 1) return
    if (d.row) {
      if (JSON.stringify(d.row.box) !== JSON.stringify(b)) host.save({ ...d.row, box: b })
      return
    }
    if (
      (b.width * layer.current!.clientWidth * scale) / i.naturalWidth < 3 ||
      (b.height * layer.current!.clientHeight * scale) / i.naturalHeight < 3
    )
      return
    show({
      id: crypto.randomUUID(),
      box: b,
      path,
      revision,
      width: i.naturalWidth,
      height: i.naturalHeight,
      note: '',
    })
  }
  const style = (b: Box, w: number, h: number) => ({
    left: `${(b.x * 100) / w}%`,
    top: `${(b.y * 100) / h}%`,
    width: `${(b.width * 100) / w}%`,
    height: `${(b.height * 100) / h}%`,
  })
  const overlay = stale ? (
    <div className="absolute inset-x-0 top-0 text-center bg-background p-2 text-sm">
      原图已变化，旧批注已保留。
      {rows
        .filter((n) => n.revision !== revision)
        .map((n) => (
          <button key={n.id} className="mx-2 underline" onClick={() => host.remove(n.id)}>
            移除旧批注 {host.offset + host.rows.indexOf(n) + 1} · {n.note}
          </button>
        ))}
    </div>
  ) : (
    <div
      data-image-layer
      ref={layer}
      className="absolute inset-0"
      style={{
        pointerEvents: mode ? 'auto' : 'none',
        cursor: mode ? 'crosshair' : undefined,
        touchAction: mode ? 'none' : undefined,
      }}
      onPointerDown={(e) => start(e)}
      onPointerMove={(e) => move(e)}
      onPointerUp={(e) => move(e, true)}
      onPointerCancel={close}
    >
      {rows.map((n) => {
        const active = n.id === selected,
          num = host.offset + host.rows.indexOf(n) + 1
        return (
          <div
            data-image-region
            key={n.id}
            className="absolute rounded-[3px] motion-safe:transition-colors"
            style={{
              ...style(active && temp ? temp : n.box, n.width, n.height),
              background: `color-mix(in srgb,var(--info) ${active || hover === n.id ? 18 : 10}%,transparent)`,
              cursor: mode ? 'move' : undefined,
            }}
            onPointerDown={(e) => start(e, n)}
          >
            {mode &&
              active &&
              !editor &&
              ['nw', 'ne', 'sw', 'se'].map((edge) => (
                <span
                  data-handle={edge}
                  key={edge}
                  onPointerDown={(e) => start(e, n, edge)}
                  className="absolute size-2 rounded-full bg-background shadow-minimal"
                  style={{
                    left: edge.includes('w') ? 0 : '100%',
                    top: edge.includes('n') ? 0 : '100%',
                    transform: `translate(-50%,-50%) scale(${1 / scale})`,
                    cursor: edge + '-resize',
                  }}
                />
              ))}
            <Tooltip disableHoverableContent>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  data-image-number={num}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseEnter={() => highlight(n.id)}
                  onMouseLeave={() => highlight('')}
                  onClick={() => {
                    toggle(true)
                    show(n)
                  }}
                  className="absolute pointer-events-auto left-1 top-1 min-w-4 px-1 h-4 text-[10px] rounded-[4px] bg-background text-foreground font-medium shadow-minimal"
                  style={{ transform: `scale(${1 / scale})`, transformOrigin: 'top left' }}
                >
                  {num}
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs break-words">{n.note}</TooltipContent>
            </Tooltip>
          </div>
        )
      })}
      {((!selected && temp) || (editor && !editor.note)) && img.current && (
        <div
          className="absolute pointer-events-none rounded-[3px]"
          style={{
            ...style(temp ?? editor!.box, img.current.naturalWidth, img.current.naturalHeight),
            background: 'color-mix(in srgb,var(--info) 18%,transparent)',
          }}
        />
      )}
    </div>
  )
  const menu = editor && (
    <AnnotationIslandMenu
      anchor={anchor}
      sourceKey={editor.id}
      replayNonce={1}
      isVisible
      activeView="confirm-follow-up"
      mode="edit"
      draft={draft}
      onDraftChange={type}
      onOpenFollowUp={() => {}}
      onCancel={close}
      onRequestEdit={() => {}}
      onSubmit={(text) => {
        if (text.trim()) {
          host.save({ ...editor, note: text.trim() })
          close()
          select('')
        }
      }}
      onDelete={
        editor.note
          ? () => {
              host.remove(editor.id)
              close()
              select('')
            }
          : undefined
      }
      transitionConfig={buildAnnotationChipEntryTransition()}
    />
  )
  return { badge, overlay, menu, img, mode }
}
