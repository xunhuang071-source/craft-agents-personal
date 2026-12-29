import { afterEach, expect, test } from 'bun:test'
import { createStore } from 'jotai'
import type { Message, Session, StoredAttachment } from '../../../shared/types'
import { pushPanelAtom } from '../../atoms/panel-stack'
import {
  addSessionAtom, ensureSessionMessagesLoadedAtom, loadedSessionsAtom, recoverSessionMessagesAtom,
  removeSessionAtom, sessionAtomFamily, sessionIdsAtom, sessionMetaMapAtom, updateSessionAtom,
  refreshSessionsMetadataAtom, forceSessionMessagesReloadAtom, mergeHistory,
} from '../../atoms/sessions'
import { attachmentMetadata, createSummaryReader, recoverVisibleSessions } from '../session-recovery'

const original = globalThis.window
afterEach(() => {
  if (original) globalThis.window = original
  else Reflect.deleteProperty(globalThis, 'window')
})
function api(methods: Partial<typeof window.electronAPI>) {
  globalThis.window = { electronAPI: methods } as unknown as typeof window
}
function msg(id: string, extras: Partial<Message> = {}): Message {
  return { id, role: 'user', content: id, timestamp: 1, ...extras }
}
function row(id: string, extras: Partial<Session> = {}): Session {
  return { id, workspaceId: 'w', workspaceName: 'W', messages: [], lastMessageAt: 1, ...extras } as Session
}

test('one snapshot serves a burst of created and stalled sessions, without reading history', async () => {
  const store = createStore()
  const synced: string[] = []
  let listWrites = 0, orderWrites = 0, optionWrites = 0
  const read = createSummaryReader(store, sessions => {
    optionWrites++
    synced.push(...sessions.map(s => s.id))
  })
  const messages = [msg('anchor')]
  store.set(addSessionAtom, row('old', { messages, isProcessing: true, lastReadMessageId: 'anchor' }))
  const rows = Array.from({ length: 20 }, (_, i) => row(`new${i}`, { name: `worker ${i}`, messageCount: 15 }))
  let lists = 0, histories = 0
  api({
    getSessions: async () => { lists++; return [...rows, row('ignore'), row('old', { isProcessing: false })] },
    getSessionMessages: async id => { histories++; return row(id, { messages: [...messages, msg('new')] }) },
  })
  store.sub(sessionMetaMapAtom, () => listWrites++)
  store.sub(sessionIdsAtom, () => orderWrites++)
  await Promise.all([...rows.map(s => read(s.id, 'created')), read('old', 'stale'), read('new0', 'created')])
  expect([listWrites, orderWrites, optionWrites]).toEqual([1, 1, 1])
  expect([lists, histories, synced.length]).toEqual([1, 0, 20])
  expect(store.get(sessionIdsAtom)).toHaveLength(21)
  expect(store.get(sessionMetaMapAtom).has('ignore')).toBe(false)
  expect(store.get(sessionMetaMapAtom).get('old')?.isProcessing).toBe(false)
  expect(store.get(sessionAtomFamily('old'))?.messages).toBe(messages)
  expect(store.get(sessionAtomFamily('old'))?.lastReadMessageId).toBe('anchor')
  expect(store.get(loadedSessionsAtom).size).toBe(0)
  await store.set(ensureSessionMessagesLoadedAtom, 'old')
  expect(histories).toBe(1)
  expect(store.get(sessionAtomFamily('old'))?.messages.map(m => m.id)).toEqual(['anchor', 'new'])
})

test('local creation wins without a list request or duplicate ID', async () => {
  const store = createStore()
  let lists = 0
  api({ getSessions: async () => { lists++; return [] } })
  const read = createSummaryReader(store, () => {})
  const done = read('local', 'created')
  store.set(addSessionAtom, row('local'))
  await done
  expect(lists).toBe(0)
  expect(store.get(sessionIdsAtom)).toEqual(['local'])
})

