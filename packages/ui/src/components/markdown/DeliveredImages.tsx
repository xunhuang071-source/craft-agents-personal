import * as React from 'react'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { ImageReviewContext } from '../overlay/ImageReview'
import { MarkdownImageBlock } from './MarkdownImageBlock'
export function deliveredImages(text: string, files: string[], resolve: (path: string) => string) {
  const found = new Set<string>(),
    shown = new Set<string>()
  const add = (s: string, target = found) => {
    if (typeof s !== 'string' || /^(?:[a-z]+:|\/\/)/i.test(s) || !/\.(?:png|jpe?g|webp)$/i.test(s)) return
    if (target === found && !files.includes(s)) {
      try {
        s = decodeURIComponent(s)
      } catch {}
    }
    if (!s.includes('\0')) target.add(resolve(s))
  }
  files.forEach((f) => add(f))
  if (/\.(png|jpe?g|webp)/i.test(text)) {
    const walk = (node: import('mdast').Nodes) => {
      if (node.type === 'code' && node.lang === 'image-preview') {
        try {
          const spec = JSON.parse(node.value)
          for (const i of spec.items ?? [spec]) add(i.src, shown)
        } catch {}
      }
      if (node.type === 'link' || node.type === 'image') add(node.url)
      if (node.type === 'paragraph' && node.children.length === 1 && node.children[0]?.type === 'text') {
        const line = node.children[0].value.trim()
        if (/^(?:\/|~\/|(?:data|downloads|attachments)\/)[^\n]+$/.test(line)) add(line)
      }
      if ('children' in node) for (const child of node.children) walk(child)
    }
    walk(fromMarkdown(text))
  }
  return [...found].filter((p) => !shown.has(p)).map((src) => ({ src }))
}
export function DeliveredImages({ text, id }: { text: string; id?: string }) {
  const host = React.useContext(ImageReviewContext)
  const items = React.useMemo(
    () => (host ? deliveredImages(text, id ? (host.files?.(id) ?? []) : [], host.resolve) : []),
    [host?.resolve, host?.files, id, text],
  )
  if (!items.length) return null
  return (
    <div data-ca-canonical-ignore="true" data-delivered-images>
      <MarkdownImageBlock code={JSON.stringify({ items })} className="my-2" />
    </div>
  )
}
