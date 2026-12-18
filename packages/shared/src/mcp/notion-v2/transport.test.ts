import { test, expect } from 'bun:test'
import { notionTransport } from './index.ts'
for (const modern of [true, false])
  test(`Notion protocol ${modern ? '2026' : '2025 fallback'} lists once and invokes once`, async () => {
    const methods: string[] = []
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(req) {
        if (req.method !== 'POST') return new Response(null, { status: 405 })
        const { method, id } = (await req.json()) as any
        methods.push(method)
        if (id === undefined) return new Response(null, { status: 202 })
        const capabilities = { tools: {} },
          serverInfo = { name: 'fixture', version: '1' }
        if (method === 'server/discover' && !modern)
          return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } })
        const result =
          method === 'server/discover'
            ? {
                supportedVersions: ['2026-07-28'],
                capabilities,
                _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
              }
            : method === 'initialize'
              ? { protocolVersion: '2025-11-25', capabilities, serverInfo }
              : method === 'tools/list'
                ? {
                    ttlMs: 60000,
                    cacheScope: 'private',
                    tools: [{ name: 'fixture', inputSchema: { type: 'object' } }],
                  }
                : { content: [{ type: 'text', text: 'OK' }] }
        return Response.json({
          jsonrpc: '2.0',
          id,
          result: modern && method !== 'server/discover' ? { ...result, resultType: 'complete' } : result,
        })
      },
    })
    const c = notionTransport({ transport: 'http', url: server.url.href })
    try {
      expect((await c.listTools()).length).toBe(1)
      await c.callTool('fixture', {})
      expect(methods.filter((x) => x === 'tools/list')).toHaveLength(1)
      expect(methods.filter((x) => x === 'tools/call')).toHaveLength(1)
      expect(methods.includes('initialize')).toBe(!modern)
    } finally {
      await c.close()
      server.stop(true)
    }
  }, 12000)
