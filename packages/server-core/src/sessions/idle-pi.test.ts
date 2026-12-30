import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getSessionPath, sessionPersistenceQueue } from '@craft-agent/shared/sessions'
import { SessionManager, createManagedSession } from './SessionManager'
import { IdlePiRuntimes } from './idle-pi'

const hour = 60 * 60_000
const cleanups: (() => void)[] = []
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup() })

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'idle-pi-'))
  const sm = new SessionManager()
  const host = sm as any
  host.canRestorePiConnection = () => true
  const idle: IdlePiRuntimes = host.idlePi
  const id = 'idle-' + root.slice(-6)
  const session = createManagedSession({ id, name: 'test', llmConnection: 'fixture', connectionLocked: true,
    sdkSessionId: 'sdk', workingDirectory: root }, { id: 'ws', slug: 'ws', name: 'fixture', rootPath: root, createdAt: 1 }, {
    messagesLoaded: true, messages: [
      { role: 'user', id: 'question', content: 'hello', timestamp: 1 },
      { role: 'assistant', id: 'final', content: 'answer', timestamp: 2 },
    ],
  })
  const calls: string[] = []
  const agent = { isProcessing: () => false, getSessionId: () => 'sdk',
    disposeForRestart: async () => { calls.push('dispose') }, isCompactionInFlight: () => false }
  session.agent = agent as any
  session.poolServer = { stop: async () => { calls.push('server') } } as any
  session.mcpPool = { disconnectAll: async () => { calls.push('pool') } } as any
  host.sessions.set(id, session)
  cleanups.push(() => {
    sm.cleanup()
    sessionPersistenceQueue.cancel(id)
    rmSync(root, { recursive: true, force: true })
  })
  await host.saveDelivery(session)
  const path = getSessionPath(root, id)
  const dir = join(path, '.pi-sessions')
  mkdirSync(dir)
  const file = join(dir, 'stamp_sdk.jsonl')
  const header = { type: 'session', version: 3, id: 'sdk', timestamp: new Date().toISOString(), cwd: root }
  const row = { type: 'message', id: 'item', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'answer' }] } }
  writeFileSync(file, `${JSON.stringify(header)}\n${JSON.stringify(row)}\n`)
  idle.track(id)
  idle.track('recent1')
  idle.track('recent2')
  const sweep = () => idle.sweep(Date.now() + hour + 1)
  return { sm, host, idle, id, agent, calls, session, sweep, file, path, header, row }
}

test('only aged Pi runtimes are considered, the two most recent uses stay warm, cleanup stops scans', async () => {
  const calls: string[] = []
  const idle = new IdlePiRuntimes(async id => { calls.push(id) })
  for (const id of ['a', 'b', 'c', 'd']) idle.track(id)
  idle.touch('a')
  idle.touch('never-loaded')
  await idle.sweep(Date.now() + hour - 60_000)
  expect(calls).toEqual([])
  await idle.sweep(Date.now() + hour + 1)
  expect(calls).toEqual(['b', 'c'])
  idle.close()
  await idle.sweep(Date.now() + hour + 1)
  expect(calls).toHaveLength(2)
})

test('release leaves history, SDK identity and disk untouched, then a send can lazily resume', async () => {
  const { sm, host, id, session, calls, sweep, file, path } = await fixture()
  const before = [file, join(path, 'session.jsonl')].map(f => readFileSync(f, 'utf8'))
  await sweep()
  expect(calls).toEqual(['dispose', 'server', 'pool'])
  expect(session.agent).toBeNull()
  expect(session.mcpPool).toBeUndefined()
  expect(session.poolServer).toBeUndefined()
  expect(session.messages).toHaveLength(2)
  expect([file, join(path, 'session.jsonl')].map(f => readFileSync(f, 'utf8'))).toEqual(before)
  host.sendAdmittedMessage = async () => {
    expect(session.agent).toBeNull()
    expect(session.sdkSessionId).toBe('sdk')
    expect(session.llmConnection).toBe('fixture')
    calls.push('admitted')
  }
  await sm.sendMessage(id, 'next')
  expect(calls.at(-1)).toBe('admitted')
})

