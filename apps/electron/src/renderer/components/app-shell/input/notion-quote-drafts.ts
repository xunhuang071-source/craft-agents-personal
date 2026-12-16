import { atom } from 'jotai'
import type { NotionBrowserQuote } from '../../../../shared/notion-browser-quote'

export interface NotionQuoteDraft extends NotionBrowserQuote {
  id: string
  note: string
  cleared?: boolean
  reviewKey?: string
}

export const notionQuoteDrafts = atom<Record<string, readonly NotionQuoteDraft[]>>({})
export const emptyNotionQuotes: readonly NotionQuoteDraft[] = []

export function isAutomaticBrowserSelection(quote: NotionQuoteDraft): boolean {
  // The browser sends automatic Notion selections without a kind. Explicit
  // web annotations and visual review imports carry their own kind.
  return quote.kind === undefined
}

export function isTemporaryQuote(q: NotionQuoteDraft) {
  return isAutomaticBrowserSelection(q) && !q.note.trim()
}

export function selectQuotesForSend(quotes: readonly NotionQuoteDraft[], hasChatNotes: boolean) {
  const visible = quotes.filter(q => !q.cleared)
  const temporary = visible.filter(isTemporaryQuote)
  if (!hasChatNotes && temporary.length === 1 && !visible.some(q => q.note.trim())) return visible
  return visible.filter(q => !isTemporaryQuote(q))
}

export function numberQuotes(quotes: readonly NotionQuoteDraft[], offset: number) {
  return quotes.map(quote => isTemporaryQuote(quote)
    ? { quote, temporary: true, index: undefined }
    : { quote, temporary: false, index: ++offset })
}

type QuoteDraftAction =
  | { type: 'append'; quote: NotionQuoteDraft }
  | { type: 'replace-review'; key: string; quotes: NotionQuoteDraft[] }
  | { type: 'edit'; id: string; note: string }
  | { type: 'remove'; ids: ReadonlySet<string> }
  | { type: 'clear-selections' }
  | { type: 'undo-clear' }

export const updateNotionQuoteDrafts = atom(null, (get, set, sessionId: string, action: QuoteDraftAction) => {
  const drafts = get(notionQuoteDrafts)
  const quotes = drafts[sessionId] ?? emptyNotionQuotes
  let next: readonly NotionQuoteDraft[]
  switch (action.type) {
    case 'append':
      next = isAutomaticBrowserSelection(action.quote)
        ? [...quotes.filter(q => q.cleared || !isTemporaryQuote(q)), action.quote]
        : [...quotes, action.quote]
      break
    case 'replace-review': {
      const offset = quotes.findIndex(quote => quote.reviewKey === action.key)
      const kept = quotes.filter(quote => quote.reviewKey !== action.key)
      const at = offset === -1 ? kept.length : offset
      next = [...kept.slice(0, at), ...action.quotes, ...kept.slice(at)]
      break
    }
    case 'edit':
      next = quotes.map(quote => quote.id === action.id ? { ...quote, note: action.note } : quote)
      break
    case 'remove':
      next = quotes.filter(quote => !action.ids.has(quote.id))
      break
    case 'clear-selections':
      if (!quotes.some(quote => !quote.cleared && isAutomaticBrowserSelection(quote))) return
      next = quotes.filter(quote => !quote.cleared).map(quote =>
        isAutomaticBrowserSelection(quote) ? { ...quote, cleared: true } : quote,
      )
      break
    case 'undo-clear':
      next = quotes.map(quote => quote.cleared ? { ...quote, cleared: false } : quote)
      break
  }

  const updated = { ...drafts }
  if (next.length) updated[sessionId] = next
  else delete updated[sessionId]
  set(notionQuoteDrafts, updated)
})
