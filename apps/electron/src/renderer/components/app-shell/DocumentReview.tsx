import * as React from 'react'
import { atom, useAtom, useAtomValue } from 'jotai'
import type { AnnotationV1 } from '@craft-agent/core'
import {
  AnnotationNumbers,
  AnnotatableMarkdownDocument,
  DocumentFormattedMarkdownOverlay,
  extractAnnotationSelectedText,
  getAnnotationNoteText,
  locateSource,
  type DocumentAnchor,
} from '@craft-agent/ui'

type Entry = { path: string; original: string; annotation: AnnotationV1; anchor?: DocumentAnchor }
export const documentDrafts = atom(new Map<string, Entry[]>())
const empty: Entry[] = []
export function useDocumentNotes(id: string) {
  return useAtomValue(documentDrafts).get(id) ?? empty
}
export function documentText(e: Entry) {
  return extractAnnotationSelectedText(e.annotation, e.original)
}
export function contextFor(a?: AnnotationV1, includeOffsets = true) {
  const q = a?.target.selectors.find((s) => s.type === 'text-quote')
  const pos = a?.target.selectors.find((s) => s.type === 'text-position')
  return q?.type === 'text-quote'
    ? {
        before: q.prefix,
        after: q.suffix,
        ...(includeOffsets && pos?.type === 'text-position'
          ? { renderedStart: pos.start, renderedEnd: pos.end }
          : {}),
      }
    : {}
}
export async function documentLocations(rows: Entry[]) {
  const paths = new Map<string, Promise<string | undefined>>()
  for (const { path } of rows)
    if (!paths.has(path))
      paths.set(
        path,
        window.electronAPI.readFile(path).catch(() => undefined),
      )
  return Promise.all(
    rows.map(async (row) => {
      const current = await paths.get(row.path)
      const where = current === undefined ? undefined : locateSource(row.anchor, row.original, current)
      return {
        path: row.path,
        range: where?.range,
        location: where ? '源文件行列，终点不含' : '位置待确认',
        ...contextFor(row.annotation, false),
      }
    }),
  )
}
export function ReviewBody({
  sessionId,
  path,
  text,
  focus,
  edit,
  onOpenFile,
  onOpenUrl,
}: {
  sessionId: string
  path: string
  text: string
  focus?: string
  edit?: boolean
  onOpenFile?: (p: string) => void
  onOpenUrl?: (p: string) => void
}) {
  const [all, update] = useAtom(documentDrafts)
  const rows = all.get(sessionId) ?? empty
  const own = React.useMemo(() => rows.filter((e) => e.path === path), [rows, path])
  const visible = React.useMemo(
    () =>
      own
        .filter((e) => e.original === text || locateSource(e.anchor, e.original, text))
        .map((e) => e.annotation),
    [own, text],
  )
  const messageId = 'document:' + path
  const modify = (fn: (entries: Entry[]) => Entry[]) =>
    update((prev) => {
      const next = new Map(prev)
      const list = fn(prev.get(sessionId) ?? empty)
      if (list.length) next.set(sessionId, list)
      else next.delete(sessionId)
      return next
    })
  const add = (annotation: AnnotationV1, anchor?: DocumentAnchor) =>
    modify((entries) => [...entries, { path, original: text, annotation, anchor }])
  const root = React.useRef<HTMLDivElement>(null)
  const [request, show] = React.useState<{
    messageId: string
    annotationId: string
    mode: 'view'
    nonce: number
    anchorX: number
    anchorY: number
  }>()
  React.useEffect(() => {
    if (!focus || !root.current) return
    const node = root.current
    const locate = () => {
      const chip = node.querySelector<HTMLElement>(`[data-ca-annotation-id="${CSS.escape(focus)}"]`)
      if (!chip) return false
      chip.scrollIntoView({ block: 'center', behavior: 'instant' })
      const box = chip.getBoundingClientRect()
      if (edit)
        show({
          messageId,
          annotationId: focus,
          mode: 'view',
          nonce: Date.now(),
          anchorX: box.left,
          anchorY: box.top - 5,
        })
      else if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        node.querySelectorAll<HTMLElement>(`[data-ca-highlight="${CSS.escape(focus)}"]`).forEach((mark) => {
          mark.animate([{ backgroundColor: mark.dataset.caEmphasis! }, { backgroundColor: mark.style.backgroundColor }], {
            duration: 650, easing: 'ease-out',
          })
        })
      return true
    }
    const obs = new MutationObserver(() => {
      if (locate()) obs.disconnect()
    })
    if (!locate()) obs.observe(node, { childList: true, subtree: true })
    return () => obs.disconnect()
  }, [focus, edit, messageId])
  return (
    <div data-file-review ref={root}>
      {own
        .filter((e) => !visible.includes(e.annotation))
        .map((e) => (
          <div key={e.annotation.id} className="text-xs p-2 text-muted-foreground">
            原文位置待确认 · {documentText(e)} · {getAnnotationNoteText(e.annotation)}{' '}
            <button onClick={() => modify((list) => list.filter((x) => x !== e))}>移除批注</button>
          </div>
        ))}
      <AnnotatableMarkdownDocument
        fileReview
        content={text}
        sessionId={sessionId}
        messageId={messageId}
        annotations={visible}
        openAnnotationRequest={request}
        onOpenFile={onOpenFile}
        onOpenUrl={onOpenUrl}
        onCapture={add}
        onAddAnnotation={(_, annotation) => add(annotation)}
        onUpdateAnnotation={(_, id, patch) =>
          modify((list) =>
            list.map((e) =>
              e.annotation.id === id ? { ...e, annotation: { ...e.annotation, ...patch } } : e,
            ),
          )
        }
        onRemoveAnnotation={(_, id) => modify((list) => list.filter((e) => e.annotation.id !== id))}
      />
    </div>
  )
}
export function ReviewWindow({
  sessionId,
  path,
  content,
  focus,
  edit,
  close,
  numbers,
  onOpenFile,
  onOpenUrl,
}: {
  sessionId: string
  path: string
  content?: string
  focus?: string
  edit?: boolean
  close: () => void
  numbers?: ReadonlyMap<string, number>
  onOpenFile?: (p: string) => void
  onOpenUrl?: (p: string) => void
}) {
  const [text, set] = React.useState(content)
  const [error, fail] = React.useState(false)
  React.useEffect(() => {
    if (content !== undefined) return
    let active = true
    window.electronAPI.readFile(path).then(
      (t) => {
        if (active) set(t)
      },
      () => {
        if (active) fail(true)
      },
    )
    return () => {
      active = false
    }
  }, [path, content])
  const rows = useDocumentNotes(sessionId)
  const local = new Map(
    rows.filter((e) => getAnnotationNoteText(e.annotation)).map((e, i) => [e.annotation.id, i + 1]),
  )
  return (
    <AnnotationNumbers.Provider value={numbers ?? local}>
      <DocumentFormattedMarkdownOverlay
        isOpen
        onClose={close}
        filePath={path}
        content={text ?? ''}
        variant={path.includes('/plans/') ? 'plan' : 'response'}
        reviewContent={
          text === undefined ? (
            <div>{error ? '文件无法读取，原批注已保留' : '正在读取…'}</div>
          ) : (
            <ReviewBody {...{ sessionId, path, text, focus, edit, onOpenFile, onOpenUrl }} />
          )
        }
      />
    </AnnotationNumbers.Provider>
  )
}
