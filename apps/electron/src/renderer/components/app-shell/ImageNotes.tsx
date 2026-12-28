import * as React from 'react'
import { atom, useAtom } from 'jotai'
import {
  ImagePreviewOverlay,
  ImageReviewContext,
  imageRevision,
  type ImageNote,
  type ReviewBox,
  type ImageHost,
} from '@craft-agent/ui'
import type { FileAttachment } from '../../../shared/types'
export const imageDrafts = atom(new Map<string, ImageNote[]>())
const offsets = atom(new Map<string, number>())
const empty: ImageNote[] = []
const identity = (s: string) => s
export function useImageNotes(
  id: string,
  offset?: number,
  resolve = identity,
  files?: ImageHost['files'],
): ImageHost {
  const [all, update] = useAtom(imageDrafts),
    [counts, count] = useAtom(offsets)
  React.useEffect(() => {
    if (id && offset != null && offset !== counts.get(id)) count((prev) => new Map(prev).set(id, offset))
  }, [id, offset])
  const change = (key: string, row?: ImageNote) =>
    update((prev) => {
      const next = new Map(prev),
        list = [...(prev.get(id) ?? empty)],
        i = list.findIndex((e) => e.id === key)
      if (row) list[i < 0 ? list.length : i] = row
      else if (i >= 0) list.splice(i, 1)
      if (list.length) next.set(id, list)
      else next.delete(id)
      return next
    })
  return {
    rows: all.get(id) ?? empty,
    offset: offset ?? counts.get(id) ?? 0,
    resolve,
    files,
    save: (n) => change(n.id, n),
    remove: (key) => change(key),
  }
}
// Messages are replaced on tool completion. Cache positive and negative parses by identity.
const cachedOutputs = new WeakMap<object, string | null>()
function outputPath(message: object, text: string) {
  if (cachedOutputs.has(message)) return cachedOutputs.get(message)
  let path: string | null = null
  if (text && text.length <= 64000 && /^\s*\{/.test(text)) {
    try {
      const data = JSON.parse(text)
      if (data?.type === 'file_download' && typeof data.path === 'string' && /\.(png|jpe?g|webp)$/i.test(data.path)) path = data.path
    } catch { /* Non-JSON tool output */ }
  }
  cachedOutputs.set(message, path)
  return path
}
// Only use image outputs described by the producing tool. Ignore reads, browser captures and command logs.
export function deliveredFiles(
  messages: {
    id: string
    role: string
    content: string
    toolName?: string
    toolResult?: string
    isIntermediate?: boolean
    attachments?: { type: string; storedPath: string }[]
  }[],
) {
  const byId = new Map<string, string[]>()
  let outputs: string[] = []
  for (const msg of messages) {
    if (msg.role === 'user') outputs = []
    if (msg.role === 'tool' && !/(browser|capture|screenshot|read|bash)/i.test(msg.toolName ?? '')) {
      const path = outputPath(msg, msg.toolResult || msg.content)
      if (path) outputs.push(path)
    }
    if (msg.role === 'assistant' && !msg.isIntermediate) {
      const paths = [
        ...outputs,
        ...(msg.attachments ?? []).filter((a) => a.type === 'image').map((a) => a.storedPath),
      ]
      if (paths.length) byId.set(msg.id, paths)
      outputs = []
    }
  }
  return (id: string) => byId.get(id) ?? []
}
const loadImage = (path: string) => window.electronAPI.readFileDataUrl(path)
export function SessionImageWindow({
  id,
  path,
  load = loadImage,
  close,
  focus,
  edit,
}: {
  id: string
  path: string
  load?: (s: string) => Promise<string>
  close: () => void
  focus?: string
  edit?: boolean
}) {
  const host = useImageNotes(id)
  return (
    <ImageReviewContext.Provider value={{ ...host, focus, edit }}>
      <ImagePreviewOverlay isOpen filePath={path} loadDataUrl={load} onClose={close} />
    </ImageReviewContext.Provider>
  )
}
export function imageLabel(n: ImageNote) {
  return n.path.split('/').pop() || '图片'
}
export function cropArea(b: ReviewBox, w: number, h: number) {
  const margin = Math.max(48, Math.ceil(Math.max(b.width, b.height) * 0.35)),
    x = Math.max(0, b.x - margin),
    y = Math.max(0, b.y - margin)
  return {
    x,
    y,
    width: Math.min(w, b.x + b.width + margin) - x,
    height: Math.min(h, b.y + b.height + margin) - y,
  }
}
async function png(canvas: HTMLCanvasElement, name: string, local = false): Promise<FileAttachment> {
  const blob = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error('无法生成图片，请缩小选区'))), 'image/png'),
  )
  const url = await new Promise<string>((ok, fail) => {
    const reader = new FileReader()
    reader.onload = () => ok(String(reader.result))
    reader.onerror = fail
    reader.readAsDataURL(blob)
  })
  // Store local crops as binary files to avoid the outgoing image attachment resize pipeline.
  return {
    type: local ? 'unknown' : 'image',
    path: name,
    name,
    mimeType: 'image/png',
    base64: url.split(',')[1],
    size: blob.size,
  }
}
export async function imagePayload(id: string, rows: ImageNote[], offset: number) {
  const attachments: FileAttachment[] = [],
    locations: object[] = new Array(rows.length)
  for (const path of new Set(rows.map((n) => n.path))) {
    const group = rows.filter((n) => n.path === path),
      url = await loadImage(path),
      revision = await imageRevision(url)
    const img = new Image()
    img.src = url
    await img.decode()
    const w = img.naturalWidth,
      h = img.naturalHeight
    if (group.some((n) => n.revision !== revision || n.width !== w || n.height !== h))
      throw new Error(`${imageLabel(group[0]!)} 已变化，请重新确认框选位置`)
    const overview = document.createElement('canvas'),
      scale = Math.min(1, 1920 / Math.max(w, h))
    overview.width = Math.round(w * scale)
    overview.height = Math.round(h * scale)
    const ctx = overview.getContext('2d')!
    ctx.drawImage(img, 0, 0, overview.width, overview.height)
    const name = `review-${attachments.length + 1}.png`,
      occupied: ReviewBox[] = []
    for (const n of group) {
      const i = rows.indexOf(n),
        index = i + offset + 1,
        b = n.box,
        c = cropArea(b, w, h),
        canvas = document.createElement('canvas')
      canvas.width = c.width
      canvas.height = c.height
      canvas.getContext('2d')!.drawImage(img, c.x, c.y, c.width, c.height, 0, 0, c.width, c.height)
      const stored = await window.electronAPI.storeAttachment(
        id,
        await png(canvas, `region-${index}.png`, true),
      )
      canvas.width = 0
      if (!stored.storedPath || stored.wasResized) throw new Error('原尺寸局部图保存失败')
      locations[i] = {
        path,
        revision,
        width: w,
        height: h,
        units: 'original pixels from top left, oriented',
        box: b,
        overview: name,
        cropPath: stored.storedPath,
        cropBox: c,
      }
      const x = b.x * scale,
        y = b.y * scale
      ctx.fillStyle = 'rgba(255,179,0,.25)'
      ctx.fillRect(x, y, b.width * scale, b.height * scale)
      const width = String(index).length * 10 + 14,
        left = Math.max(0, Math.min(overview.width - width, x)),
        top = Math.max(0, Math.min(overview.height - 24, y - 24))
      let ty = top
      for (
        let k = 0;
        k < occupied.length &&
        occupied.some((o) => Math.abs(o.y - ty) < 24 && left < o.x + o.width && left + width > o.x);
        k++
      )
        ty = (ty + 25) % Math.max(1, overview.height - 23)
      occupied.push({ x: left, y: ty, width, height: 24 })
      ctx.fillStyle = '#202428'
      ctx.fillRect(left, ty, width, 23)
      ctx.fillStyle = 'white'
      ctx.font = 'bold 16px sans-serif'
      ctx.fillText(String(index), left + 7, ty + 17)
    }
    if ((await imageRevision(await loadImage(path))) !== revision)
      throw new Error(`${imageLabel(group[0]!)} 在生成预览时发生变化，请重新确认`)
    attachments.push(await png(overview, name))
    overview.width = 0
  }
  return { attachments, locations }
}
