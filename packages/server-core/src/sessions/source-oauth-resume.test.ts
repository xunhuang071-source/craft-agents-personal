import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentBackend } from '@craft-agent/shared/agent/backend'
import type { AgentEvent, AuthRequest } from '@craft-agent/shared/agent'
import { loadSession } from '@craft-agent/shared/sessions'
import { createManagedSession, SessionManager } from './SessionManager.ts'

const request: AuthRequest = {
  type: 'oauth', requestId: 'local-approval', sessionId: 'original-conversation',
  sourceSlug: 'fixture', sourceName: 'Local fixture',
}
const result = { requestId: request.requestId, sourceSlug: request.sourceSlug, success: true }

async function waitFor(check: () => boolean) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('Timed out waiting for OAuth continuation')
}

describe('Pi source OAuth continuation', () => {
  let root: string
  let manager: SessionManager

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'craft-oauth-resume-'))
    manager = new SessionManager()
  })

  afterEach(async () => {
    await manager.flushAllSessions()
    rmSync(root, { recursive: true, force: true })
  })

  function harness({ failures = 0, alreadyFinished = false } = {}) {
    const workspace = { id: 'ws_fixture', name: 'Fixture', rootPath: root, createdAt: Date.now() }
    const session = createManagedSession({ id: request.sessionId, name: 'Authorization chat' }, workspace as never, { messagesLoaded: true })
    const internals = manager as unknown as {
      sessions: Map<string, typeof session>
      onAgentAuthRequest: (managed: typeof session, request: AuthRequest) => void
      setUpTurnAgent: () => Promise<AgentBackend>
      startPreTurnDecisions: () => Promise<{ thinkingOverride: null; suggestionHint: null }>
      countRunningBackgroundWork: () => number
      reloadSessionSources: () => Promise<void>
      applyTurnOutcome: () => Promise<void>
      refreshTitleIfDrifted: () => Promise<void>
    }
    internals.sessions.set(session.id, session)
    const approvalCard = Promise.withResolvers<void>()
    const finishOriginal = Promise.withResolvers<void>()
    const input: string[] = []
    const events: Array<{ type: string; text?: string; error?: string }> = []
    manager.setEventSink((_channel, _target, event) => {
      events.push(event)
      if (event.type === 'auth_request') approvalCard.resolve()
    })
    const prepareSourceOAuthResume = mock(async () => {
      if (failures > 0) {
        failures--
        throw new Error('Fixture: refresh unavailable')
      }
    })
    const interruptForHandoff = mock(() => {})
    const agent = {
      getModel: () => 'fixture',
      getSessionId: () => 'local-pi-history',
      onSourceActivationRequest: mock(async () => true),
      prepareSourceOAuthResume,
      interruptForHandoff,
      async *chat(message: string): AsyncGenerator<AgentEvent> {
        input.push(message)
        if (input.length === 1) {
          internals.onAgentAuthRequest(session, request)
          await finishOriginal.promise
          if (alreadyFinished) {
            yield { type: 'tool_result', toolUseId: 'read-tool', toolName: 'mcp__fixture__read', result: 'Fixture data', isError: false }
          }
          yield { type: 'text_complete', text: alreadyFinished ? 'Original task completed' : 'Waiting for authorization', isIntermediate: false }
        } else {
          yield { type: 'text_complete', text: input.length === 2 && message.startsWith('Authentication completed') ? 'Continued task completed' : 'Follow-up completed', isIntermediate: false }
        }
        yield { type: 'complete' }
      },
    } as unknown as AgentBackend
    session.agent = agent
    session.mcpPool = { isConnected: () => true } as never
    internals.setUpTurnAgent = async () => agent
    internals.startPreTurnDecisions = async () => ({ thinkingOverride: null, suggestionHint: null })
    internals.countRunningBackgroundWork = () => 0
    internals.reloadSessionSources = mock(async () => {})
    internals.applyTurnOutcome = async () => {}
    internals.refreshTitleIfDrifted = async () => {}
    return { session, approvalCard, finishOriginal, input, events, prepareSourceOAuthResume, interruptForHandoff }
  }

  test('drains the original turn, refreshes once and persists one continuation in the same chat', async () => {
    const fixture = harness()
    const original = manager.sendMessage(fixture.session.id, 'Connect the source and finish the task')
    await fixture.approvalCard.promise
    expect(fixture.session.isProcessing).toBe(true)
    expect(fixture.interruptForHandoff).not.toHaveBeenCalled()
    await Promise.all([manager.completeAuthRequest(fixture.session.id, result), manager.completeAuthRequest(fixture.session.id, result)])
    expect(fixture.prepareSourceOAuthResume).not.toHaveBeenCalled()
    fixture.finishOriginal.resolve()
    await original
    await waitFor(() => !fixture.session.sourceOAuthTurn)
    expect(fixture.prepareSourceOAuthResume).toHaveBeenCalledTimes(1)
    expect(fixture.input).toHaveLength(2)
    expect(fixture.events.filter(event => event.type === 'auth_completed')).toHaveLength(1)
    expect(fixture.events.some(event => event.type === 'text_complete' && event.text === 'Continued task completed')).toBe(true)
    expect(loadSession(root, fixture.session.id)?.messages.at(-1)?.content).toBe('Continued task completed')
  })

  test('retains an original final result after source verification without replaying the task', async () => {
    const fixture = harness({ alreadyFinished: true })
    const original = manager.sendMessage(fixture.session.id, 'Connect the source and finish the task')
    await fixture.approvalCard.promise
    await manager.completeAuthRequest(fixture.session.id, result)
    fixture.finishOriginal.resolve()
    await original
    await waitFor(() => !fixture.session.sourceOAuthTurn)
    expect(fixture.prepareSourceOAuthResume).toHaveBeenCalledTimes(1)
    expect(fixture.input).toHaveLength(1)
    expect(fixture.events.some(event => event.type === 'text_complete' && event.text === 'Original task completed')).toBe(true)
    expect(loadSession(root, fixture.session.id)?.messages.at(-1)?.content).toBe('Original task completed')
  })

  test('retries once and resumes if OAuth arrives after the original turn has ended', async () => {
    const fixture = harness({ failures: 1 })
    const original = manager.sendMessage(fixture.session.id, 'Connect the source and finish the task')
    await fixture.approvalCard.promise
    fixture.finishOriginal.resolve()
    await original
    await manager.completeAuthRequest(fixture.session.id, result)
    await waitFor(() => !fixture.session.sourceOAuthTurn)
    expect(fixture.prepareSourceOAuthResume).toHaveBeenCalledTimes(2)
    expect(fixture.input).toHaveLength(2)
    expect(loadSession(root, fixture.session.id)?.messages.at(-1)?.content).toBe('Continued task completed')
  })

  test('reports two refresh failures and accepts a later message in the same chat', async () => {
    const fixture = harness({ failures: 2 })
    const original = manager.sendMessage(fixture.session.id, 'Connect the source and finish the task')
    await fixture.approvalCard.promise
    await manager.completeAuthRequest(fixture.session.id, result)
    fixture.finishOriginal.resolve()
    await original
    await waitFor(() => !fixture.session.sourceOAuthTurn)
    expect(fixture.prepareSourceOAuthResume).toHaveBeenCalledTimes(2)
    expect(fixture.input).toHaveLength(1)
    expect(fixture.events.some(event => event.type === 'error' && event.error?.includes('Local fixture'))).toBe(true)
    const onDisk = loadSession(root, fixture.session.id)
    expect(onDisk?.messages.find(message => message.type === 'auth-request')?.authStatus).toBe('completed')
    expect(fixture.session.enabledSourceSlugs).toEqual([])
    expect(fixture.session.isProcessing).toBe(false)
    await manager.sendMessage(fixture.session.id, 'Keep using this chat')
    await manager.flushSession(fixture.session.id)
    expect(loadSession(root, fixture.session.id)?.messages.at(-1)?.content).toBe('Follow-up completed')
  })
})
