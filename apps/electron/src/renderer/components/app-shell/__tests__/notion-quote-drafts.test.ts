import { describe, expect, test } from 'bun:test'
import { createStore } from 'jotai'
import { notionQuoteDrafts, updateNotionQuoteDrafts, type NotionQuoteDraft } from '../input/notion-quote-drafts'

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
