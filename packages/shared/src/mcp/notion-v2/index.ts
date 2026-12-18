import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { HttpMcpClientConfig, PoolClient, PoolRequestOptions } from '../client.ts'

const options = (o?: PoolRequestOptions) => ({ signal: o?.signal, timeout: o?.timeoutMs })
// The SDK negotiates server/discover and falls back to initialize only during connection.
// No application-level write retries. Headers are owned by the current session.
export function notionTransport(config: HttpMcpClientConfig): PoolClient & { catalogExpired: () => boolean } {
  const client = new Client(
    { name: 'craft-agent', version: '1.0.0' },
    { versionNegotiation: { mode: 'auto' } },
  )
  const transport = new StreamableHTTPClientTransport(new URL(config.url), {
    requestInit: { headers: config.headers },
  })
  let connection: Promise<void> | undefined
  let expires = 0
  return {
    catalogExpired: () => Date.now() >= expires,
    async listTools() {
      try {
        await (connection ??= client.connect(transport))
        const result = await client.listTools()
        expires = Date.now() + (typeof result.ttlMs === 'number' ? Math.max(0, result.ttlMs) : 300000)
        return result.tools as Awaited<ReturnType<PoolClient['listTools']>>
      } catch (error) {
        await client.close().catch(() => {})
        throw error
      }
    },
    callTool: (name, args, o) => client.callTool({ name, arguments: args }, options(o)),
    close: () => client.close(),
    getInstructions: () => client.getInstructions(),
    getServerCapabilities: () =>
      client.getServerCapabilities() as ReturnType<NonNullable<PoolClient['getServerCapabilities']>>,
    listResources: (cursor, o) => client.listResources({ cursor }, options(o)),
    listResourceTemplates: (cursor, o) => client.listResourceTemplates({ cursor }, options(o)),
    listPrompts: (cursor, o) => client.listPrompts({ cursor }, options(o)),
    readResource: (uri, o) => client.readResource({ uri }, options(o)),
    getPrompt: (name, args, o) => client.getPrompt({ name, arguments: args }, options(o)),
  }
}
