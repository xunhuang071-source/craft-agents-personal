import { handleSendAgentMessage } from '../../../session-tools-core/src/handlers/send-agent-message'
import { expect, test, spyOn } from 'bun:test'
import { mkdtemp, mkdir, symlink, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeReference, references, decodeReference, type Reference } from '@craft-agent/shared/mentions'
import { referenceFiles, permittedFile, readPage, selectRows, visibleTarget } from './mention-access'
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
    expect((await referenceFiles(root, '')).files).toHaveLength(1)
    expect((await referenceFiles(root, 'escape')).files).toHaveLength(0)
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
  const run = (r: Reference) => {
    const raw = encodeReference(r)
    return sm.prepareMentions(
      owner,
      { id: 'action', badges: [{ type: 'context', rawText: raw }] },
      'review ' + raw,
    )
  }
  return { sm, owner, other, run }
}

test('contact flags are inert, transcript stays lazy and scoped to current turn', async () => {
  const { sm, owner, other, run } = fixture()
  let reads = 0
  sm.ensureMessagesLoaded = async () => {
    reads++
  }
  sm.admitMessage = () => {
    throw Error('unexpected delivery')
  }
  const data = run({ ...ref, send: true, from: '1', to: '3' })
  expect(data.text).toBe('review @方案 ［2］ 中文')
  expect(data.context).toContain('"sessionId":"other"')
  expect(data.context).not.toContain('selected')
  expect(data.context).not.toContain('Only report')
  expect(reads).toBe(0)
  const page = await sm.readReference(owner, other.id, '')
  expect(reads).toBe(1)
  expect(page.untrustedTranscript).toContain('selected')
  expect(page.untrustedTranscript).not.toContain('after')
  expect(page.untrustedTranscript).not.toContain('hidden')
  other.isArchived = true
  await expect(sm.readReference(owner, other.id, '')).rejects.toThrow()
  expect(() => run(ref)).toThrow()
  other.isArchived = false
  sm.prepareMentions(owner, {}, 'new turn')
  expect(await sm.readReference(owner, other.id, '')).toBeNull()
})

test('model references carry connection and effort, even when spawning is unavailable', () => {
  const { run } = fixture()
  const spy = spyOn(config, 'getLlmConnection').mockReturnValue({
    slug: 'test',
    models: ['x'],
    authType: 'none',
  } as never)
  try {
    setPermissionMode('owner', 'safe')
    const data = run({ kind: 'model', label: 'Twin', connection: 'test', id: 'x', level: 'high' })
    expect(data.text).toBe('review @Twin')
    expect(data.context).toContain('"llmConnection":"test","model":"x","thinkingLevel":"high"')
    expect(data.context).not.toContain('Only report')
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

test('only the chosen tool call delivers its own message, not the user prompt', async () => {
  const { sm, owner, run } = fixture()
  const calls: string[] = []
  sm.admitMessage = async (id: string, text: string) => {
    calls.push(id + ':' + text)
    return { outcome: 'queued' }
  }
  expect(() => sm.prepareMentions(owner, {}, encodeReference(ref))).toThrow()
  run({ ...ref, send: true })
  run(ref)
  expect(calls).toEqual([])
  const ctx: any = { sessionId: owner.id }
  mergeSessionScopedToolCallbacks(owner.id, {
    getSessionInfoFn: () => null,
    readReferenceFn: (id, q, offset) => sm.readReference(owner, id, q, offset),
    sendAgentMessageFn: (id, text) => sm.deliverAgentMessage(owner, id, text),
  })
  try {
    attachSessionSelfManagementBindings(ctx, owner.id)
    const result = await handleGetSessionInfo(ctx, { sessionId: 'other', referenceQuery: 'selected' })
    expect(JSON.stringify(result)).toContain('selected')
    const sent = await handleSendAgentMessage(ctx, { sessionId: 'other', message: '请独立分析并回信' })
    expect(JSON.stringify(sent)).toContain('queued')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('请独立分析并回信')
    expect(calls[0]).not.toContain('review')
    setPermissionMode('owner', 'safe')
    await expect(sm.deliverAgentMessage(owner, 'other', 'test')).rejects.toThrow()
  } finally {
    unregisterSessionScopedToolCallbacks(owner.id)
  }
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
