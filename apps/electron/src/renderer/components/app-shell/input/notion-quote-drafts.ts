import { atom } from 'jotai'
import type { NotionBrowserQuote } from '../../../../shared/notion-browser-quote'

export interface NotionQuoteDraft extends NotionBrowserQuote {
  id: string
  note: string
}

export const notionQuoteDrafts = atom<Record<string, NotionQuoteDraft[]>>({})
export const emptyNotionQuotes: NotionQuoteDraft[] = []
