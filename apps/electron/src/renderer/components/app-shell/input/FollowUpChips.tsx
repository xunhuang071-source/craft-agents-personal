import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import type { FollowUpInputItem } from './FreeFormInput'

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
          onCloseAutoFocus={(e) => e.preventDefault()}
          className="w-[min(460px,85vw)] p-1.5 overflow-y-auto overscroll-contain"
          style={{ maxHeight: 'min(46vh,var(--radix-popover-content-available-height))' }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {items.map((item, i) => (
            <div
              key={item.id}
              className="flex gap-1 items-start p-1 rounded-[6px] hover:bg-foreground/5"
              data-follow-up-item
            >
              <button
                type="button"
                className="min-w-5 mt-0.5 rounded-[4px] px-1 text-[11px] bg-background shadow-minimal"
                title="定位原文"
                onClick={() => {
                  setOpen(false)
                  locate?.(item)
                }}
              >
                {item.temporary ? t('browserDock.temporary') : (item.index ?? i + 1)}
              </button>
              <button
                type="button"
                className="min-w-0 flex-1 text-left text-[13px] px-1 text-foreground/85 break-words"
                onClick={() => {
                  const rect = trigger.current!.getBoundingClientRect()
                  setOpen(false)
                  edit?.(item, { x: rect.left + rect.width / 2, y: rect.top - 8 })
                }}
              >
                {item.source && (
                  <span className="block truncate text-xs text-muted-foreground">{item.source.title}</span>
                )}
                <span className="italic text-foreground/55">{item.selectedText}</span>
                <span className="mx-1 text-foreground/40">·</span>
                {item.noteLabel}
              </button>
            </div>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  )
}
