import { expect, test } from 'bun:test';
import type { McpClientPool } from './mcp-pool.ts';
import { McpPoolServer } from './pool-server.ts';

test('authenticates separate requests and refuses a disabled tool before the pool runs it', async () => {
  let enabled = true;
  let calls = 0;
  const pool = {
    getProxyToolDefs: () => enabled
      ? [{ name: 'mcp__fixture__get', description: 'Fixture', inputSchema: { type: 'object' } }]
      : [],
    callTool: async () => {
      calls++;
      return { content: 'fixture', isError: false };
    },
  } as unknown as McpClientPool;
  const server = new McpPoolServer(pool, { token: 'fixture-token', authorizeTool: async () => enabled });
  const url = await server.start();
  let id = 0;
  const request = (method: string, params: Record<string, unknown> = {}, token = 'fixture-token') => fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
  });
  try {
    expect((await request('tools/list', {}, 'wrong-token')).status).toBe(401);
    expect((await request('initialize', {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' },
    })).status).toBe(200);
    const tools = await (await request('tools/list')).json();
    expect(tools.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['fixture__get']);
    const input = { name: 'fixture__get', arguments: {} };
    const result = await (await request('tools/call', input)).json();
    expect(result.result.content[0].text).toBe('fixture');
    enabled = false;
    const disabled = await (await request('tools/call', input)).json();
    expect(disabled.result.isError).toBe(true);
    expect(calls).toBe(1);
  } finally {
    await server.stop();
  }
});
