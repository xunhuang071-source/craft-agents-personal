import { describe, expect, test } from 'bun:test'
import { createStore } from 'jotai'
import { numberQuotes, selectQuotesForSend, notionQuoteDrafts, updateNotionQuoteDrafts, type NotionQuoteDraft } from '../input/notion-quote-drafts'

function quote(id: string, kind?: NotionQuoteDraft['kind']): NotionQuoteDraft {
  return { id, kind, text: `Selection ${id}`, note: `Note ${id}`, title: 'Example', url: 'https://app.notion.com/example' }
}

function setup() {
  const store = createStore()
  const sessionId = 'current-chat'
  const otherSessionId = 'another-chat'
  const append = (draft: NotionQuoteDraft, id = sessionId) =>
    store.set(updateNotionQuoteDrafts, id, { type: 'append', quote: draft })
  const clear = () => store.set(updateNotionQuoteDrafts, sessionId, { type: 'clear-selections' })
  const undo = () => store.set(updateNotionQuoteDrafts, sessionId, { type: 'undo-clear' })
  const visible = (id = sessionId) => store.get(notionQuoteDrafts)[id]?.filter(draft => !draft.cleared) ?? []
  return { store, sessionId, otherSessionId, append, clear, undo, visible }
}

describe('Clearing automatic browser selections', () => {
  test('keeps manual webpage and visual review annotations and other chats', () => {
    const { append, clear, visible, otherSessionId } = setup()
    append(quote('first'))
    append(quote('manual-web', 'web'))
    append(quote('second'))
    append(quote('visual-review', 'review'))
    append(quote('other-chat'), otherSessionId)

    clear()
    expect(visible().map(draft => draft.id)).toEqual(['manual-web', 'visual-review'])
    expect(visible(otherSessionId).map(draft => draft.id)).toEqual(['other-chat'])
  })

  test('undo keeps the original order and retains newly collected selections', () => {
    const { append, clear, undo, visible } = setup()
    const first = quote('first')
    append(first)
    append(quote('manual-web', 'web'))
    append(quote('second'))
    clear()
    clear() // An inactive clear action preserves the undo batch.
    append(quote('new'))
    undo()

    expect(visible().map(draft => draft.id)).toEqual(['first', 'manual-web', 'second', 'new'])
    expect(visible()[0]?.note).toBe(first.note)
  })

  test('only the most recent clear can be undone', () => {
    const { store, sessionId, append, clear, undo, visible } = setup()
    append(quote('deleted-one-at-a-time'))
    store.set(updateNotionQuoteDrafts, sessionId, { type: 'remove', ids: new Set(['deleted-one-at-a-time']) })
    append(quote('first-clear'))
    clear()
    append(quote('second-clear'))
    clear()
    undo()

    expect(visible().map(draft => draft.id)).toEqual(['second-clear'])
  })

  test('consuming the submitted draft also expires its undo batch', () => {
    const { store, sessionId, append, clear, undo, visible } = setup()
    append(quote('cleared'))
    append(quote('manual-web', 'web'))
    clear()
    const submittedIds = new Set(store.get(notionQuoteDrafts)[sessionId]?.map(draft => draft.id))
    append(quote('arrived-after-submit'))
    store.set(updateNotionQuoteDrafts, sessionId, { type: 'remove', ids: submittedIds })
    undo()

    expect(visible().map(draft => draft.id)).toEqual(['arrived-after-submit'])
  })
})

test('reimport updates only its visual review batch and keeps screenshot attachments', () => {
  const { store, sessionId, otherSessionId, append, visible } = setup()
  const importReview = (id: string) => store.set(updateNotionQuoteDrafts, sessionId, {
    type: 'replace-review', key: 'artwork-version', quotes: [{ ...quote(id, 'review'), reviewKey: 'artwork-version',
      screenshot: { type: 'image', path: 'mark.png', name: 'mark.png', mimeType: 'image/png', size: 3, base64: 'AAAA' } }],
  })
  append(quote('automatic'))
  importReview('first')
  append(quote('other-asset','review'))
  append(quote('other-session'), otherSessionId)
  importReview('updated')
  expect(visible().map(draft => draft.id)).toEqual(['automatic', 'updated', 'other-asset'])
  expect(visible()[1]?.screenshot?.name).toBe('mark.png')
  expect(visible(otherSessionId).map(draft => draft.id)).toEqual(['other-session'])
})

const temp = (id: string) => ({ ...quote(id), note: '  ' })

test('a new Notion selection replaces only unsaved selections in this session', () => {
  const { append, visible, otherSessionId } = setup()
  append(temp('other'), otherSessionId)
  append(temp('a'))
  append({ ...temp('web'), kind: 'web' })
  append(quote('review', 'review'))
  append({ ...temp('b'), url: 'https://notion.so/b' })
  expect(visible().map(q => q.id)).toEqual(['web', 'review', 'b'])
  expect(visible(otherSessionId)).toEqual([temp('other')])
})
test('save then select the same passage independently', () => {
  const { append, visible, sessionId, store } = setup()
  append(temp('a'))
  store.set(updateNotionQuoteDrafts, sessionId, { type: 'edit', id: 'a', note: '意见' })
  append({ ...temp('a'), id: 'b' })
  expect(visible().map(q => q.note)).toEqual(['意见', '  '])
  expect(selectQuotesForSend(visible(), false).map(q => q.id)).toEqual(['a'])
})
test('only one temporary quote can be sent and only without saved comments', () => {
  const a = temp('a')
  expect(selectQuotesForSend([a], false)).toEqual([a])
  expect(selectQuotesForSend([a], true)).toEqual([])
  expect(selectQuotesForSend([a, temp('b')], false)).toEqual([])
  expect(selectQuotesForSend([a, { ...quote('old'), cleared: true }], false)).toEqual([a])
  expect(numberQuotes([quote('one'), a, quote('two')], 1).map(q => q.index)).toEqual([2, undefined, 3])
})
test('undo preserves the clear snapshot until next selection, then replaces all temporary items', () => {
  const { append, visible, clear, undo } = setup()
  append(temp('a')); clear(); append(temp('b')); undo()
  expect(visible()).toHaveLength(2)
  append(temp('c'))
  expect(visible()).toEqual([temp('c')])
})
