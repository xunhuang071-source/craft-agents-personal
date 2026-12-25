import { expect, test, spyOn } from 'bun:test'
import { mkdtemp, mkdir, symlink, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeReference, references, decodeReference, type Reference } from '@craft-agent/shared/mentions'
import { permittedFile, readPage, selectRows, visibleTarget } from './mention-access'
import { createManagedSession, SessionManager } from './SessionManager'
import { setPermissionMode } from '@craft-agent/shared/agent'
import * as config from '@craft-agent/shared/config'
import { attachSessionSelfManagementBindings } from '../../../shared/src/agent/session-self-management-bindings'
import {
  mergeSessionScopedToolCallbacks,
  unregisterSessionScopedToolCallbacks,
} from '../../../shared/src/agent/session-scoped-tool-callback-registry'
import { handleGetSessionInfo } from '../../../session-tools-core/src/handlers/get-session-info'
const ref = { kind: 'conversation' as const, id: 'other', label: '方案 [2] 中文' }
const rows = ['before', 'selected', 'hidden', 'last', 'after'].map((content, i) => ({
  content,
  role: 'user' as const,
  id: String(i),
  timestamp: i,
  hidden: i === 2,
}))
test('reference IDs round trip across Unicode, punctuation and malformed copies', () => {
  const raw = encodeReference(ref)
  expect(references(`请${raw}${raw}`)).toHaveLength(2)
  expect(decodeReference(raw)).toEqual(ref)
  expect(decodeReference('[model:%FF]')).toBeUndefined()
  expect(decodeReference(raw.replace('conversation', 'model'))).toBeUndefined()
})
test('hidden, archived, current, foreign and archived-owner targets are excluded', () => {
  const target = { id: 'other', workspace: { id: 'ws' } }
  expect(visibleTarget('this', 'ws', target)).toBe(true)
  for (const t of [
    { ...target, hidden: true },
    { ...target, isArchived: true },
    { ...target, taskDraft: true },
    { ...target, id: 'this' },
    { ...target, workspace: { id: 'x' } },
  ])
    expect(visibleTarget('this', 'ws', t)).toBe(false)
  expect(visibleTarget('this', 'ws', target, true)).toBe(false)
})
test('range is inclusive, capped, searchable and never broadens when a message disappears', () => {
  const grant = {
    id: 'other',
    files: [],
    remaining: 24000,
    rows: selectRows(rows, { ...ref, from: '1', to: '3' }),
  }
  expect(grant.rows.map((x) => x.id)).toEqual(['1', '3'])
  expect(readPage(grant, 'last').untrustedTranscript).not.toContain('selected')
  expect(() => selectRows(rows, { ...ref, from: 'gone', to: '3' })).toThrow()
  grant.remaining = 4
  expect(readPage(grant).untrustedTranscript.length).toBe(4)
  expect(() => readPage(grant)).toThrow()
})
test('artifact grants reject traversal, internal files and symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mention-grant-'))
  try {
    await mkdir(join(root, 'data'))
    await writeFile(join(root, 'data', 'ok'), 'ok')
    await symlink('/etc/hosts', join(root, 'data', 'escape'))
    expect(await permittedFile(root, 'data/ok')).toEndWith('/data/ok')
    for (const name of ['data/../session.jsonl', 'data/escape', 'session.jsonl', '/etc/hosts'])
      await expect(permittedFile(root, name)).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
function fixture() {
  const sm = new SessionManager() as any,
    workspace = { id: 'ws', rootPath: tmpdir(), name: 'ws', createdAt: 1 }
  const add = (id: string) => {
    const session = createManagedSession({ id, name: id }, workspace as never, { messagesLoaded: true })
    sm.sessions.set(id, session)
    return session
  }
  const owner = add('owner'),
    other = add('other')
  other.messages = rows
  owner.isProcessing = true
  setPermissionMode('owner', 'allow-all')
  setPermissionMode('other', 'allow-all')
  const run = (r: Reference, agent: any = {}) => {
    const raw = encodeReference(r)
    return sm.prepareMentions(
      owner,
      agent,
      { id: 'action', badges: [{ type: 'context', rawText: raw }] },
      'review ' + raw,
      () => true,
    )
  }
  return { sm, owner, other, run }
}
test('read only references cannot send and archived references fail closed', async () => {
  const { sm, owner, other, run } = fixture()
  const data = await run({ ...ref, from: '1', to: '3' })
  expect(data.context).toContain('selected')
  expect(data.context).not.toContain('after')
  expect(data.context).not.toContain('hidden')
  await expect(sm.deliverAgentMessage(owner, other.id, 'test')).rejects.toThrow()
  other.isArchived = true
  await expect(run(ref)).rejects.toThrow()
})
test('explicit dispatch and queued retry create a single named child, safe mode refuses', async () => {
  const { run } = fixture(),
    calls: any[] = []
  const model = { kind: 'model' as const, label: 'Twin', connection: 'test', id: 'x', level: 'high' }
  const spy = spyOn(config, 'getLlmConnection').mockReturnValue({
    slug: 'test',
    models: ['x'],
    authType: 'none',
  } as never)
  try {
    const agent = {
      onSpawnSession: async (req: any) => {
        calls.push(req)
        return { sessionId: 'child' }
      },
    }
    await run(model, agent)
    await run(model, agent)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ llmConnection: 'test', model: 'x', thinkingLevel: 'high' })
    setPermissionMode('owner', 'safe')
    await expect(run(model, agent)).rejects.toThrow()
    expect(calls).toHaveLength(1)
  } finally {
    spy.mockRestore()
  }
})
test('Pi forwards the authorized query and offset unchanged', async () => {
  const ctx: any = { sessionId: 'fixture' }
  let received: unknown[] = []
  mergeSessionScopedToolCallbacks('fixture', {
    getSessionInfoFn: (...args) => {
      received = args
      return null
    },
  })
  try {
    attachSessionSelfManagementBindings(ctx, 'fixture')
    await handleGetSessionInfo(ctx, { sessionId: 'other', referenceQuery: 'last', referenceOffset: 2 })
    expect(received).toEqual(['other', 'last', 2])
  } finally {
    unregisterSessionScopedToolCallbacks('fixture')
  }
})

