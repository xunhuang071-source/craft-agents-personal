import type { getDefaultStore } from 'jotai'
import type { Session, StoredAttachment } from '../../shared/types'
import { visibleSessionIdsAtom } from '../atoms/panel-stack'
import { applySessionSummariesAtom, type SessionSummaryUpdate, invalidateHistoryAtom, loadedSessionsAtom, sessionAtomFamily, sessionIdsAtom } from '../atoms/sessions'

type Store = ReturnType<typeof getDefaultStore>
export type RecoveryResult = 'refreshed' | 'preserved_stale_messages' | 'failed'

// Resized bytes belong in the model input only. Keep thumbnail and storage paths.
export function attachmentMetadata(attachments?: StoredAttachment[]) {
  return attachments?.map(({ resizedBase64: _bytes, ...metadata }) => metadata)
}

export async function recoverVisibleSessions(store: Store, refresh: (id: string) => Promise<RecoveryResult>) {
  const visible = store.get(visibleSessionIdsAtom)
  // A replay gap may include edits without a change in message count. Keep
  // cached background messages readable and revalidate on the next panel open.
  const background = [...store.get(loadedSessionsAtom)].filter(id => !visible.has(id))
  if (background.length) store.set(invalidateHistoryAtom, background)
  await Promise.all([...visible].map(async id => {
    for (const delay of [0, 2000, 4000]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      if (!store.get(visibleSessionIdsAtom).has(id)) break
      if (await refresh(id) === 'refreshed') return
    }
    store.set(invalidateHistoryAtom, [id])
  }))
}

// One metadata snapshot per burst. Requests arriving during a read need a newer
// snapshot, so collect them for one trailing batch instead of sharing stale data.
export function createSummaryReader(store: Store, syncOptions: (sessions: Session[]) => void, flushPending?: (id: string) => void) {
  type Request = {
    target: ReturnType<typeof sessionAtomFamily>
    reason: 'created' | 'stale'
    resolve: (result: RecoveryResult) => void
    result?: RecoveryResult
  }
  let pending = new Map<string, Request[]>()
  let scheduled = false
  const alreadyCreated = (id: string) => store.get(loadedSessionsAtom).has(id) && store.get(sessionIdsAtom).includes(id)
  async function flush() {
    const batch = pending
    pending = new Map()
    const before = new Map<string, Session | null>()
    try {
      for (const [id, requests] of batch) {
        const target = sessionAtomFamily(id)
        if (requests.every(r => r.target !== target ||
          (r.reason === 'created' && alreadyCreated(id)))) continue
        before.set(id, store.get(target))
      }
      if (!before.size) return
      const rows = await window.electronAPI.getSessions()
      const updates: SessionSummaryUpdate[] = []
      const accepted: Request[] = []
      for (const row of rows) {
        const requests = batch.get(row.id)
        if (!requests || !before.has(row.id)) continue
        flushPending?.(row.id)
        const target = sessionAtomFamily(row.id)
        const live = requests.filter(r => r.target === target)
        if (!live.length) continue
        const stale = live.some(r => r.reason === 'stale')
        const current = store.get(target)
        if (stale && current !== before.get(row.id)) continue
        if (stale && store.get(visibleSessionIdsAtom).has(row.id)) continue
        if (!stale && alreadyCreated(row.id)) continue
        updates.push({ row, newerEvents: current !== before.get(row.id), stale })
        accepted.push(...live)
      }
      if (updates.length) {
        const created = store.set(applySessionSummariesAtom, updates)
        if (created.length) syncOptions(created)
        for (const request of accepted) request.result = 'refreshed'
      }
    } catch (error) {
      console.error('[SessionRecovery] Could not refresh session summaries', error)
    } finally {
      // Missing rows stay eligible for recovery.
      for (const requests of batch.values()) for (const request of requests) request.resolve(request.result ?? 'failed')
      scheduled = pending.size > 0
      if (scheduled) setTimeout(flush, 0)
    }
  }
  return (id: string, reason: Request['reason']) => new Promise<RecoveryResult>(resolve => {
    const requests = pending.get(id) ?? []
    requests.push({ target: sessionAtomFamily(id), reason, resolve })
    pending.set(id, requests)
    if (!scheduled) {
      scheduled = true
      setTimeout(flush, 0)
    }
  })
}
