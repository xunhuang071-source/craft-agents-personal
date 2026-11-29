import { useState } from 'react'
import { ChevronDown, Quote, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { atom } from 'jotai'
import type { NotionBrowserQuote } from '../../../../shared/notion-browser-quote'

export interface NotionQuoteDraft extends NotionBrowserQuote {
  note: string
}

export const notionQuoteDrafts = atom<Record<string, NotionQuoteDraft>>({})

export function formatNotionQuote(draft: NotionQuoteDraft): string {
  const excerpt = draft.text.split(/\r?\n/).map(line => `> ${line}`).join('\n')
  return [
    '**Notion 引用**',
    draft.title,
    draft.url,
    excerpt,
    draft.note.trim() ? `引用说明：${draft.note.trim()}` : '',
  ].filter(Boolean).join('\n\n')
}

export function NotionQuoteCard({ draft, onNoteChange, onRemove }: {
  draft: NotionQuoteDraft
  onNoteChange: (note: string) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="px-3 pt-3.5">
      <div className="rounded-lg bg-foreground/5 text-foreground/80">
        <div className="flex min-w-0 items-center gap-1">
          <button type="button" aria-expanded={expanded} aria-label={t('browserDock.quote')}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-foreground/5"
            onClick={() => setExpanded(!expanded)}>
            <Quote className="size-3.5 shrink-0" />
            <span className="max-w-[40%] shrink-0 truncate font-medium" title={draft.title}>{draft.title}</span>
            <span className="min-w-0 flex-1 truncate italic text-muted-foreground">{draft.text}</span>
            <ChevronDown className={expanded ? 'size-3 shrink-0 rotate-180' : 'size-3 shrink-0'} />
          </button>
          <button type="button" title={t('browserDock.removeQuote')} aria-label={t('browserDock.removeQuote')}
            className="mr-1 grid size-6 shrink-0 place-items-center rounded-md hover:bg-foreground/10" onClick={onRemove}>
            <X className="size-3.5" />
          </button>
        </div>
        {expanded && (
          <div className="space-y-2 px-2 pb-2">
            <div className="truncate text-xs text-muted-foreground" title={draft.url}>{draft.url}</div>
            <blockquote className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-border pl-2 text-xs" data-notion-quote-text>{draft.text}</blockquote>
            <textarea aria-label={t('browserDock.quoteNote')} placeholder={t('browserDock.quoteNote')} value={draft.note}
              className="block max-h-28 w-full resize-y rounded-md border border-border bg-background p-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              onChange={event => onNoteChange(event.target.value)} onKeyDown={event => {
                if (event.key === 'Escape') setExpanded(false)
              }} />
          </div>
        )}
      </div>
    </div>
  )
}
