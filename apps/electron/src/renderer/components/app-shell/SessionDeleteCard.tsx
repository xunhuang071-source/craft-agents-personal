import { useTranslation } from 'react-i18next'
import { Archive, Trash2 } from 'lucide-react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'

export type SessionDeleteChoice = 'cancel' | 'archive' | 'delete'

export interface SessionDeleteRequest {
  name: string
  count: number
  singleGroup: boolean
  anchor: DOMRect | undefined
  canArchive: boolean
  resolve: (choice: SessionDeleteChoice) => void
}

export function SessionDeleteCard({ request }: { request: SessionDeleteRequest }) {
  const { t } = useTranslation()
  const anchor = request.anchor
  const description = request.count === 1
    ? t('session.deleteCardSingle', { name: request.name })
    : request.singleGroup
      ? t('session.deleteCardGroup', { count: request.count - 1 })
      : t('session.deleteCardBatch', { count: request.count })

  return (
    <Popover open modal onOpenChange={(open) => { if (!open) request.resolve('cancel') }}>
      <PopoverAnchor asChild>
        <div
          aria-hidden="true"
          className="pointer-events-none fixed"
          style={{
            left: anchor?.left ?? 16, top: anchor?.top ?? 56,
            width: anchor?.width ?? 1, height: anchor?.height ?? 28,
          }}
        />
      </PopoverAnchor>
      <PopoverContent
        side="right" align="start" sideOffset={8} collisionPadding={12}
        aria-label={t('session.deleteCardTitle')}
        className="z-[1000] w-[292px] max-w-[calc(100vw-24px)] rounded-[14px] border border-foreground/[0.07] bg-background p-3.5 text-foreground shadow-middle"
      >
        <div className="flex items-start gap-2.5">
          <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-muted-foreground">
            <Trash2 className="size-3.5" aria-hidden="true" />
          </div>
          <div className="min-w-0 pt-0.5">
            <h2 className="text-[13px] font-semibold leading-5">{t('session.deleteCardTitle')}</h2>
            <p className="mt-0.5 break-words text-xs leading-[1.45] text-muted-foreground">{description}</p>
          </div>
        </div>
        <div className="mt-3.5 flex justify-end gap-1.5 text-xs font-medium [&>button]:rounded-lg [&>button]:px-2.5 [&>button]:py-1.5 [&>button]:outline-none [&>button]:focus-visible:ring-1 [&>button]:focus-visible:ring-ring">
          <button type="button" className="text-muted-foreground hover:bg-foreground/[0.06]" onClick={() => request.resolve('cancel')}>
            {t('common.cancel')}
          </button>
          <button type="button" className="flex items-center gap-1.5 bg-foreground/[0.05] hover:bg-foreground/[0.09] disabled:opacity-40" disabled={!request.canArchive} onClick={() => request.resolve('archive')}>
            <Archive className="size-3" aria-hidden="true" /> {t('sessionMenu.archive')}
          </button>
          <button type="button" className="bg-destructive/10 text-destructive hover:bg-destructive/18" onClick={() => request.resolve('delete')}>
            {t('common.delete')}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
