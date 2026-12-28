import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { THINKING_LEVELS } from '@craft-agent/shared/agent/thinking-levels'
import { chatLevels, nativeLevels, newChatOptions, preferredLevel, rememberLevel, restoreChatLevel, switchedChatLevel } from '../model-thinking'

const model = { id: 'codex/a', thinkingLevels: ['high', 'off', 'low', 'unknown', 'high'] }
const other = { id: 'codex/b', thinkingLevels: ['medium', 'max'] }
const magpie = { slug: 'magpie', defaultModel: model.id, models: [model, other] }
const key = JSON.stringify([magpie.slug, model.id])
const saved = new Map<string, string>()
const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
beforeEach(() => {
  saved.clear()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (id: string) => saved.get(id) ?? null,
    setItem: (id: string, value: string) => saved.set(id, value),
  } })
})
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

describe('Magpie model thinking choices', () => {
  it('uses the same supported IDs in both pickers, in UI order', () => {
    const levels = nativeLevels('magpie', model)
    expect(levels.map(l => l.id)).toEqual(['off', 'low', 'high'])
    expect(chatLevels(magpie, model.id)).toEqual(levels)
    expect(nativeLevels('magpie', { ...model, thinkingAlwaysOn: true }).map(l => l.id)).toEqual(['low', 'high'])
  })
  it('never invents choices for unsupported or incomplete catalog entries', () => {
    expect(nativeLevels('magpie', { ...model, supportsThinking: false })).toEqual([])
    expect(nativeLevels('magpie', { id: 'a', supportsThinking: true })).toEqual([])
    expect(nativeLevels('magpie', 'a')).toEqual([])
    expect(restoreChatLevel(magpie, 'missing')).toBeUndefined()
  })
  it('keeps the previous chat and mention behavior on other connections', () => {
    const connection = { ...magpie, slug: 'other' }
    expect(chatLevels(connection, model.id)).toEqual(THINKING_LEVELS)
    expect(nativeLevels('other', 'a')).toEqual([...THINKING_LEVELS])
    expect(nativeLevels('other', model)).toEqual(nativeLevels('magpie', model))
    expect(restoreChatLevel(connection, model.id)).toBeUndefined()
  })
  it('restores independently by model and by chat or mention, including old mention keys', () => {
    saved.set('craft.mention.level.' + key, 'low')
    rememberLevel('chat', key, 'high')
    rememberLevel('chat', JSON.stringify(['magpie', other.id]), 'max')
    expect(preferredLevel('mention', key, model.thinkingLevels)).toBe('low')
    rememberLevel('mention', key, 'off')
    expect(restoreChatLevel(magpie, other.id)).toBe('max')
    expect(restoreChatLevel(magpie, model.id)).toBe('high')
    expect(preferredLevel('mention', key, model.thinkingLevels)).toBe('off')
  })
  it('restores on model or connection changes but leaves a reselected session model alone', () => {
    rememberLevel('chat', key, 'high')
    expect(switchedChatLevel(magpie, model.id, 'magpie', model.id)).toBeUndefined()
    expect(switchedChatLevel(magpie, model.id, 'magpie', other.id)).toBe('high')
    expect(switchedChatLevel(magpie, model.id, 'another', model.id)).toBe('high')
    expect(switchedChatLevel({ ...magpie, slug: 'another' }, model.id, 'magpie', model.id)).toBeUndefined()
  })
  it('rejects stale choices and handles blocked storage', () => {
    rememberLevel('chat', key, 'max')
    expect(restoreChatLevel(magpie, model.id, 'low')).toBe('low')
    expect(restoreChatLevel(magpie, model.id)).toBe('off')
    expect(preferredLevel('mention', key, [])).toBeUndefined()
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('blocked') } })
    rememberLevel('chat', key, 'high')
    expect(restoreChatLevel(magpie, other.id)).toBe('medium')
  })
  it('uses an explicit model or the Magpie default, ignoring the workspace model without dropping fields', () => {
    rememberLevel('chat', key, 'high')
    const options = { projectId: 'p', model: model.id, labels: ['keep'] }
    expect(newChatOptions(options, magpie, { model: other.id })).toEqual({ ...options, thinkingLevel: 'high' })
    expect(newChatOptions(undefined, magpie, { model: other.id, thinkingLevel: 'max' })).toEqual({ thinkingLevel: 'high' })
    expect(newChatOptions({ model: other.id }, magpie, { model: model.id, thinkingLevel: 'max' }))
      .toEqual({ model: other.id, thinkingLevel: 'max' })
    expect(newChatOptions(undefined, { ...magpie, defaultModel: undefined }, { model: model.id })).toBeUndefined()
    expect(newChatOptions(undefined, magpie, null)).toEqual({ thinkingLevel: 'high' })
    expect(options).not.toHaveProperty('thinkingLevel')
  })
  it('preserves explicit levels and derived session options', () => {
    rememberLevel('chat', key, 'high')
    for (const options of [{ thinkingLevel: 'off' as const }, { branchFromSessionId: 'p' }, { parentSessionId: 'p' }, { hidden: true }, { taskSlug: 'a' }]) {
      expect(newChatOptions(options, magpie, null)).toBe(options)
    }
  })
})
