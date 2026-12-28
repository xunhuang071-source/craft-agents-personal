import { test, expect } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LlmConnection } from './llm-connections.ts'
import { MagpieCatalog, magpieEndpoint, parseCatalog } from './magpie.ts'
const connection = {
  slug: 'magpie',
  providerType: 'pi_compat',
  authType: 'none',
  defaultModel: 'x',
} as LlmConnection
const sample = {
  id: 'x',
  native_endpoints: ['/v1/chat/completions', '/v1/messages', '/v1/responses'],
  max_output_tokens: 128000,
  context_length: 872000,
  reasoning_levels: ['none', 'high', 'max'],
  modalities: { input: ['image'] },
}
test('endpoint order is independent of catalog order and model name', () => {
  const models = parseCatalog([
    sample,
    { id: 'y', native_endpoints: ['/v1/messages', '/v1/chat/completions'] },
    { id: 'z' },
  ])
  expect(models.map((m) => m.magpie?.api)).toEqual([
    'openai-responses',
    'anthropic-messages',
    'openai-completions',
  ])
  expect(models[0]).toMatchObject({
    maxOutputTokens: 128000,
    contextWindow: 872000,
    thinkingLevels: ['off', 'high', 'max'],
    supportsImages: true,
  })
  expect(parseCatalog([sample, sample])).toEqual([])
})
test('local connection only, no other endpoints', () => {
  for (const baseUrl of [
    'http://example.org/agent/craft-agents/v1',
    'http://localhost/v1',
    'http://localhost/agent/craft-agents/v1?secret=1',
  ])
    expect(magpieEndpoint({ ...connection, baseUrl })).toBeUndefined()
})
test('one refresh shared across windows, offline and restart preserve catalog, never overwrite gateway default', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mg-catalog-')),
    file = join(dir, 'cache.json')
  let hits = 0
  let data = [sample]
  const srv = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req) {
      hits++
      expect(new URL(req.url).pathname).toBe('/agent/craft-agents/v1/models')
      return Response.json({ data })
    },
  })
  try {
    const c = { ...connection, baseUrl: srv.url.origin + '/agent/craft-agents/v1' },
      store = new MagpieCatalog(file)
    expect(await Promise.all([store.refresh(c), store.refresh(c), store.refresh(c)])).toEqual([
      true,
      false,
      false,
    ])
    await store.refresh(c)
    expect(hits).toBe(1)
    expect(await store.refresh(c, true)).toBe(false)
    data = [{ ...sample, id: 'y' }]
    expect(await store.refresh(c, true)).toBe(true)
    expect(store.apply({ ...c, defaultModel: 'y' }).defaultModel).toBe('y')
    expect(c.models).toBeUndefined()
    data = []
    expect(await store.refresh(c, true)).toBe(false)
    expect(new MagpieCatalog(file).apply(c).models).toEqual(parseCatalog([{ ...sample, id: 'y' }]))
    expect(store.apply({ ...c, slug: 'other' }).models).toBeUndefined()
  } finally {
    srv.stop(true)
    rmSync(dir, { recursive: true, force: true })
  }
})
