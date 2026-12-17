import { describe, expect, test } from 'bun:test'
import { remapChatSpellBlocks, restoreChatSpellBlocks, toggleChatSpell, type ChatSpellDraft } from '../chat-spell-draft'

const draft = (text = ''): ChatSpellDraft => ({ text, blocks: [] })

describe('chat spell drafts', () => {
  test('adds separate editable ranges in the order chosen and flattens to ordinary paragraphs', () => {
    const first = toggleChatSpell(draft('正文'), 2, 'first\nsecond')
    const next = toggleChatSpell(first, 0, '第三段')
    expect(next.text.trim()).toBe('正文\n\nfirst\nsecond\n\n第三段')
    expect(next.blocks.map(block => [block.slot, next.text.slice(block.start, block.end)])).toEqual([
      [2, 'first\nsecond'], [0, '第三段'],
    ])
  })

  test('removes only the selected block and a neighboring break', () => {
    const first = toggleChatSpell(draft('正文'), 2, 'first')
    const next = toggleChatSpell(first, 0, 'second')
    const beforeRemoval = { ...next, text: `${next.text}补充` }
    const removed = toggleChatSpell(beforeRemoval, 2, '')
    expect(removed.text).toBe('正文\n\nsecond\n\n补充')
    expect(removed.blocks).toEqual([{ slot: 0, start: 4, end: 10, original: 'second' }])
    expect(toggleChatSpell(removed, 0, '')).toEqual(draft('正文\n\n补充'))
  })

  test('removes an unedited spell at either edge without leaving a separator', () => {
    const only = toggleChatSpell(draft(), 2, 'first')
    expect(toggleChatSpell(only, 2, '')).toEqual(draft())
    expect(toggleChatSpell({ ...only, text: `${only.text}after` }, 2, '')).toEqual(draft('after'))
    const last = toggleChatSpell(draft('before'), 2, 'first')
    expect(toggleChatSpell(last, 2, '')).toEqual(draft('before'))
  })

  test('turns an edited block into ordinary draft text when toggled off', () => {
    const original = toggleChatSpell(draft(), 0, 'original')
    const text = 'original plus edits\n\n正文'
    const changed = { text, blocks: [{ ...original.blocks[0], end: 'original plus edits'.length }] }
    expect(toggleChatSpell(changed, 0, '')).toEqual(draft(text))
  })

  test('restores only valid ranges for the corresponding draft snapshot', () => {
    const saved = toggleChatSpell(draft('草稿'), 1, '原文')
    expect(restoreChatSpellBlocks(saved, saved.text)).toEqual(saved.blocks)
    expect(restoreChatSpellBlocks(saved, 'other text')).toEqual([])
    expect(restoreChatSpellBlocks(null, saved.text)).toEqual([])
    expect(restoreChatSpellBlocks({ ...saved, blocks: [{ ...saved.blocks[0], end: 100 }] }, saved.text)).toEqual([])
  })

  test('shifts block ranges after programmatic mention edits outside the block', () => {
    const saved = toggleChatSpell(draft('hello @fo'), 1, 'prompt')
    const after = 'hello @file\n\nprompt\n\n'
    const [range] = remapChatSpellBlocks(saved.text, after, saved.blocks)
    expect(after.slice(range.start, range.end)).toBe('prompt')
    expect(range.start).toBe(saved.blocks[0].start + 2)
  })

  test('preserves configured leading spacing and skips blank prompts', () => {
    const before = draft('before  \n')
    expect(toggleChatSpell(before, 0, '  first').text).toBe('before  \n\n  first\n\n')
    expect(toggleChatSpell(before, 0, ' \n ')).toBe(before)
  })
})

test('restores and toggles spells beyond the original three slots', () => {
  const slot = 1832000000000001
  const saved = toggleChatSpell(draft('body'), slot, 'fourth')
  const blocks = restoreChatSpellBlocks(saved, saved.text)
  expect(blocks).toEqual(saved.blocks)
  expect(toggleChatSpell({ ...saved, blocks }, slot, 'fourth')).toEqual(draft('body'))
  expect(restoreChatSpellBlocks({ ...saved, blocks: [{ ...blocks[0], slot: 2 ** 53 }] }, saved.text)).toEqual([])
})
