import { expect, test } from 'bun:test'
import { childTarget } from './child-target'
test('resolve a unique current child by name, model or stable ID', () => {
  const neon = { id: 'a', name: '设计', model: 'gemini-4-neon' }
  for (const key of ['Neon','gemini-4-neon','设计','a']) expect(childTarget([neon], key)).toBe(neon)
  expect(() => childTarget([], 'a')).toThrow()
  expect(() => childTarget([neon,{ ...neon, id: 'b' }], 'Neon')).toThrow()
})
