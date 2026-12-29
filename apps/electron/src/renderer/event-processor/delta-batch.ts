import type { SessionEvent } from '../../shared/types'

type Delta = Extract<SessionEvent, { type: 'text_delta' }>
type Schedule = (run: () => void) => () => void

// The fallback also bounds buffering in minimized windows where frames can stop.
const scheduleDeadline: Schedule = run => {
  const timer = setTimeout(run, 200)
  return () => clearTimeout(timer)
}
const scheduleFrame: Schedule = run => {
  const frame = requestAnimationFrame(run)
  return () => cancelAnimationFrame(frame)
}

/** Only adjacent text for the same session and turn can share a reducer call. */
export function createDeltaBatch(
  deliver: (event: SessionEvent) => void,
  visible: () => ReadonlySet<string>,
  streamTarget: (id: string, turnId?: string) => object | null,
  frame: Schedule = scheduleFrame,
  deadline: Schedule = scheduleDeadline,
) {
  const pending = new Map<string, { event: Delta, target: object }>()
  let cancelFrame: (() => void) | undefined
  let cancelDeadline: (() => void) | undefined

  function flush(id: string, discard = false) {
    const item = pending.get(id)
    if (!item) return
    pending.delete(id)
    if (!pending.size) {
      cancelFrame?.()
      cancelDeadline?.()
      cancelFrame = cancelDeadline = undefined
    }
    // A local deletion or workspace switch may have replaced the atom.
    if (!discard && item.target === streamTarget(id, item.event.turnId)) deliver(item.event)
  }

  function flushVisible() {
    if (pending.size) for (const id of visible()) flush(id)
  }

  function flushAll() {
    for (const id of [...pending.keys()]) flush(id)
  }

  function push(event: SessionEvent) {
    const id = event.sessionId
    if (event.type !== 'text_delta') {
      // Tools, approvals, retries, errors and terminal events are ordering barriers.
      flush(id, event.type === 'session_deleted')
      deliver(event)
      return
    }
    const target = streamTarget(id, event.turnId)
    const item = pending.get(id)
    if (item && item.target === target && event.turnId === item.event.turnId) {
      item.event.delta += event.delta
      return
    }
    flush(id)
    if (!target) {
      // Establish the streaming message immediately, before any lazy history load.
      deliver(event)
      return
    }
    pending.set(id, { event: { ...event }, target })
    cancelDeadline ??= deadline(flushAll)
    if (visible().has(id)) cancelFrame ??= frame(() => {
      cancelFrame = undefined
      flushVisible()
    })
  }
  return { push, flush, flushVisible, flushAll }
}
