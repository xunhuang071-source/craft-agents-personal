import { test, expect } from 'bun:test'
import { rank, tabs } from '../mention-ranking'
const items = ['skill', 'skill', 'skill', 'model', 'conversation', 'source'].map((type, i) => ({
  type,
  id: String(i),
  label: i === 4 ? '中文方案' : '项目' + i,
}))
test('category order and mixed first page', () => {
  expect(tabs).toEqual(['all', 'model', 'skill', 'source', 'conversation'])
  expect(
    rank(items, 'all', '', {})
      .slice(0, 3)
      .map((x) => x.type),
  ).toEqual(['skill', 'skill', 'model'])
  expect(rank(items, 'model', '中文', {})).toHaveLength(0)
  expect(rank(items, 'all', '中文', {})[0]?.id).toBe('4')
  expect(rank(items, 'all', '', { 'source:5': { n: 20, at: Date.now() } })[0]?.id).toBe('5')
})
