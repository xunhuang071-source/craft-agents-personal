import { test, expect } from 'bun:test'
import type { Message } from '@craft-agent/core'
import { createTurnGrouper, groupMessagesByTurn } from '../turn-utils'
const msg = (timestamp: number, role: Message['role'], extra: Partial<Message> = {}): Message => ({
  timestamp,
  role,
  id: `m${timestamp}`,
  content: `body${timestamp}`,
  ...extra,
})

test('reuse stops before a changed history item, hidden nudge or late tool result', () => {
  const group = createTurnGrouper()
  const history = [msg(1, 'user'), msg(2, 'tool', { toolUseId: 'a' }), msg(3, 'assistant'), msg(4, 'user')]
  const first = group(history)
  const next = group([...history, msg(5, 'tool')])
  expect(next[1]).toBe(first[1])
  const changed = [...history]
  changed[1] = { ...history[1]!, toolResult: 'late' }
  expect(group(changed)).toEqual(groupMessagesByTurn(changed))
  const edited = [...changed]
  edited[2] = { ...edited[2]!, annotations: [], content: 'edit' }
  expect(group(edited)).toEqual(groupMessagesByTurn(edited))
  expect(group(edited)[1]).not.toBe(next[1])
  expect(group(history.slice(0, 2))).toEqual(groupMessagesByTurn(history.slice(0, 2)))
})
test('streaming, reordering, retries, hidden turns, late events, history paging and provider changes match cold grouping', () => {
  const group = createTurnGrouper()
  let input: Message[] = []
  for (let i = 1; i <= 150; i++) {
    const role = (['user', 'tool', 'assistant', 'plan', 'status', 'assistant', 'info'] as const)[i % 7]!
    input = [
      ...input,
      msg(i % 11 === 0 ? i - 5 : i, role, {
        hidden: i % 19 === 0,
        isIntermediate: i % 5 === 0,
        isStreaming: i % 3 === 0,
        toolUseId: `t${i}`,
      }),
    ]
    if (i % 17 === 0) input.splice(3, 1)
    if (i % 23 === 0) input.unshift(msg(-i, 'user'))
    const options = { isSessionProcessing: i % 3 !== 1, antigravity: i > 85 }
    expect(group(input, options)).toEqual(groupMessagesByTurn(input, options))
  }
})
