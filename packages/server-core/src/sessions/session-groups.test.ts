import { describe, expect, it, mock } from 'bun:test'
import { createManagedSession, SessionManager } from './SessionManager.ts'

type ManagedSession = ReturnType<typeof createManagedSession>

function fixture() {
  const manager = new SessionManager()
  const workspace = { id: 'test', name: 'Test', slug: 'test', rootPath: '/tmp/session-groups-fixture', createdAt: 0 }
  const sessions = new Map<string, ManagedSession>()
  const archiveSummary = mock(() => {})
  const persist = mock((_session: ManagedSession) => {})
  const remove = mock(async (id: string) => { sessions.delete(id) })
  Object.assign(manager, {
    sessions,
    sendEvent: () => {},
    persistSession: persist,
    flushSession: async () => {},
    emitUnreadSummaryChanged: archiveSummary,
    deleteSession: remove,
  })
  const add = (id: string, fields: Partial<ManagedSession> = {}) => {
    const result = createManagedSession({ id, ...fields }, workspace)
    sessions.set(id, result)
    return result
  }
  const view = (id: string) => manager.getSessions(workspace.id).find(session => session.id === id)!
  return { manager, add, remove, persist, view }
}

describe('Personal session groups', () => {
  it('keeps historical dispatch metadata, flattens a moved group and detaches with the displayed status', async () => {
    const { manager, add, view } = fixture()
    add('a', { sessionStatus: 'todo' })
    add('b', { sessionStatus: 'done' })
    const child = add('child', { parentSessionId: 'a' })
    expect(view('child').sessionGroupId).toBeUndefined()
    await manager.setSessionGroup('child', 'a')
    await manager.setSessionGroup('a', 'b')
    expect(view('child').sessionGroupId).toBe('b')
    expect(view('a').sessionGroupId).toBe('b')
    expect(child.parentSessionId).toBe('a')
    expect(view('child').sessionStatus).toBe('done')
    await manager.setSessionGroup('child', null)
    expect(view('child').sessionStatus).toBe('done')
    expect(view('child').sessionGroupId).toBeUndefined()
  })

  it('uses one task status and preserves an individually archived child on group restore', async () => {
    const { manager, add, view, persist } = fixture()
    add('main')
    add('c1', { sessionGroupId: 'main' }).isProcessing = true
    add('c2', { sessionGroupId: 'main' })
    await expect(manager.setSessionStatus('c1', 'done')).rejects.toThrow('main session')
    await manager.setSessionStatus('main', 'done')
    expect(view('c1').isProcessing).toBe(true)
    expect(view('c1').sessionStatus).toBe('done')
    expect(persist.mock.calls.map(([session]) => session.id)).toEqual(['main'])
    await manager.archiveSession('c1')
    expect(view('c2').isArchived).toBe(false)
    await manager.archiveSession('main')
    expect(view('c2').isArchived).toBe(true)
    await manager.unarchiveSession('main')
    expect(view('c1').isArchived).toBe(true)
    expect(view('c2').isArchived).toBe(false)
  })

  it('moves all current members to a new project and rejects nested and cross-project drops', async () => {
    const { manager, add, view } = fixture()
    add('main', { projectId: 'old' })
    add('member', { sessionGroupId: 'main', projectId: 'old' })
    add('unrelated', { projectId: 'elsewhere' })
    add('candidate', { projectId: 'old' })
    await expect(manager.setSessionGroup('candidate', 'member')).rejects.toThrow('same project')
    await expect(manager.setSessionGroup('candidate', 'unrelated')).rejects.toThrow('same project')
    await manager.setSessionProjectId('main', 'new')
    expect(view('main').projectId).toBe('new')
    expect(view('member').projectId).toBe('new')
    expect(view('candidate').projectId).toBe('old')
  })

  it('rejects stale confirmation and deletes only the confirmed members, children first', async () => {
    const { manager, add, remove, view } = fixture()
    add('main')
    add('c1', { sessionGroupId: 'main' })
    add('c2', { sessionGroupId: 'main' })
    add('independent')
    await expect(manager.applyConfirmedSessionAction('main', 'delete', ['main'], ['main', 'c1'])).rejects.toThrow('changed')
    expect(remove).not.toHaveBeenCalled()
    await manager.applyConfirmedSessionAction('main', 'archive', ['main'], ['main', 'c1', 'c2'])
    expect(view('c1').isArchived).toBe(true)
    await manager.applyConfirmedSessionAction('main', 'delete', ['main', 'c1'], ['main', 'c1', 'c2'])
    expect(remove.mock.calls.map(([id]) => id)).toEqual(['c1', 'c2', 'main'])
    expect(view('independent').id).toBe('independent')
  })
})

it('routes follow-ups and replies using current membership', async () => {
  const { manager, add } = fixture()
  const main = add('main')
  const child = add('child', { model: 'gemini-4-neon', sessionGroupId: 'main', parentSessionId: 'main' })
  const accepted: string[] = []
  Object.assign(manager, { admitMessage: async (id: string) => { accepted.push(id); return { outcome: 'queued' } } })
  await manager['deliverAgentMessage'](main, 'child:Neon', 'B')
  await manager['deliverAgentMessage'](child, 'main', 'report')
  await manager.setSessionGroup('child', null)
  await expect(manager['deliverAgentMessage'](main, 'child:Neon', 'C')).rejects.toThrow()
  await expect(manager['deliverAgentMessage'](child, 'main', 'stale')).rejects.toThrow()
  expect(accepted).toEqual(['child','main'])
})
