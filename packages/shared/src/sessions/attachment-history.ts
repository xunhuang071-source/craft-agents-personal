import type { StoredAttachment } from '@craft-agent/core/types'

// The model payload already carries the resized bytes. History uses the saved file.
export function historyAttachments(items?: StoredAttachment[]) {
  if (!items?.some(item => item?.resizedBase64 !== undefined && item.storedPath)) return items
  return items.map(item => {
    if (!item?.storedPath || item.resizedBase64 === undefined) return item
    const { resizedBase64, ...stored } = item
    return stored
  })
}
