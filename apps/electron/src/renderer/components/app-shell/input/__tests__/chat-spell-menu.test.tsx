import { describe, expect, it } from 'bun:test'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { moveSpell, parseSpells, pinnedFirst } from '../../../../atoms/chat-spells'
import { findSpellIcon, matchSpellIcon } from '../../../../lib/chat-spell-icons'
import { ChatSpellActions } from '../ChatSpellActions'
import { toggleChatSpell } from '../chat-spell-draft'

describe('spell menu', () => {
  it('exposes only the wand for the three pinned defaults, including with a spell active', async () => {
    const i18n = createInstance()
    await i18n.init({ lng: 'en', resources: { en: { translation: { 'chatSpells.menu': 'Spells' } } } })
    const markup = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <ChatSpellActions activeSlots={[1]} onToggle={() => {}} />
      </I18nextProvider>,
    )
    expect(markup.match(/<button\b/g)).toHaveLength(1)
    expect(markup).toContain('data-chat-spell-wand')
    expect(markup).toContain('data-active="true"')
    expect(markup).toContain('aria-haspopup="menu"')
    expect(markup).toContain('aria-label="Spells"')
  })

  it('assigns legacy slots before grouping pins and preserves the original order within each group', () => {
    const legacy = ['A', 'B', 'C', 'D'].map(name => ({ name, prompt: name }))
    expect(parseSpells(legacy).map(s => s.pinned)).toEqual([true, true, true, false])
    const spells = parseSpells(legacy.map((s, index) => ({ ...s, pinned: index % 2 === 1 })))
    expect(spells.map(s => s.slot)).toEqual([1, 3, 0, 2])
    expect(pinnedFirst(spells.map(s => s.slot === 1 ? { ...s, pinned: false } : s)).map(s => s.slot)).toEqual([3, 1, 0, 2])
    expect(parseSpells([])).toEqual([])
  })

  it('reorders each group without crossing boundaries or changing draft identity after saving', () => {
    const slot = 1840000000000000
    const spells = parseSpells([
      { slot: 2, pinned: true, name: 'One', prompt: 'A' },
      { slot, pinned: false, name: 'Two', prompt: 'B', icon: 'slides' },
      { slot: 0, pinned: true, name: 'Three', prompt: 'C' },
      { slot: 7, pinned: false, name: 'Four', prompt: 'D' },
    ])
    const draft = toggleChatSpell({ text: 'body', blocks: [] }, slot, 'B')
    expect(moveSpell(spells, 0, -1)).toBe(spells)
    expect(moveSpell(spells, 1, 1)).toBe(spells)
    expect(moveSpell(spells, 2, -1)).toBe(spells)
    expect(moveSpell(spells, 3, 1)).toBe(spells)
    const moved = moveSpell(moveSpell(spells, 1, -1), 2, 1)
    const saved = parseSpells(JSON.parse(JSON.stringify(moved)))
    expect(spells.map(s => s.slot)).toEqual([2, 0, slot, 7])
    expect(saved.map(s => s.slot)).toEqual([0, 2, 7, slot])
    expect(saved[3].icon).toBe('slides')
    expect(toggleChatSpell(draft, saved[3].slot, '')).toEqual({ text: 'body', blocks: [] })
  })
})

describe('spell icons', () => {
  for (const [name, expected] of [
    ['Grill Me', 'question'], ['MECE', 'grid'], ['管理视角', 'briefcase'],
    ['视角对齐', 'focus'], ['通俗易懂', 'bulb'], ['转PPT', 'slides'], ['电梯时刻', 'mic'],
  ] as const) {
    it(`recognizes ${name} in names and prompts`, () => {
      expect(matchSpellIcon(name, '代码清单').id).toBe(expected)
      expect(matchSpellIcon('', `请使用${name}。`).id).toBe(expected)
    })
  }

  it('validates explicit choices, recovers automatic matching, and falls back for unknown text', () => {
    const spell = { name: 'MECE', prompt: 'grill me', icon: 'pen' }
    expect(findSpellIcon(parseSpells([spell])[0].icon)?.id).toBe('pen')
    for (const icon of [undefined, 'invalid', '__proto__', 1]) {
      const [restored] = parseSpells([{ ...spell, icon }])
      expect(restored.icon).toBeUndefined()
      expect(matchSpellIcon(restored.name, restored.prompt).id).toBe('grid')
    }
    expect(matchSpellIcon('我的咒语', '').id).toBe('sparkles')
  })
})
