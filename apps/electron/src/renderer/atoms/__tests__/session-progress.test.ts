import { test, expect } from 'bun:test'
import { createStore } from 'jotai'
import {
  sessionAtomFamily,
  sessionMetaMapAtom,
  extractSessionMeta,
  updateSessionAtom,
  syncSessionProgressAtom,
} from '../sessions'
import { visibleSessionIdsAtom, pushPanelAtom } from '../panel-stack'
import { processEvent } from '../../event-processor/processor'
import type { SessionState, AgentEvent } from '../../event-processor/types'
import type { Session } from '../../../shared/types'

function trial(count: number, panels: number[]) {
  const store = createStore()
  for (const i of panels) store.set(pushPanelAtom, { route: `allSessions/session/s${i}` })
  const sessions = Array.from(
    { length: 500 },
    (_, i) =>
      ({ id: `s${i}`, workspaceId: 'test', workspaceName: 'Test', lastMessageAt: 1000, messages: [], isProcessing: i > 0 && i <= count }) as Session,
  )
  store.set(sessionMetaMapAtom, new Map(sessions.map((s) => [s.id, extractSessionMeta(s)])))
  const streams = new Map<string, SessionState['streaming']>()
  for (const s of sessions.slice(0, count + 1)) store.set(sessionAtomFamily(s.id), s)
  let global = 0,
    front = 0
  store.sub(sessionMetaMapAtom, () => global++)
  store.sub(sessionAtomFamily('s0'), () => front++)
  const deliver = (event: AgentEvent, progress: boolean) => {
    const id = event.sessionId,
      session = store.get(sessionAtomFamily(id))!
    const { state, effects } = processEvent({ session, streaming: streams.get(id) ?? null }, event)
    streams.set(id, state.streaming)
    store.set(
      updateSessionAtom,
      id,
      () => state.session,
      progress && !store.get(visibleSessionIdsAtom).has(id),
    )
    return effects
  }
  for (let j = 0; j < 60; j++)
    for (let i = 1; i <= count; i++) {
      const sessionId = `s${i}`,
        common = {
          sessionId,
          turnId: 't',
          toolUseId: `a${Math.floor(j / 10)}`,
          toolName: 'Read',
          timestamp: 12000 + j,
        }
      deliver(
        j % 10 === 0
          ? { ...common, type: 'tool_start' }
          : j % 10 === 1
            ? { ...common, type: 'tool_result', result: 'data'.repeat(1024) }
            : { type: 'text_delta', sessionId, turnId: 't', delta: 'abc' },
        true,
      )
    }
  expect(front).toBe(0)
  const notifications = global
  for (let i = 1; i <= count; i++) {
    const id = `s${i}`,
      s = store.get(sessionAtomFamily(id))!
    expect(s.messages.filter((m) => m.toolResult === 'data'.repeat(1024))).toHaveLength(6)
    expect(s.messages.find((m) => m.role === 'assistant')?.content).toEqual('abc'.repeat(48))
    if (!panels.includes(i)) expect(store.get(sessionMetaMapAtom).get(id)?.messageCount).toBe(0)
    store.set(syncSessionProgressAtom, id)
    expect(store.get(sessionMetaMapAtom).get(id)).toEqual(extractSessionMeta(s))
    store.set(syncSessionProgressAtom, id)
  }
  expect(global).toBe(notifications + count - panels.filter((i) => i > 0).length)
  if (count) {
    const id = 's1'
    const permission = {
      type: 'permission_request',
      sessionId: id,
      request: { requestId: 'test' },
    } as AgentEvent
    expect(deliver(permission, false)[0]?.type).toBe('permission_request')
    if (count >= 3) {
      deliver({ type: 'interrupted', sessionId: 's2' }, false)
      expect(store.get(sessionMetaMapAtom).get('s2')?.isProcessing).toBe(false)
      deliver({ type: 'error', sessionId: 's3', error: 'test failure' }, false)
      expect(store.get(sessionAtomFamily('s3'))?.messages.at(-1)?.role).toBe('error')
    }
    deliver({ type: 'complete', sessionId: id }, false)
    expect(store.get(sessionMetaMapAtom).get(id)?.isProcessing).toBe(false)
  }
  return notifications
}
test('background traffic does not publish unchanged front panel or list state', () => {
  for (const n of [0, 1, 3]) expect(trial(n, [0])).toBe(0)
})
test('four concurrent sessions and two independent panel layouts', () => {
  expect(trial(4, [0, 1, 2])).toBe(14)
  expect(trial(4, [0, 3])).toBe(7)
})
