import { expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOfflineEnvironment } from './test-fixtures/offline-environment.ts'
const bundle = process.env.CRAFT_PI_TEST_BUNDLE
const run = bundle ? test : test.skip
const protocols = ['openai-responses', 'anthropic-messages', 'openai-completions']
run(
  'packaged mixed gateway uses per-model APIs, emits session keys, decodes adjacent Messages events',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'mg-sse-'))
    mkdirSync(root + '/session')
    const calls: any[] = []
    const gateway = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(req) {
        const body = await req.json()
        const path = new URL(req.url).pathname
        calls.push({
          path,
          body,
          session: req.headers.get('session-id') || req.headers.get('x-session-affinity'),
        })
        if (path != '/v1/messages')
          return Response.json({ error: { message: 'unsupported protocol' } }, { status: 400 })
        const events = [
          {
            type: 'message_start',
            message: {
              type: 'message',
              id: 'm',
              model: 'm1',
              role: 'assistant',
              content: [],
              usage: { input_tokens: 8, output_tokens: 0 },
            },
          },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '测试成功' } },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
          { type: 'message_stop' },
        ]
        const bytes = new TextEncoder().encode(
          events
            .map((e) => `event:${e.type}\ndata:${JSON.stringify(e)}\n`)
            .join(calls.length === 2 ? '' : '\n'),
        )
        return new Response(
          new ReadableStream({
            start(c) {
              for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7))
              c.close()
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      },
    })
    const child = spawn(process.execPath, [bundle!], {
      cwd: root,
      env: createOfflineEnvironment(root),
      stdio: 'pipe',
    })
    const rows: any[] = []
    createInterface({ input: child.stdout }).on('line', (l) => {
      try {
        rows.push(JSON.parse(l))
      } catch {}
    })
    const send = (m: object) => child.stdin.write(JSON.stringify(m) + '\n')
    async function wait(predicate: () => boolean) {
      for (let i = 0; i < 500; i++) {
        if (predicate()) return
        await Bun.sleep(20)
      }
      throw Error('timeout: ' + rows.map((x) => x.type).join(','))
    }
    try {
      const init = {
        type: 'init',
        model: 'm0',
        cwd: root,
        workingDirectory: root,
        thinkingLevel: 'max',
        workspaceRootPath: root,
        workspaceId: 'fixture',
        sessionId: 'fixture',
        sessionPath: root + '/session',
        plansFolderPath: root + '/plans',
        providerType: 'pi_compat',
        authType: 'none',
        baseUrl: gateway.url.origin + '/v1',
        customEndpoint: { api: 'openai-completions' },
        customModels: protocols.map((api, i) => ({
          id: 'm' + i,
          contextWindow: 872000,
          maxTokens: 128000,
          supportsThinking: true,
          magpie: { api, levels: ['low', 'max'] },
        })),
      }
      send(init)
      await wait(() => rows.some((x) => x.type === 'ready'))
      for (const [n, i] of [0, 1, 1, 2].entries()) {
        if (i !== 0) {
          send({ ...init, type: 'update_runtime_config', id: 'c' + n, model: 'm' + i })
          await wait(() => rows.some((x) => x.id === 'c' + n && x.success))
        }
        send({ type: 'prompt', id: 'p' + n, message: 'test', systemPrompt: 'Test.' })
        await wait(() => rows.filter((x) => x.event?.type === 'agent_end').length > n)
      }
      expect(calls.map((c) => c.path)).toEqual([
        '/v1/responses',
        '/v1/messages',
        '/v1/messages',
        '/v1/chat/completions',
      ])
      expect(calls[0].body.reasoning.effort).toBe('max')
      expect(calls[0].body.max_output_tokens).toBe(128000)
      expect(calls[0].session).toBeTruthy()
      expect(calls[0].body.prompt_cache_key).toBe(calls[0].session)
      expect(calls.every((c) => c.session === calls[0].session)).toBe(true)
      expect(calls[1].body.output_config.effort).toBe('max')
      expect(
        rows.filter(
          (x) =>
            x.event?.type === 'message_end' &&
            x.event.message.stopReason === 'stop' &&
            x.event.message.content[0].text === '测试成功',
        ),
      ).toHaveLength(2)
    } finally {
      child.kill()
      gateway.stop(true)
      rmSync(root, { recursive: true, force: true })
    }
  },
  60000,
)
