/**
 * Pure helpers for follow-up annotations.
 *
 * Kept separate from `ChatDisplay.tsx` so they can be unit-tested without
 * pulling in React or the rest of the renderer. `ChatDisplay.tsx`
 * re-imports these — do not duplicate the logic there.
 *
 * Two distinct transforms live here:
 *   - `normalizeFollowUpText` (re-exported from `@craft-agent/ui`) — the
 *     content-preserving whitespace collapse used for the agent-facing
 *     message. NO length cap.
 *   - `truncateForChipTooltip` — UI helper that shortens + ellipsizes for
 *     the hover tooltip on the chip's index badge. Caller MUST supply the
 *     cap — there is no sensible default, and a default was the root
 *     cause of a past bug (OSS #580) where the agent-facing path
 *     accidentally reused it.
 */

import { normalizeFollowUpText } from '@craft-agent/ui/annotations/follow-up-state'

export type PendingFollowUpAnnotation = {
  messageId: string
  annotationId: string
  note: string
  selectedText: string
  createdAt: number
  color?: string
  meta?: Record<string, unknown>
}

/**
 * Whitespace-normalize + truncate for the hover tooltip shown on the
 * chip's index badge. Do NOT use for agent-facing messages — use
 * `normalizeFollowUpText` directly so the agent sees the full quote.
 */
export function truncateForChipTooltip(text: string, maxLength: number): string {
  const normalized = normalizeFollowUpText(text)
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`
}

type FollowUpEntry = Pick<PendingFollowUpAnnotation, 'selectedText' | 'note'> & {
  source?: { title: string; url: string; kind?: 'web' | 'review'; reference?: string }
}

export function formatFollowUpSection(
  followUps: FollowUpEntry[],
  options?: { includeTopSeparator?: boolean },
): string {
  if (!followUps.length) return ''
  const items = followUps.map(({ selectedText, note, source }, index) => {
    const [first, ...rest] = source
      ? selectedText.split(/\r?\n/)
      : [normalizeFollowUpText(selectedText)]
    const lines = [`> [#${index + 1}] ${first}`, ...rest.map(line => `> ${line}`)]
    if (note.trim()) lines.push(`→ ${normalizeFollowUpText(note)}`)
    if (source) {
      const title = normalizeFollowUpText(source.title).replace(/[\\[\]]/g, '\\$&')
      const url = source.url.replace(/[()]/g, char => char === '(' ? '%28' : '%29')
      const label = source.kind === 'review' ? '视觉批注' : source.kind === 'web' ? '网页批注' : 'Notion 引用'
      lines.push('', `${label} · [${title}](${url})`)
      if (source.reference) lines.push(`批注文件：${source.reference}`)
    }
    return lines.join('\n')
  })
  return formatSection(items, options?.includeTopSeparator ?? true)
}

function formatSection(items: string[], includeTopSeparator: boolean): string {
  const body = ['**Follow-ups**', items.join('\n\n---\n\n')].join('\n\n')
  return includeTopSeparator ? `---\n\n${body}` : body
}

/**
 * Re-parse a message that already contains a `**Follow-ups**` section and
 * rebuild it in canonical form. Used when the user edits a sent message —
 * we want to normalize whitespace / re-number / repair spacing without
 * losing the quote/note pairs.
 *
 * The regex uses lazy `[\s\S]*?` for quotes, so arbitrarily long quotes
 * are handled correctly. Whitespace in quotes/notes is collapsed, matching
 * what `normalizeFollowUpText` produces — so a round-trip is a no-op for
 * quotes that passed through `formatFollowUpSection`.
 */
export function normalizeFollowUpsMarkdown(message: string): string {
  const normalizedInput = message.replace(/\r\n/g, '\n')
  const headingMatch = /(?:\*\*Follow-ups\*\*|Follow-up annotations:)/i.exec(normalizedInput)
  if (!headingMatch || headingMatch.index == null) return message

  const headingIndex = headingMatch.index
  const beforeHeading = normalizedInput.slice(0, headingIndex).trimEnd()
  const hasTrailingSeparator = /(?:^|\n)\s*---\s*$/.test(beforeHeading)
  const sectionText = normalizedInput.slice(headingIndex)

  // Remove heading and optional leading separator so we can parse items robustly.
  const body = sectionText
    .replace(/^\s*(?:---\s*)?(?:\*\*Follow-ups\*\*|Follow-up annotations:)\s*/i, '')

  // Preserve the earlier candidate's separate Notion section when editing an old message.
  if (/^\*\*Notion 引用\*\*$/m.test(body)) return message

  // The unified format uses quoted continuation lines and a separate source line.
  // Advance only at unquoted separators so quoted text cannot create a new item.
  if (/^(?:Notion 引用|网页批注|视觉批注) · \[/m.test(body)) {
    const items = body.trimEnd().split(/\n\n---\n\n(?=> \[#\d+\])/)
    if (!items.every(item => /^> \[#\d+\]/.test(item))) return message
    const renumbered = items.map((item, index) => item.replace(/^> \[#\d+\]/, `> [#${index + 1}]`))
    const section = formatSection(renumbered, beforeHeading.length > 0 && !hasTrailingSeparator)
    return beforeHeading ? `${beforeHeading}\n\n${section}` : section
  }


  const itemRegex = />?\s*\[#(\d+)\]\s*([\s\S]*?)\s*→\s*([\s\S]*?)(?=(?:\s*---\s*>?\s*\[#\d+\])|$)/g
  const parsedItems: Array<{ quote: string; note: string }> = []

  for (const match of body.matchAll(itemRegex)) {
    const quote = match[2]?.replace(/\s+/g, ' ').trim()
    const note = match[3]?.replace(/\s+/g, ' ').trim()
    if (!quote || !note) continue
    parsedItems.push({ quote, note })
  }

  if (parsedItems.length === 0) {
    return message
  }

  const rebuiltItems = parsedItems.map((item, idx) => [
    `> [#${idx + 1}] ${item.quote}`,
    `→ ${item.note}`,
  ].join('\n'))

  const includeTopSeparator = beforeHeading.length > 0 && !hasTrailingSeparator
  const rebuiltBody = ['**Follow-ups**', rebuiltItems.join('\n\n---\n\n')].join('\n\n')
  const rebuiltSection = includeTopSeparator
    ? `---\n\n${rebuiltBody}`
    : rebuiltBody

  return beforeHeading.length > 0 ? `${beforeHeading}\n\n${rebuiltSection}` : rebuiltSection
}
