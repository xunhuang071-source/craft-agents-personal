import type { FileAttachment } from '@craft-agent/shared/protocol'

export const NOTION_QUOTE_CHANNEL = 'browser-dock:notion-quote'

export const WEB_ANNOTATION_MODE_CHANNEL = 'browser-dock:web-annotation-mode'
export const WEB_ANNOTATION_CAPTURE_CHANNEL = 'browser-dock:web-annotation-capture'
export const VISUAL_REVIEW_IMPORT_CHANNEL = 'browser-dock:visual-review-import'

export interface NotionBrowserQuote {
  text: string
  url: string
  title: string
  kind?: 'web' | 'review'
  note?: string
  reference?: string
  screenshot?: FileAttachment
}

export interface VisualReviewDraftBatch {
  kind: 'review-batch'
  sessionId: string
  key: string
  items: NotionBrowserQuote[]
}

export type BrowserQuoteEvent = NotionBrowserQuote | VisualReviewDraftBatch

export function notionPageUrl(value: string): string | undefined {
  try {
    const url = new URL(value)
    const host = url.hostname
    if (url.protocol !== 'https:' || (host !== 'app.notion.com' && host !== 'www.notion.so'
      && host !== 'notion.so' && !host.endsWith('.notion.site'))) return
    url.hash = ''
    return url.href
  } catch {
    return
  }
}
