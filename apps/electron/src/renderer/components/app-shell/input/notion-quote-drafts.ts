import { atom } from 'jotai'
import type { NotionBrowserQuote } from '../../../../shared/notion-browser-quote'

export interface NotionQuoteDraft extends NotionBrowserQuote {
  id: string
  note: string
}

export const notionQuoteDrafts = atom<Record<string, NotionQuoteDraft[]>>({})
export const emptyNotionQuotes: NotionQuoteDraft[] = []

export function formatNotionQuotes(drafts: NotionQuoteDraft[]): string {
  if (!drafts.length) return ''
  const sections = drafts.map((draft, index) => {
    const excerpt = draft.text.split(/\r?\n/).map(line => `> ${line}`).join('\n')
    return [
      `**${index + 1}. ${draft.title}**`,
      draft.url,
      excerpt,
      draft.note.trim() ? `引用说明：${draft.note.trim()}` : '',
    ].filter(Boolean).join('\n\n')
  })
  return ['**Notion 引用**', sections.join('\n\n---\n\n')].join('\n\n')
}
