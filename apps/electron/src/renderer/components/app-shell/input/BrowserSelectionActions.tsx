import { ChevronDown, Eraser, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

export interface BrowserSelectionActionsProps {
  canClear: boolean
  canUndo: boolean
  onClear: () => void
  onUndo: () => void
}

export function BrowserSelectionActions({ canClear, canUndo, onClear, onUndo }: BrowserSelectionActionsProps) {
  const { t } = useTranslation()
  const clearLabel = t('browserDock.clearSelections')
  const actionsLabel = t('browserDock.selectionActions')

  return (
    <div className="flex h-[30px] shrink-0 items-stretch rounded-[8px] bg-[color-mix(in_srgb,var(--background)_97%,var(--foreground)_3%)] text-foreground/80 shadow-minimal">
      <button
        type="button"
        aria-label={clearLabel}
        aria-disabled={!canClear}
        title={clearLabel}
        className="flex items-center gap-1.5 whitespace-nowrap rounded-l-[8px] px-2.5 text-xs font-medium hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-disabled:opacity-50 aria-disabled:hover:bg-transparent"
        onClick={canClear ? onClear : undefined}
      >
        <Eraser className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden @xs/panel:inline">{clearLabel}</span>
      </button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={actionsLabel}
            title={actionsLabel}
            className="grid w-7 place-items-center rounded-r-[8px] border-l border-border hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end">
          <DropdownMenuItem disabled={!canUndo} onSelect={onUndo}>
            <Undo2 className="size-3.5" aria-hidden="true" />
            {t('browserDock.undoClearSelections')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
