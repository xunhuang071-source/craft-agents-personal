import { MentionEffort } from './mention-effort'
import type { Reference } from '@craft-agent/shared/mentions'
import { remember, type MentionItem } from './mention-menu'

export function ReferenceEditor({
  item,
  anchor,
  value,
  close,
  save,
}: {
  anchor?: DOMRect
  item: MentionItem
  value: Reference
  close: () => void
  save: (r: Reference) => void
}) {
  if (value.kind !== 'model' || !item.levels?.length || !anchor) return null
  return (
    <MentionEffort
      levels={item.levels}
      value={value.level}
      anchor={anchor}
      dismiss={close}
      select={(level) => {
        remember(item.id, level)
        save({ ...value, label: item.label, level })
      }}
    />
  )
}
