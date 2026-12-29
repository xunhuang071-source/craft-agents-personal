import { expect, test } from 'bun:test'
import { createStore } from 'jotai'
import type { SessionEvent } from '../../shared/types'
import { sessionAtomFamily, removeSessionAtom } from '../atoms/sessions'
import { pushPanelAtom, visibleSessionIdsAtom } from '../atoms/panel-stack'
import { createDeltaBatch } from './delta-batch'
import { createEmptySession } from './helpers'
import { processEvent } from './processor'
import type { AgentEvent, SessionState } from './types'

function scheduler() {
  const callbacks = new Set<() => void>()
  return {
    callbacks,
    schedule(run: () => void) {
      callbacks.add(run)
      return () => callbacks.delete(run)
    },
    fire() {
      for (const run of [...callbacks]) {
        callbacks.delete(run)
        run()
      }
    },
  }
}

function trial() {
  const store = createStore()
  const visible = () => store.get(visibleSessionIdsAtom)
  const show = (id: string) => store.set(pushPanelAtom, { route: `allSessions/session/${id}` })
  const frames = scheduler(), deadlines = scheduler()
  const streams = new Map<string, SessionState['streaming']>()
  const events: SessionEvent[] = []
  const session = (id: string) => store.get(sessionAtomFamily(id))
  const batch = createDeltaBatch(event => {
    events.push(event)
    const id = event.sessionId
    if (event.type === 'session_deleted') {
      streams.delete(id)
      store.set(removeSessionAtom, id)
      return
    }
    const { state } = processEvent({ session: session(id) ?? createEmptySession(id, 'w'), streaming: streams.get(id) ?? null }, event as AgentEvent)
    streams.set(id, state.streaming)
    store.set(sessionAtomFamily(id), state.session)
  }, visible, (id, turn) => {
    const stream = streams.get(id)
    return stream && stream.turnId === turn && session(id) ? sessionAtomFamily(id) : null
  }, frames.schedule, deadlines.schedule)
  store.sub(visibleSessionIdsAtom, batch.flushVisible)
  const send = (sessionId: string, delta: string, turnId = 't') => batch.push({ type: 'text_delta', sessionId, turnId, delta })
  return { batch, store, show, send, session, events, frames, deadlines }
}

test('all visible splits render the first text immediately, then once per frame, hidden sessions share one deadline', () => {
  const { store, show, send, session, frames, deadlines } = trial()
  show('left'); show('right')
  const ids = ['left', 'right', 'hidden1', 'hidden2']
  const writes = [0, 0, 0, 0]
  ids.forEach((id, i) => store.sub(sessionAtomFamily(id), () => writes[i]++))
  for (let i = 0; i < 100; i++) for (const id of ids) send(id, String(i))
  expect(writes).toEqual([1, 1, 1, 1])
  expect(frames.callbacks.size).toBe(1)
  expect(deadlines.callbacks.size).toBe(1)
  frames.fire()
  expect(writes).toEqual([2, 2, 1, 1])
  show('hidden1')
  expect(writes).toEqual([2, 2, 2, 1])
  deadlines.fire()
  expect(writes).toEqual([2, 2, 2, 2])
  for (const id of ids) expect(session(id)?.messages[0].content).toBe(Array.from({ length: 100 }, (_, i) => String(i)).join(''))
  expect(frames.callbacks.size + deadlines.callbacks.size).toBe(0)
})

test('all non-text events drain just their own session synchronously, without a frame', () => {
  for (const event of [
    { type: 'permission_request', request: {} }, { type: 'credential_request', request: {} },
    { type: 'error', error: 'failed' }, { type: 'typed_error', error: { message: 'failed' } },
    { type: 'interrupted' }, { type: 'complete' }, { type: 'text_complete', text: '' },
    { type: 'tool_start', toolUseId: 'tool', toolName: 'Read' }, { type: 'retry', phase: 'active' },
    { type: 'text_discard', turnId: 't' }, { type: 'task_completed', taskId: 'task', status: 'stopped' },
  ]) {
    const { batch, send, events, session, deadlines } = trial()
    send('a', 'a'); send('b', 'x'); send('a', 'b'); send('a', 'c'); send('b', 'y')
    const barrier = { ...event, sessionId: 'a' } as SessionEvent
    batch.push(barrier)
    expect(events.slice(2)).toEqual([{ type: 'text_delta', sessionId: 'a', turnId: 't', delta: 'bc' }, barrier])
    if (event.type === 'text_complete') expect(session('a')?.messages[0].content).toBe('abc')
    if (event.type === 'text_discard') expect(session('a')?.messages).toEqual([])
    expect(session('b')?.messages[0].content).toBe('x')
    deadlines.fire()
    expect(session('b')?.messages[0].content).toBe('xy')
  }
})

test('turn boundaries and listener cleanup cannot lose or replay queued text', () => {
  const { batch, show, send, events, frames, deadlines } = trial()
  show('a')
  send('a', 'first'); send('a', ' second'); send('a', 'third', 'new'); send('a', 'last', 'new')
  batch.flushAll(); frames.fire(); deadlines.fire()
  expect(events.map(event => event.type === 'text_delta' && event.delta)).toEqual(['first', ' second', 'third', 'last'])
  expect(frames.callbacks.size + deadlines.callbacks.size).toBe(0)
})

test('deletion or a new atom for the same id invalidates buffered text', () => {
  const { batch, store, send, session, frames, deadlines } = trial()
  for (const id of ['local', 'remote']) { send(id, 'abc'); send(id, 'def') }
  store.set(removeSessionAtom, 'local')
  store.set(sessionAtomFamily('local'), createEmptySession('local', 'w'))
  batch.push({ type: 'session_deleted', sessionId: 'remote' })
  deadlines.fire(); frames.fire()
  expect(session('local')?.messages).toEqual([])
  expect(session('remote')).toBeNull()
})

test('a stalled animation frame does not stall the transcript and an idle window schedules no further work', () => {
  const { deadlines, frames, send, show, session } = trial()
  show('split')
  send('split', 'first')
  for (let i = 0; i < 4; i++) {
    send('split', 'a')
    send('split', 'b')
    deadlines.fire()
    expect(session('split')?.messages[0].content).toBe('first' + 'ab'.repeat(i + 1))
    expect(frames.callbacks.size + deadlines.callbacks.size).toBe(0)
  }
})
