import { describe, expect, test } from 'bun:test'
import { appendChatSpell } from '../chat-spell-draft'

describe('appendChatSpell', () => {
  test('fills an empty or whitespace-only draft directly', () => {
    expect(appendChatSpell('', 'first\nsecond')).toBe('first\nsecond')
    expect(appendChatSpell(' \n', 'first')).toBe('first')
  })

  test('separates a draft and prompt with a Markdown thematic break', () => {
    expect(appendChatSpell('body', 'first\nsecond')).toBe('body\n\n---\n\nfirst\nsecond')
  })

  test('keeps existing line breaks and whitespace', () => {
    expect(appendChatSpell('body  \n', '  first')).toBe('body  \n\n---\n\n  first')
    expect(appendChatSpell('body\n\n\n', 'first')).toBe('body\n\n\n---\n\nfirst')
  })

  test('appends multiple spells in the order chosen', () => {
    expect(appendChatSpell(appendChatSpell('body', 'first'), 'second')).toBe('body\n\n---\n\nfirst\n\n---\n\nsecond')
  })

  test('leaves a draft unchanged when the prompt is blank', () => {
    expect(appendChatSpell('body', ' \n ')).toBe('body')
  })
})
