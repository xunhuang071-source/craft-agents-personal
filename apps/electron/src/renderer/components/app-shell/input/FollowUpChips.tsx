import { Tooltip, TooltipContent, TooltipTrigger } from '@craft-agent/ui'
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import type { FollowUpInputItem } from './FreeFormInput'

function formatFollowUpChipText(text: string, fallback: string, maxLength = 50): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (!normalized) return fallback

  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1).trimEnd()}…` : normalized
}

export function FollowUpChips({
  items,
  edit,
  locate,
}: {
  items: FollowUpInputItem[]
  edit?: (item: FollowUpInputItem, anchor: { x: number; y: number }) => void
  locate?: (item: FollowUpInputItem) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(false)
  const trigger = React.useRef<HTMLButtonElement>(null)
  if (!items.length) return null
  return (
    <div className="px-3 pt-3" data-follow-up-summary>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            ref={trigger}
            type="button"
            className="inline-flex rounded-[6px] px-2 py-1 text-[13px] text-foreground/75 bg-foreground/3 hover:bg-foreground/6 transition-colors"
          >
            {items.length} 条批注
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="w-[min(620px,85vw)] p-2 overflow-y-auto overscroll-contain"
          style={{ maxHeight: 'min(46vh,var(--radix-popover-content-available-height))' }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="flex flex-wrap gap-1">
            {items.map((item, idx) => {
              const chipIndex = item.temporary ? t('browserDock.temporary') : (item.index ?? idx + 1)
              const tooltipText = item.selectedText.trim() || t('chat.selectedText')
              const selectedExcerpt = formatFollowUpChipText(item.selectedText, t('chat.selectedText'), 50)
              const noteExcerpt = formatFollowUpChipText(item.noteLabel, t('chat.followUp'), 50)

              return (
                <button
                  key={item.id}
                  data-follow-up-item
                  type="button"
                  aria-label={
                    item.source
                      ? `${item.source.kind === 'review' ? t('browserDock.visualReviewQuote') : item.source.kind === 'web' ? t('browserDock.webQuote') : t('browserDock.quote')} ${chipIndex}`
                      : undefined
                  }
                  className="inline-flex max-w-full items-center gap-1.5 overflow-hidden rounded-[6px] bg-foreground/2 pl-1.5 pr-2 py-1 text-[13px] text-foreground/80 select-none transition-colors hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  onClick={() => {
                    const rect = trigger.current!.getBoundingClientRect()
                    setOpen(false)
                    edit?.(item, {
                      x: rect.left + rect.width / 2,
                      y: rect.top - 8,
                    })
                  }}
                >
                  <Tooltip delayDuration={250}>
                    <TooltipTrigger asChild>
                      <span
                        role="button"
                        tabIndex={0}
                        className="inline-flex h-4 min-w-4 w-max shrink-0 whitespace-nowrap cursor-pointer items-center justify-center rounded-[4px] bg-background px-0.5 text-[10px] font-medium text-foreground shadow-minimal focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        onMouseDown={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                        }}
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          setOpen(false)
                          locate?.(item)
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            event.stopPropagation()
                            setOpen(false)
                            locate?.(item)
                          }
                        }}
                      >
                        {chipIndex}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent
                      side="top"
                      className="max-w-[min(420px,80vw)] max-h-[50vh] overflow-y-auto break-words text-xs"
                    >
                      {item.documentPath && <div className="mb-1 font-medium">{item.documentPath}</div>}
                      {item.source && <div className="mb-1 font-medium">{item.source.title}</div>}
                      {tooltipText}
                    </TooltipContent>
                  </Tooltip>
                  <span className="min-w-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap pr-0.5 text-left">
                    <span className="italic text-foreground/60">{selectedExcerpt}</span>
                    <span className="mx-1 text-foreground/40">·</span>
                    <span>{noteExcerpt}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
