import { handleSendAgentMessage } from '../../../session-tools-core/src/handlers/send-agent-message'
import { encodeReference } from '@craft-agent/shared/mentions'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { saveSession } from '../../../shared/src/sessions/storage.ts'
import { SessionManager, createManagedSession } from './SessionManager.ts'

// Transient per-turn guidance (the interruption notice, decision-model suggestions) reaches the
// agent as `ChatOptions.turnContext`, never inside the message: the message is what gets stored
// and what is resent after a source activation.
describe('sendMessage turn context', () => {
  let tmpRoot: string
  let sm: SessionManager

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'sm-turn-context-'))
    sm = new SessionManager()
  })

  afterEach(() => {
    rmSync(tmpRoot, { recursive: true, force: true })
  })

  async function sessionWithAgent(id: string) {
    const workspace = { id: 'ws-test', name: 'Test Workspace', rootPath: tmpRoot, createdAt: Date.now() }
    const managed = createManagedSession({ id, name: 'turn context test' }, workspace as never, {
      messagesLoaded: true,
    })
    ;(sm as unknown as { sessions: Map<string, unknown> }).sessions.set(id, managed)
    await saveSession({
      id,
      workspaceRootPath: tmpRoot,
      createdAt: 1,
      lastUsedAt: 1,
      messages: [],
      tokenUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, contextTokens: 0, costUsd: 0 },
    } as any)
    const calls: Array<{ message: string; options?: { turnContext?: string } }> = []
    const agent = {
      getModel: () => 'claude-sonnet-4-6',
      setAllSources: () => {},
      getSessionId: () => 'sdk-session',
      chat: async function* (message: string, _attachments?: unknown, options?: { turnContext?: string }) {
        calls.push({ message, options })
        yield { type: 'complete' }
      },
    }
    ;(sm as any).getOrCreateAgent = async () => agent
    sm.setEventSink(() => {})
    return { managed, calls }
  }

  it('sends the interruption notice as turn context, not as part of the message', async () => {
    const { managed, calls } = await sessionWithAgent('interrupted')
    managed.wasInterrupted = true
    await sm.sendMessage(managed.id, 'try again, but shorter')
    expect(calls[0]!.message).toBe('try again, but shorter')
    expect(calls[0]!.options?.turnContext).toContain('interrupted by the user')
    expect(managed.messages.find((m) => m.role === 'user')?.content).toBe('try again, but shorter')
    expect(managed.wasInterrupted).toBe(false)

    await sm.sendMessage(managed.id, 'thanks')
    expect(calls[1]!.options).toBeUndefined()
  })

  it('the original request reaches the primary chat with a reference, no forced receipt or dispatch', async () => {
    await sessionWithAgent('helper')
    const { managed, calls } = await sessionWithAgent('primary')
    const raw = encodeReference({ kind: 'conversation', id: 'helper', label: '咨询助理', send: true })
    const text = `你和${raw}各自提出标题方案，汇总后保留双方思路。`
    const deliveries: string[] = []
    ;(sm as any).admitMessage = async (id: string) => {
      deliveries.push(id)
      return { outcome: 'started' }
    }
    await sm.sendMessage(managed.id, text, undefined, undefined, {
      badges: [{ type: 'context', rawText: raw } as any],
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.message).toBe('你和@咨询助理各自提出标题方案，汇总后保留双方思路。')
    expect(calls[0]!.options?.turnContext).toContain('"sessionId":"helper"')
    expect(calls[0]!.options?.turnContext).not.toContain('Only report')
    expect(deliveries).toEqual([])
  })

  it('a tool-selected collaborator can reply while the primary works, without a host-written summary', async () => {
    const { managed: parent } = await sessionWithAgent('primary')
    const { managed: other } = await sessionWithAgent('helper')
    const host = sm as any
    const raw = encodeReference({ kind: 'conversation', id: other.id, label: '项目助理' })
    const answers: string[] = []
    const requests: string[] = []
    let finish!: () => void
    const done = new Promise<void>((resolve) => {
      finish = resolve
    })
    const original = await host.getOrCreateAgent()
    host.getOrCreateAgent = async (current: typeof parent) => ({
      ...original,
      chat: async function* (message: string) {
        requests.push(message)
        const send = (id: string, body: string) =>
          handleSendAgentMessage(
            {
              sessionId: current.id,
              sendAgentMessage: (to, text) => host.deliverAgentMessage(current, to, text),
            },
            { sessionId: id, message: body },
          )
        if (current.id === other.id) {
          expect(current.replyTargets?.has(parent.id)).toBe(true)
          expect(message).toContain('请独立提出一个标题')
          expect(message).not.toContain('一起分析')
          await send(parent.id, '助理方案乙')
        } else if (message.includes('一起分析')) {
          await send(other.id, '请独立提出一个标题')
          answers.push('主方案甲')
        } else {
          expect(message).toContain('助理方案乙')
          answers.push('助理方案乙')
          finish()
        }
        yield { type: 'complete' }
      },
    })
    await sm.sendMessage(
      parent.id,
      `你和${raw}一起分析，分别提出标题，保留各自方案。`,
      undefined,
      undefined,
      { badges: [{ type: 'context', rawText: raw } as any] },
    )
    await done
    expect(answers).toEqual(['主方案甲', '助理方案乙'])
    expect(requests).toHaveLength(3)
    expect(requests[2]).not.toContain('勿再次派遣')
    await new Promise((resolve) => setTimeout(resolve, 50))
  })

  it('forwards annotation source ranges only on the matching turn, outside the chat bubble',async()=>{
    const {managed,calls}=await sessionWithAgent('reader')
    await sm.sendMessage(managed.id,'改第二个你好',undefined,undefined,{annotationContext:'[{"path":"example.md","range":"3:6–3:8"}]'})
    expect(calls[0]?.message).toBe('改第二个你好')
    expect(calls[0]?.options?.turnContext).toContain('3:6–3:8')
    await sm.sendMessage(managed.id,'下一条')
    expect(calls[1]?.options?.turnContext).toBeUndefined()
  })

  it('gives a /compact turn no turn context', async () => {
    const { managed, calls } = await sessionWithAgent('interrupted-compact')
    managed.wasInterrupted = true
    await sm.sendMessage(managed.id, '/compact')
    expect(calls[0]).toEqual({ message: '/compact', options: undefined })
  })
})