test('late summaries retain live completion and error, ignore deletion and batch later creations separately', async () => {
  const store = createStore()
  const start = Promise.withResolvers<void>()
  const first = Promise.withResolvers<Session[]>()
  let calls = 0
  api({ getSessions: async () => { start.resolve(); return ++calls === 1 ? first.promise : [row('later')] } })
  const read = createSummaryReader(store, () => {})
  const one = read('live', 'created'), two = read('deleted', 'created')
  await start.promise
  const three = read('later', 'created')
  store.set(removeSessionAtom, 'deleted')
  const messages = [msg('failure', { role: 'error' })]
  store.set(updateSessionAtom, 'live', () => row('live', { messages, isProcessing: false }))
  first.resolve([row('live', { name: 'Child', isProcessing: true }), row('deleted')])
  await Promise.all([one, two, three])
  expect(calls).toBe(2)
  expect(store.get(sessionAtomFamily('live'))).toMatchObject({ name: 'Child', isProcessing: false, messages })
  expect(store.get(sessionIdsAtom)).toEqual(['later', 'live'])
  expect(store.get(sessionMetaMapAtom).has('deleted')).toBe(false)
})

test('reconnect refreshes all visible splits once, defers background, and keeps message arrays during metadata refresh', async () => {
  const store = createStore()
  const ids = ['left', 'right', 'hidden']
  const messages = [msg('anchor')]
  for (const id of ids) store.set(addSessionAtom, row(id, { isProcessing: true, messages }))
  for (const id of ids.slice(0, 2)) store.set(pushPanelAtom, { route: `allSessions/session/${id}` })
  const calls: string[] = []
  await recoverVisibleSessions(store, async id => { calls.push(id); return 'refreshed' })
  expect(calls.sort()).toEqual(['left', 'right'])
  expect(store.get(loadedSessionsAtom).has('hidden')).toBe(false)
  store.set(refreshSessionsMetadataAtom, { sessions: ids.map(id => row(id)), loadedSessionIds: store.get(loadedSessionsAtom), removeMissing: false })
  for (const id of ids) expect(store.get(sessionAtomFamily(id))?.messages).toBe(messages)
})

test('a panel read shares recovery and merges the persisted prefix with live tools, deltas and optimistic sends', async () => {
  const store = createStore()
  const gate = Promise.withResolvers<Session>()
  let calls = 0
  api({ getSessionMessages: async () => { calls++; return gate.promise } })
  const target = sessionAtomFamily('live')
  const tool = msg('local', { role: 'tool', toolUseId: 't' })
  const delta = msg('delta', { role: 'assistant', isStreaming: true, turnId: 'turn' })
  store.set(target, row('live', { messages: [tool, delta], isProcessing: true }))
  const a = store.set(ensureSessionMessagesLoadedAtom, 'live')
  const b = store.set(recoverSessionMessagesAtom, 'live')
  store.set(target, row('live', { messages: [{ ...tool, toolResult: 'done' }, delta, msg('send', { isPending: true })], isProcessing: true }))
  gate.resolve(row('live', { messages: [msg('prefix'), { ...tool, id: 'server' }] }))
  await Promise.all([a, b])
  expect(calls).toBe(1)
  expect(store.get(target)?.messages.map(m => m.id)).toEqual(['prefix', 'local', 'delta', 'send'])
  expect(store.get(target)?.messages[1].toolResult).toBe('done')
  expect(store.get(target)?.isProcessing).toBe(true)
})

test('a completed turn supersedes its temporary stream but keeps intermediate blocks', () => {
  const stream = msg('stream', { role: 'assistant', turnId: 't', isStreaming: true })
  const history = ['a', 'b', 'final'].map(id => msg(id, { role: 'assistant', turnId: 't', isIntermediate: id !== 'final' }))
  expect(mergeHistory(history, [stream], [stream], true)).toEqual(history)
})

test('an obsolete history request cannot overwrite a forced reload or resurrect a deleted session', async () => {
  const store = createStore()
  const gate = Promise.withResolvers<Session>()
  let calls = 0
  api({ getSessionMessages: async id => ++calls === 2 ? row(id, { messages: [msg('fresh')] }) : gate.promise })
  const first = store.set(recoverSessionMessagesAtom, 'one')
  await store.set(forceSessionMessagesReloadAtom, 'one')
  const deleted = store.set(recoverSessionMessagesAtom, 'two')
  store.set(removeSessionAtom, 'two')
  gate.resolve(row('one', { messages: [msg('old')] }))
  await Promise.all([first, deleted])
  expect(store.get(sessionAtomFamily('one'))?.messages[0].id).toBe('fresh')
  expect(store.get(sessionAtomFamily('two'))).toBeNull()
})

