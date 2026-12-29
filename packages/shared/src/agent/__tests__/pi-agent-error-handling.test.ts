import { describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PiAgent } from '../pi-agent.ts'
import type { BackendConfig } from '../backend/types.ts'
import { AbortReason } from '../core/session-lifecycle.ts'

function createConfig(): BackendConfig {
  return {
    provider: 'pi',
    workspace: {
      id: 'ws-test',
      name: 'Test Workspace',
      rootPath: '/tmp/craft-agent-test',
    } as any,
    session: {
      id: 'session-test',
      workspaceRootPath: '/tmp/craft-agent-test',
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    } as any,
    isHeadless: true,
  }
}

describe('PiAgent subprocess error handling', () => {
  it('starts one real child, reuses it, and survives reconnect and exit before ready', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pi-startup-'))
    const script = join(dir, 'child.mjs')
    const starts = join(dir, 'starts')
    writeFileSync(script, `
      import { appendFileSync } from 'node:fs'
      import { createInterface } from 'node:readline'
      appendFileSync(${JSON.stringify(starts)}, 'x')
      for await (const line of createInterface({input:process.stdin})) {
        const { type, id } = JSON.parse(line)
        if (type === 'init') console.log(JSON.stringify({type:'ready',sessionId:'sdk-id'}))
        if (type === 'set_auto_compaction') console.log(JSON.stringify({type:'set_auto_compaction_result',id,success:true,enabled:true}))
        if (type === 'shutdown') break
      }
    `)
    const agent = new PiAgent({ ...createConfig(), runtime: { paths: { piServer: script, node: process.execPath } } }) as any
    agent.resolvedCwd = () => dir
    agent.getPiAuth = async () => ({ provider: 'test' })
    try {
      await Promise.all(Array.from({ length: 8 }, () => agent.ensureSubprocess()))
      await agent.ensureSubprocess()
      expect(readFileSync(starts, 'utf8')).toBe('x')
      expect(agent.getSessionId()).toBe('sdk-id')
      await agent.reconnect()
      await agent.ensureSubprocess()
      expect(readFileSync(starts, 'utf8')).toBe('xx')
      expect(agent.pendingAutoCompactionToggles.size).toBe(0)
      await agent.reconnect()
      writeFileSync(script, 'process.stdin.once("data", () => process.exit(1))')
      await expect(agent.ensureSubprocess()).rejects.toThrow('stopped during startup')
      expect(agent.getSessionId()).toBe('sdk-id')
      expect(agent.startup).toBeNull()
    } finally {
      agent.destroy()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('shares startup across concurrent requests and allows a fresh attempt after failure', async () => {
    const agent = new PiAgent(createConfig()) as any
    let starts = 0
    let reject!: (error: Error) => void
    const gate = new Promise<void>((_, fail) => { reject = fail })
    agent.spawnSubprocess = async () => { if (++starts === 1) await gate }
    try {
      const attempts = Promise.allSettled(Array.from({ length: 8 }, () => agent.ensureSubprocess()))
      await new Promise<void>(resolve => setImmediate(resolve))
      reject(Error('credentials unavailable'))
      expect((await attempts).every(result => result.status === 'rejected')).toBe(true)
      expect(starts).toBe(1)
      await agent.ensureSubprocess()
      expect(starts).toBe(2)
    } finally { agent.destroy() }
  })

  it('cannot spawn after destruction while credentials are still resolving', async () => {
    const agent = new PiAgent({ ...createConfig(), runtime: { paths: { piServer: 'unused' } } }) as any
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    agent.getPiAuth = async () => { await held; return { provider: 'test' } }
    const pending = agent.ensureSubprocess()
    await new Promise<void>(resolve => setImmediate(resolve))
    agent.destroy()
    release()
    await expect(pending).rejects.toThrow('startup cancelled')
    expect(agent.subprocess).toBeNull()
  })

  it('rejects retired OpenAI OAuth before starting the subprocess or loading credentials', async () => {
    for (const piAuthProvider of ['openai', 'openai-codex']) {
      const agent = new PiAgent({ ...createConfig(), authType: 'oauth', runtime: { piAuthProvider } })
      try {
        await expect((agent as any).spawnSubprocess()).rejects.toThrow('This connection is no longer supported')
      } finally {
        agent.destroy()
      }
    }
  })

  it('maps raw HTML subprocess errors to typed proxy_error events', () => {
    const agent = new PiAgent(createConfig())

    const enqueued: any[] = []
    ;(agent as any).eventQueue.enqueue = (event: any) => {
      enqueued.push(event)
    }

    ;(agent as any).handleLine(JSON.stringify({
      type: 'error',
      message: '<html><head><title>400 Bad Request</title></head><body><center><h1>400 Bad Request</h1></center><hr><center>cloudflare</center></body></html>',
    }))

    expect(enqueued).toHaveLength(1)
    expect(enqueued[0].type).toBe('typed_error')
    expect(enqueued[0].error.code).toBe('proxy_error')
    expect(enqueued[0].error.message.toLowerCase()).not.toContain('<html')

    agent.destroy()
  })

  it('does not enqueue chat errors for mini_completion_error messages', () => {
    const agent = new PiAgent(createConfig())

    const enqueued: any[] = []
    ;(agent as any).eventQueue.enqueue = (event: any) => {
      enqueued.push(event)
    }

    let rejectedMessage = ''
    ;(agent as any).pendingMiniCompletions.set('mini-1', {
      resolve: () => {},
      reject: (error: Error) => {
        rejectedMessage = error.message
      },
    })

    ;(agent as any).handleLine(JSON.stringify({
      type: 'error',
      code: 'mini_completion_error',
      message: '<html><head><title>400 Bad Request</title></head><body><center><h1>400 Bad Request</h1></center><hr><center>cloudflare</center></body></html>',
    }))

    expect(enqueued).toHaveLength(0)
    expect((agent as any).pendingMiniCompletions.size).toBe(0)
    expect(rejectedMessage).toContain('400 Bad Request')

    agent.destroy()
  })

  it('suppresses only identical consecutive subprocess errors', () => {
    const agent = new PiAgent(createConfig())

    const enqueued: any[] = []
    ;(agent as any).eventQueue.enqueue = (event: any) => {
      enqueued.push(event)
    }

    for (let i = 0; i < 4; i++) {
      ;(agent as any).handleLine(JSON.stringify({
        type: 'error',
        message: 'EFAULT: broken pipe',
      }))
    }

    expect(enqueued).toHaveLength(3)
    expect(enqueued.every((event) => event.type === 'error' || event.type === 'typed_error')).toBe(true)

    agent.destroy()
  })

  it('resets repeated subprocess error suppression after non-error traffic', () => {
    const agent = new PiAgent(createConfig())

    const enqueued: any[] = []
    ;(agent as any).eventQueue.enqueue = (event: any) => {
      enqueued.push(event)
    }

    for (let i = 0; i < 3; i++) {
      ;(agent as any).handleLine(JSON.stringify({
        type: 'error',
        message: 'EFAULT: broken pipe',
      }))
    }

    ;(agent as any).handleLine(JSON.stringify({
      type: 'event',
      event: { type: 'agent_message_delta', delta: 'ok' },
    }))

    ;(agent as any).handleLine(JSON.stringify({
      type: 'error',
      message: 'EFAULT: broken pipe',
    }))

    expect(enqueued.filter((event) => event.type === 'error' || event.type === 'typed_error')).toHaveLength(4)

    agent.destroy()
  })
})

describe('PiAgent recovery state on abort', () => {
  it('forceAbort clears a held auto-retry so the next turn starts clean', () => {
    const agent = new PiAgent(createConfig())
    const adapter = (agent as any).adapter

    // Transient error + agent_end { willRetry: true } → adapter holds the turn open.
    ;[...adapter.adaptEvent({
      type: 'message_end',
      message: { role: 'assistant', stopReason: 'error', errorMessage: 'fetch failed' },
    })]
    ;[...adapter.adaptEvent({ type: 'agent_end', messages: [], willRetry: true })]
    expect(adapter.isHoldingTurn).toBe(true)
    expect(adapter.shouldCompleteQueue(true)).toBe(false)

    // The SDK cancels the backoff on abort and emits no further agent_end, so
    // the hold must be dropped here or the next turn's queue never completes.
    agent.forceAbort(AbortReason.UserStop)

    expect(adapter.isHoldingTurn).toBe(false)
    expect(adapter.shouldCompleteQueue(true)).toBe(true)

    agent.destroy()
  })
})
