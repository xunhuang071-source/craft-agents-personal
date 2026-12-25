import * as React from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { THINKING_LEVELS } from '@craft-agent/shared/agent/thinking-levels'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  StyledDropdownMenuContent,
  StyledDropdownMenuItem,
} from './styled-dropdown'

// The composer is a listbox, not a Radix menu. Give its side panel an independent
// non-modal root so closing a choice never commits the underlying model row.
export function MentionEffort({
  levels,
  value,
  select,
  anchor,
  dismiss,
  restore,
}: {
  levels: string[]
  value?: string
  select: (level: string) => void
  anchor?: DOMRect
  dismiss?: () => void
  restore?: () => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = React.useState(!!anchor)
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stop = () => clearTimeout(timer.current)
  React.useEffect(() => () => clearTimeout(timer.current), [])
  const change = (next: boolean) => {
    stop()
    setOpen(next)
    if (!next && anchor) dismiss?.()
  }
  React.useEffect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      change(false)
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [open, dismiss])
  const leave = () => {
    stop()
    timer.current = setTimeout(() => change(false), 220)
  }
  const choices = THINKING_LEVELS.filter((l) => levels.includes(l.id))
  const current = choices.find((l) => l.id === value)
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={change}>
      <DropdownMenuTrigger asChild>
        {anchor ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label="思考强度"
            style={{
              position: 'fixed',
              pointerEvents: 'none',
              opacity: 0,
              left: anchor.left,
              top: anchor.top,
              width: anchor.width,
              height: anchor.height,
            }}
          />
        ) : (
          <button
            type="button"
            aria-label="思考强度"
            title="思考强度"
            className="flex shrink-0 items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground hover:bg-foreground/5 data-[state=open]:bg-foreground/5"
            onPointerEnter={(e) => {
              stop()
              if (e.pointerType === 'mouse' && !open) timer.current = setTimeout(() => change(true), 160)
            }}
            onPointerLeave={leave}
            onPointerDown={(e) => {
              stop()
              e.stopPropagation()
              if (open) e.preventDefault()
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {current ? t(current.nameKey) : value}
            <ChevronRight size={12} />
          </button>
        )}
      </DropdownMenuTrigger>
      <StyledDropdownMenuContent
        data-mention-effort="true"
        side={anchor ? 'bottom' : 'right'}
        align="start"
        sideOffset={anchor ? 5 : 14}
        collisionPadding={8}
        minWidth="min-w-[128px]"
        onPointerEnter={stop}
        onPointerLeave={anchor ? undefined : leave}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (!anchor) restore?.()
        }}
        onEscapeKeyDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          change(false)
        }}
      >
        {choices.map((l) => (
          <StyledDropdownMenuItem
            key={l.id}
            data-level={l.id}
            aria-label={t(l.nameKey)}
            className="cursor-pointer justify-between pr-2 text-[13px]"
            onSelect={() => {
              stop()
              select(l.id)
              setOpen(false)
            }}
          >
            {t(l.nameKey)}
            {l.id === value && <Check className="text-foreground" />}
          </StyledDropdownMenuItem>
        ))}
      </StyledDropdownMenuContent>
    </DropdownMenu>
  )
}
