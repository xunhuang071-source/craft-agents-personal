import { expect, test } from 'bun:test'
import { NotionPages, notionRequested } from './notion-pages.ts'
import type { PoolClient } from './client.ts'
const content = Array.from(
  { length: 30 },
  (_, i) =>
    `## 第${i + 1}节\n` +
    Array.from(
      { length: 12 },
      (_, j) => `第${i + 1}节第${j + 1}段，工作任务包含客户访谈、资料核对和报告修订。`,
    ).join('\n'),
).join('\n')
const target = '第8节第5段'
function fixture() {
  const state = { body: content, denied: false, writes: 0, incomplete: false }
  const pages = new NotionPages()
  const client = {
    async callTool(name: string, a: Record<string, unknown>) {
      expect(Object.keys(a).some((k) => k.startsWith('craft_'))).toBe(false)
      if (state.denied) return { isError: true, content: [{ type: 'text', text: 'permission denied' }] }
      if (name === 'notion-fetch')
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                title: 'test',
                truncated: state.incomplete,
                text: `<page url="test">\n<content>\n${state.body}\n</content>\n</page>`,
              }),
            },
          ],
        }
      state.writes++
      return { content: [{ type: 'text', text: 'OK' }] }
    },
  } as unknown as PoolClient
  const read = async (extras = {}) =>
    ((await pages.run(client, 'notion-fetch', { id: 'a', ...extras })) as any).content[0].text
  const patch = async (old_str = target) =>
    (await pages.run(client, 'notion-update-page', {
      page_id: 'a',
      command: 'update_content',
      content_updates: [{ old_str, new_str: '新内容' }],
    })) as any
  return { read, patch, state, pages }
}
test('progressive reads: exact focus, neighborhood, chapter, page and revision', async () => {
  const { read, state } = fixture()
  const full = await read({ craft_full: true })
  const focus = await read({ craft_focus: target })
  const obj = JSON.parse(focus)
  expect(obj.body).toContain('第8节第4段')
  expect(obj.body).not.toContain('第8节第9段')
  expect(obj.body).toContain(target)
  expect(JSON.parse(await read({ craft_focus: target, craft_section: true })).body).toContain('第8节第12段')
  expect(JSON.parse(await read()).partial).toBe(true)
  const again = await read({ craft_focus: target, craft_revision: obj.craft_revision })
  expect(JSON.parse(again).unchanged).toBe(true)
  state.body = content.replace(target, '新内容')
  expect(JSON.parse(await read({ craft_focus: target })).error).toBeTruthy()
  expect(focus.length / full.length).toBeLessThan(0.2)
  if (process.env.CRAFT_BUDGET) console.log('PASSAGE_BUDGET', JSON.stringify([full, focus, again]))
})
test('accept unrelated change and invalidate snapshot after update', async () => {
  const { read, patch, state } = fixture()
  await read({ craft_focus: target })
  state.body = content.replace('第1节第1段', '人工改动')
  await patch()
  expect(state.writes).toBe(1)
  expect((await patch()).isError).toBe(true)
})
for (const change of ['target', 'neighbor', 'duplicate', 'denied', 'incomplete', 'reset'])
  test(`refuse stale write: ${change}`, async () => {
    const { read, patch, state, pages } = fixture()
    await read({ craft_focus: target })
    if (change === 'target') state.body = content.replace(target, '手动改稿')
    if (change === 'neighbor') state.body = content.replace('第8节第4段', '改了前文')
    if (change === 'duplicate') state.body += target
    if (change === 'denied') state.denied = true
    if (change === 'incomplete') state.incomplete = true
    if (change === 'reset') pages.clear()
    expect((await patch()).isError).toBe(true)
    expect(state.writes).toBe(0)
  })
test('no implicit context, memory, skill catalog or downloads', () => {
  const allow = (name: string, msg: string) => notionRequested('mcp__notion__notion-' + name, msg)
  for (const n of ['get-context', 'memory-search', 'get-enabled-skills', 'download-skill'])
    expect(allow(n, '读这篇报告')).toBe(false)
  expect(allow('download-skill', '请使用 MECE 技能')).toBe(true)
  expect(allow('fetch', '读取页面')).toBe(true)
})
test('a partial read does not authorize patching an unseen section', async () => {
  const { read, patch, state } = fixture()
  await read({ craft_focus: target })
  expect((await patch('第20节第3段')).isError).toBe(true)
  expect(state.writes).toBe(0)
  await read({ craft_focus: '第20节第3段' })
  await patch('第20节第3段')
  expect(state.writes).toBe(1)
})
