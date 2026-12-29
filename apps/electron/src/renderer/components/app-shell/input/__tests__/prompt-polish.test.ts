import { describe, expect, it } from 'bun:test'
import { preparePolish, noteKey, DEFAULT_POLISH } from '../prompt-polish'
import { toggleChatSpell } from '../chat-spell-draft'

describe('prompt polish', () => {
  const draft = { text: '改写 [file:/tmp/local.md] 和 [source:example]', blocks: [] }
  const note = { id: 'local-session-only', index: 3, noteLabel: '保留原话', selectedText: '文字'.repeat(600) }
  it('limits context to the draft and untruncated pending comments without source metadata', () => {
    const { input, system } = preparePolish({ text: '', blocks: [] }, [note], 'custom')
    expect(JSON.parse(input)).toEqual({ draft: '', annotations: [{ ref: '#3', quote: note.selectedText, comment: note.noteLabel }] })
    expect(system).toStartWith('custom')
    expect(noteKey([note])).not.toBe(noteKey([{ ...note, noteLabel: '换个方向' }]))
  })
  it('restores opaque mention and spell blocks, even after text grows', () => {
    const before = toggleChatSpell(draft, 2, '保持 [skill:a] 一致')
    const { input, restore } = preparePolish(before, [], DEFAULT_POLISH)
    expect(input).not.toContain('local.md')
    expect(input).not.toContain('[skill:')
    const result = restore('请' + JSON.parse(input).draft.trim())
    expect(result.text).toStartWith('请' + before.text.trim())
    const block = result.blocks[0]!
    expect(result.text.slice(block.start, block.end)).toBe(block.original)
    expect(block.start).toBe(before.blocks[0]!.start + 1)
    expect(result.text.match(/grill me/gi)).toHaveLength(1)
  })
  it('rejects dropped, repeated, reordered or invented routing references', () => {
    const { restore } = preparePolish(draft, [], DEFAULT_POLISH)
    for (const output of [' ', 'bad', '{{KEEP_1}}{{KEEP_1}}', '{{KEEP_2}}{{KEEP_1}}', '{{KEEP_1}}{{KEEP_2}}[skill:extra]']) {
      expect(() => restore(output)).toThrow()
    }
  })
  it('keeps a user-provided Grill Me instruction intact and avoids duplicate footers', () => {
    const { restore } = preparePolish({text: 'grill me', blocks: []}, [], DEFAULT_POLISH)
    expect(restore('Grill me one question at a time.').text).toBe('Grill me one question at a time.')
  })
})