test('busy, waiting, unrecoverable and queued sessions are never released', async () => {
  const { host, session, agent, calls, sweep, id } = await fixture()
  for (const overrides of [
    { isProcessing: true }, { stopRequested: true }, { pendingQueueReplays: 1 }, { replaying: [{}] },
    { messageQueue: [{}] }, { acceptedSteers: new Map([['x', {}]]) }, { streamingText: 'partial' },
    { pendingPlanExecution: {} }, { pendingAuthRequestId: 'x' }, { sourceOAuthTurn: {} }, { authRetryInProgress: true },
    { autoRetryTimer: 1 }, { pendingActivationResend: 'retry' }, { autoRetryPending: { deadlineMs: Date.now() + 10000 } },
    { backgroundTaskRegistry: new Map([['a', { status: 'running', kind: 'task' }]]) },
    { backgroundShellCommands: new Map([['shell', 'command']]) }, { isAsyncOperationOngoing: true },
    { messagesLoaded: false }, { connectionLocked: false }, { sdkSessionId: 'different' },
    { branchFromSessionPath: '/parent' }, { branchFromSdkSessionId: 'parent' },
    { agent: { ...agent, isProcessing: () => true } }, { agent: { ...agent, isCompactionInFlight: () => true } },
    { agent: { ...agent, pendingPermissions: new Map([['approval', {}]]) } },
    { agent: { ...agent, pendingMiniCompletions: new Map([['title', {}]]) } },
  ]) {
    const originals = Object.fromEntries(Object.keys(overrides).map(key => [key, Reflect.get(session, key)]))
    Object.assign(session, overrides)
    await sweep()
    expect(calls).toEqual([])
    Object.assign(session, originals)
  }
  for (const map of [host.pendingPermissionRequests, host.messageLoadingPromises, host.admissionTails,
    host.agentRefreshLocks, host.pendingDeltas, host.deltaFlushTimers]) {
    map.set(id, { sessionId: id })
    await sweep()
    map.delete(id)
    expect(calls).toEqual([])
  }
  host.persistSession(session)
  await sweep()
  expect(calls).toEqual([])
  await host.flushSession(id, true)
  host.canRestorePiConnection = () => false
  await sweep()
  expect(calls).toEqual([])
  host.canRestorePiConnection = () => true
  await sweep()
  expect(calls).toHaveLength(3)
})

test('uncertain Pi and Craft records retain the engine', async () => {
  const { calls, sweep, file, header, row, path } = await fixture()
  const original = readFileSync(file, 'utf8')
  for (const value of ['', 'invalid', original.trimEnd(), original.replace('answer', 'stale'),
    original.replace('"sdk"', '"another"'), JSON.stringify({ ...header, cwd: '/' }) + '\n' + JSON.stringify(row) + '\n']) {
    writeFileSync(file, value)
    await sweep()
    expect(calls).toEqual([])
  }
  writeFileSync(file, original)
  writeFileSync(join(path, 'session.jsonl'), 'partial')
  await sweep()
  expect(calls).toEqual([])
})

test('failed flush, active view, or a send during persistence cancels the release', async () => {
  const { sm, host, calls, id, sweep, idle } = await fixture()
  const flush = sm.flushSession.bind(sm)
  sm.flushSession = async () => { throw Error('disk failure') }
  await sweep()
  expect(calls).toEqual([])
  sm.flushSession = flush
  sm.setActiveViewingSession(id, 'ws')
  idle.touch('recent1')
  idle.touch('recent2')
  await sweep()
  expect(calls).toEqual([])
  sm.clearActiveViewingSession('ws')
  idle.touch('recent1')
  idle.touch('recent2')
  const finish = Promise.withResolvers<void>()
  sm.flushSession = () => finish.promise
  const checking = sweep()
  host.sendAdmittedMessage = async () => { calls.push('sent') }
  const sending = sm.sendMessage(id, 'next')
  finish.resolve()
  await Promise.all([sending, checking])
  expect(calls).toEqual(['sent'])
})

test('a send arriving inside teardown waits, and a second sweep cannot double dispose', async () => {
  const { sm, host, agent, calls, session, sweep, id } = await fixture()
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  agent.disposeForRestart = async () => { calls.push('dispose'); started.resolve(); await finish.promise }
  host.sendAdmittedMessage = async () => {
    expect(session.agent).toBeNull()
    calls.push('sent')
  }
  const releasing = sweep()
  await started.promise
  const sending = sm.sendMessage(id, 'next')
  await sweep()
  expect(calls).toEqual(['dispose'])
  finish.resolve()
  await Promise.all([sending, releasing])
  expect(calls).toEqual(['dispose', 'server', 'pool', 'sent'])
  expect(host.agentRefreshLocks.size).toBe(0)
  expect(host.admissionTails.size).toBe(0)
})
