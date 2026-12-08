export interface ChatSpellRange {
  slot: number
  start: number
  end: number
}

export interface ChatSpellBlock extends ChatSpellRange {
  original: string
}

export interface ChatSpellDraft {
  text: string
  blocks: ChatSpellBlock[]
}

const paragraphBreak = '\n\n'

export function toggleChatSpell(draft: ChatSpellDraft, slot: number, prompt: string): ChatSpellDraft {
  const { text, blocks } = draft
  const block = blocks.find(item => item.slot === slot)
  if (block) {
    const remaining = blocks.filter(item => item.slot !== slot)
    if (text.slice(block.start, block.end) !== block.original) {
      return { text, blocks: remaining }
    }

    const before = text.slice(0, block.start)
    const after = text.slice(block.end)
    // Keep one paragraph break between surviving blocks or paragraphs.
    const start = before.endsWith(paragraphBreak) && (!after.trim() || !after.startsWith(paragraphBreak))
      ? block.start - paragraphBreak.length : block.start
    const end = after.startsWith(paragraphBreak) ? block.end + paragraphBreak.length : block.end
    const removed = end - start
    return {
      text: text.slice(0, start) + text.slice(end),
      blocks: remaining.map(item => item.start < block.start ? item : {
        ...item, start: item.start - removed, end: item.end - removed,
      }),
    }
  }

  const original = prompt.replace(/\r\n?/g, '\n')
  if (!original.trim()) return draft
  const prefix = !text.trim() && blocks.length === 0 ? '' : text
  const separator = !prefix || prefix.endsWith(paragraphBreak) ? '' : prefix.endsWith('\n') ? '\n' : paragraphBreak
  const start = prefix.length + separator.length
  return {
    text: `${prefix}${separator}${original}${paragraphBreak}`,
    blocks: [...blocks, { slot, start, end: start + original.length, original }],
  }
}

/** Remap blocks for programmatic text edits such as inserting an @mention. Native
 * typing reports exact block positions directly from the editor DOM. */
export function remapChatSpellBlocks(before: string, after: string, blocks: ChatSpellBlock[]): ChatSpellBlock[] {
  if (before === after || blocks.length === 0) return blocks
  if (!after) return []
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let oldEnd = before.length
  let newEnd = after.length
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  const shift = newEnd - oldEnd
  return blocks.flatMap(block => {
    if (block.end <= start) return [block]
    if (block.start >= oldEnd) return [{ ...block, start: block.start + shift, end: block.end + shift }]
    if (block.start >= start && block.end <= oldEnd) {
      return block.start === start && block.end === oldEnd
        ? [{ ...block, end: newEnd }] : []
    }
    return [{ ...block, start: Math.min(block.start, start), end: block.end >= oldEnd ? block.end + shift : newEnd }]
  })
}

export function restoreChatSpellBlocks(saved: ChatSpellDraft | null, text: string): ChatSpellBlock[] {
  if (!saved || saved.text !== text || !Array.isArray(saved.blocks)) return []
  let previousEnd = 0
  const slots = new Set<number>()
  return saved.blocks.filter(block => {
    if (!block || !Number.isInteger(block.slot) || block.slot < 0 || block.slot > 2 || slots.has(block.slot) ||
        !Number.isInteger(block.start) || !Number.isInteger(block.end) || block.start < previousEnd ||
        block.end < block.start || block.end > text.length || typeof block.original !== 'string') return false
    previousEnd = block.end
    slots.add(block.slot)
    return true
  })
}