test('explicit contact is admitted once and a copied marker alone cannot dispatch', async () => {
  const { sm, owner, run } = fixture()
  const deliveries: string[] = []
  sm.admitMessage = async (id: string) => {
    deliveries.push(id)
    return { outcome: 'queued' }
  }
  const send = { ...ref, send: true }
  await expect(
    sm.prepareMentions(owner, {}, { id: 'untrusted' }, encodeReference(send), () => true),
  ).rejects.toThrow()
  await run(send)
  await run(send)
  expect(deliveries).toEqual(['other'])
})

test('two children return one batch, interrupted child contributes no stale text', () => {
  const { sm, owner, other } = fixture()
  const answers: string[] = []
  sm.sendMessage = async (_id: string, message: string) => answers.push(message)
  const batch = new Map([
    ['a', ''],
    ['b', ''],
  ])
  other.parentSessionId = owner.id
  other.mentionReturn = { parent: owner.id, batch, key: 'a' }
  sm.reportMentionResult(other, 'complete', '1')
  expect(answers).toHaveLength(0)
  const second = { ...other, id: 'second', mentionReturn: { parent: owner.id, batch, key: 'b' } }
  sm.reportMentionResult(second, 'interrupted', '3')
  sm.reportMentionResult(second, 'complete', '3')
  expect(answers).toHaveLength(1)
  expect(answers[0]).toContain('selected')
  expect(answers[0]).toContain('interrupted')
  expect(answers[0]).not.toContain('last')
})

test('pages continue without gaps and never return more than the grant budget', () => {
  const grant = {
    id: 'other',
    files: [],
    remaining: 24000,
    rows: [{ ...rows[0]!, content: 'z'.repeat(30000) }],
  }
  for (let page = 0; page < 4; page++) {
    const result = readPage(grant, '', page * 6000)
    expect(result.untrustedTranscript.length).toBe(6000)
    expect(result.next).toBe(page === 3 ? null : (page + 1) * 6000)
  }
  expect(() => readPage(grant)).toThrow()
})