test('attachment metadata strips resized bytes only and leaves the model input untouched', () => {
  const metadata: StoredAttachment = {
    id: 'x', type: 'image', name: 'file', mimeType: 'image/png', size: 32, storedPath: '/file', thumbnailBase64: 'small',
  }
  const file = { ...metadata, resizedBase64: 'large' }
  expect(attachmentMetadata([file])).toEqual([metadata])
  expect(file.resizedBase64).toBe('large')
  expect(attachmentMetadata()).toBeUndefined()
})


test('completion received while reading a stalled summary wins over the snapshot', async () => {
  const store = createStore()
  const gate = Promise.withResolvers<Session[]>()
  const started = Promise.withResolvers<void>()
  api({ getSessions: async () => { started.resolve(); return gate.promise } })
  const read = createSummaryReader(store, () => {})
  const running = row('worker', { isProcessing: true })
  store.set(addSessionAtom, running)
  const done = read('worker', 'stale')
  await started.promise
  const final = row('worker', { isProcessing: false, messages: [msg('result', { role: 'assistant' })] })
  store.set(updateSessionAtom, 'worker', () => final)
  gate.resolve([running])
  await done
  expect(store.get(sessionAtomFamily('worker'))).toBe(final)
  expect(store.get(sessionMetaMapAtom).get('worker')?.isProcessing).toBe(false)
})

test('recovery keeps live completion and the loaded flag while waiting for history', async () => {
  const store = createStore()
  const gate = Promise.withResolvers<Session>()
  api({ getSessionMessages: () => gate.promise })
  const before = row('open', { isProcessing: true, messages: [msg('anchor'), msg('tool', { role: 'tool', toolUseId: 'run' })] })
  store.set(addSessionAtom, before)
  const done = store.set(recoverSessionMessagesAtom, 'open')
  expect(store.get(loadedSessionsAtom).has('open')).toBe(true)
  expect(store.get(sessionAtomFamily('open'))?.messages).toBe(before.messages)
  const final = msg('result', { role: 'assistant' })
  store.set(updateSessionAtom, 'open', () => ({ ...before, messages: [...before.messages, final], isProcessing: false }))
  gate.resolve({ ...before, messages: [msg('anchor')] })
  await done
  expect(store.get(sessionAtomFamily('open'))?.messages).toEqual([...before.messages, final])
  expect(store.get(sessionMetaMapAtom).get('open')?.isProcessing).toBe(false)
})

test('a buffered delta arriving during a recovery prevents replacement by a stale terminal snapshot', async () => {
  const store = createStore()
  const gate = Promise.withResolvers<Session>()
  api({ getSessionMessages: () => gate.promise })
  const stream = msg('live', { role: 'assistant', isStreaming: true, content: 'ab' })
  const before = row('a', { isProcessing: true, messages: [stream] })
  store.set(addSessionAtom, before)
  const done = store.set(recoverSessionMessagesAtom, 'a', () => {
    store.set(updateSessionAtom, 'a', () => ({ ...before, messages: [{ ...stream, content: 'abc' }] }))
  })
  gate.resolve(row('a', { isProcessing: false, messages: [msg('prefix')] }))
  await done
  const current = store.get(sessionAtomFamily('a'))
  expect(current?.isProcessing).toBe(true)
  expect(current?.messages.map(m => m.content)).toEqual(['prefix', 'abc'])
})

test('a stale summary must check pending edits before accepting a server snapshot', async () => {
  const store = createStore()
  const running = row('worker', { isProcessing: true })
  store.set(addSessionAtom, running)
  api({ getSessions: async () => [row('worker', { isProcessing: false })] })
  const read = createSummaryReader(store, () => {}, id => {
    store.set(updateSessionAtom, id, () => ({ ...running, messages: [msg('live')] }))
  })
  expect(await read('worker', 'stale')).toBe('failed')
  expect(store.get(sessionAtomFamily('worker'))?.isProcessing).toBe(true)
})
