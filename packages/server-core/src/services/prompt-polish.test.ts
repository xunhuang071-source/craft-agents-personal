import { afterEach, expect, test } from 'bun:test'
import { supportsPromptPolish, type AuxiliarySettings } from '@craft-agent/shared/agent/auxiliary'
import type { LlmConnection } from '@craft-agent/shared/config'
import { parseCatalog } from '../../../shared/src/config/magpie'
import { PromptPolisher } from './prompt-polish'

const system = '只返回润色后的文本'
const input = ' 原始\n内容 '
const answer = '润色结果'
const secret = 'sk-fixture-key'
const settings = (model: string, connection = 'magpie', thinking: AuxiliarySettings['thinking'] = 'off') =>
  ({ target: { connection, model }, thinking })

const cleanups: (() => void)[] = []
afterEach(() => { for (const stop of cleanups.splice(0)) stop() })
function fixture(reply: (path: string, req: Request) => Response | Promise<Response>) {
  const requests: { path: string; headers: Headers; body: Record<string, any> }[] = []
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(req) {
    const path = new URL(req.url).pathname
    requests.push({ path, headers: req.headers, body: await req.json() as Record<string, any> })
    return reply(path, req)
  } })
  cleanups.push(() => server.stop(true))
  const baseUrl = server.url.origin + '/agent/craft-agents/v1'
  const gateway: LlmConnection = {
    slug: 'magpie', name: 'Magpie', providerType: 'pi_compat', authType: 'none', baseUrl, createdAt: 0,
    customEndpoint: { api: 'openai-completions' }, models: parseCatalog([
      { id: 'provider/a', native_endpoints: ['/v1/responses'], reasoning_levels: ['none', 'low', 'high'] },
      { id: 'b', native_endpoints: ['/v1/messages'], reasoning_levels: ['low', 'max'], max_output_tokens: 4096 },
      { id: 'c', native_endpoints: ['/v1/chat/completions'], reasoning_levels: ['none', 'high'] },
    ]),
  }
  const reads: string[] = []
  const polisher = new PromptPolisher(() => [gateway], async slug => { reads.push(slug); return secret })
  return { gateway, polisher, reads, requests, origin: server.url.origin }
}

function events(rows: object[], adjacent = false) {
  const text = rows.map(row => `${'type' in row ? `event: ${row.type}\n` : ''}data: ${JSON.stringify(row)}\n`)
    .join(adjacent ? '' : '\n') + '\n'
  return new Response(text, { headers: { 'Content-Type': 'text/event-stream' } })
}
function chat(content = answer, finish_reason = 'stop') {
  return events([{ id: 'chat', choices: [{ index: 0, delta: { role: 'assistant', content, reasoning_content: 'private' }, finish_reason }] }])
}
function messages(adjacent = true) {
  return events([
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 2, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: answer } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } },
    { type: 'message_stop' },
  ], adjacent)
}
function responses() {
  const part = { type: 'output_text', text: answer, annotations: [] }
  const item = { type: 'message', id: 'm', role: 'assistant', status: 'completed', content: [part] }
  const response = { id: 'r', status: 'completed', output: [item], usage: { input_tokens: 2, output_tokens: 4, total_tokens: 6 } }
  return events([
    { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } },
    { type: 'response.content_part.added', output_index: 0, content_index: 0, item_id: 'm', part: { ...part, text: '' } },
    { type: 'response.output_text.delta', output_index: 0, content_index: 0, item_id: 'm', delta: answer },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response },
  ])
}

test('Magpie uses each native protocol once and only sends the supplied prompts', async () => {
  const { polisher, reads, requests } = fixture(path => path.endsWith('/messages') ? messages()
    : path.endsWith('/responses') ? responses() : chat())
  for (const config of [settings('provider/a'), settings('b'), settings('c', 'magpie', 'high')]) {
    expect(await polisher.polish('client', 'same', input, system, config)).toBe(answer)
  }
  expect(reads).toEqual([])
  expect(requests.map(r => r.path)).toEqual(['responses', 'messages', 'chat/completions'].map(p => `/agent/craft-agents/v1/${p}`))
  for (const { body, headers } of requests) {
    expect(headers.has('authorization') || headers.has('x-api-key')).toBe(false)
    expect(body.tools).toBeUndefined()
    expect(body.prompt_cache_key).toBeUndefined()
    expect(body.previous_response_id).toBeUndefined()
    expect(body.stream).toBe(true)
  }
  const [a, b, c] = requests.map(r => r.body)
  expect(a).toMatchObject({ model: 'provider/a', reasoning: { effort: 'none' }, store: false })
  expect(a.input).toHaveLength(2)
  expect(JSON.stringify(a.input)).toContain(system)
  expect(JSON.stringify(a.input)).toContain(JSON.stringify(input))
  expect(b).toMatchObject({ model: 'b', max_tokens: 4096, output_config: { effort: 'low' } })
  expect(b.system).toEqual([{ type: 'text', text: system }])
  expect(b.messages).toHaveLength(1)
  expect(JSON.stringify(b.messages)).toContain(JSON.stringify(input))
  expect(c).toMatchObject({ model: 'c', reasoning_effort: 'high' })
  expect(c.messages.map((m: { content: string }) => m.content)).toEqual([system, input])
  expect(c.store).toBeUndefined()
})

test('API key connections retain their own endpoint, model and credential', async () => {
  const { origin, requests } = fixture(path => {
    if (path.endsWith('/responses')) return responses()
    if (path.endsWith('/messages')) return messages(false)
    if (path.includes('streamGenerateContent')) return events([{ candidates: [{ content: { role: 'model', parts: [{ text: answer }] }, finishReason: 'STOP' }] }])
    return chat()
  })
  const providers = [
    ['anthropic', 'claude-sonnet-4-6', '/v1/messages'],
    ['openai', 'pi/gpt-5.4-mini', '/v1/responses'],
    ['deepseek', 'pi/deepseek-flash', '/v1/chat/completions'],
    ['google', 'pi/gemini-flash-latest', '/v1/models/gemini-flash-latest:streamGenerateContent'],
    ['custom', 'pi/custom-chat', '/v1/chat/completions'],
  ]
  const connections = providers.map(([slug, model]): LlmConnection => ({
    slug, name: slug, createdAt: 0, baseUrl: slug === 'anthropic' ? origin : origin + '/v1', models: [model],
    ...(slug === 'custom' ? { providerType: 'pi_compat', authType: 'api_key_with_endpoint', customEndpoint: { api: 'openai-completions' } }
      : { providerType: slug === 'anthropic' ? 'anthropic' : 'pi', piAuthProvider: slug, authType: 'api_key' }),
  }))
  const polisher = new PromptPolisher(() => connections, async slug => secret + slug)
  for (const [slug, model, path] of providers) {
    expect(await polisher.polish('client', slug, input, system, settings(model, slug))).toBe(answer)
    const request = requests.at(-1)!
    expect(request.path).toBe(path)
    if (slug === 'google') expect(request.headers.get('x-goog-api-key')).toBe(secret + slug)
    else if (slug === 'anthropic') expect(request.headers.get('x-api-key')).toBe(secret + slug)
    else {
      expect(request.body.model).toBe(model.slice(3))
      expect(request.headers.get('authorization')).toBe(`Bearer ${secret}${slug}`)
    }
  }
  expect(requests).toHaveLength(providers.length)
})

test('unsupported, hidden, stale and malformed selections never reach the network or credential store', async () => {
  const { gateway, polisher, requests, reads } = fixture(() => chat())
  for (const config of [{ thinking: 'off' }, settings('unknown'), settings('c', 'other'), { ...settings('c'), thinking: 'invalid' }]) {
    await expect(polisher.polish('client', 'id', input, system, config as AuxiliarySettings)).rejects.toThrow()
  }
  for (const overrides of [{ hiddenFromNewSessions: true }, { providerType: 'antigravity_acp' }, { authType: 'oauth' },
    { providerType: 'pi', authType: 'api_key', piAuthProvider: 'openai-codex' }, { baseUrl: 'file:///tmp/invalid' }] as Partial<LlmConnection>[]) {
    expect(supportsPromptPolish({ ...gateway, ...overrides }, 'c')).toBe(false)
  }
  gateway.hiddenFromNewSessions = true
  await expect(polisher.polish('client', 'id', input, system, settings('c'))).rejects.toThrow()
  expect(requests).toHaveLength(0)
  expect(reads).toHaveLength(0)
})

test('no retry, fallback, upstream error echo, partial output or blank success', async () => {
  const replies = [new Response(input + secret + system, { status: 503 }), chat(input, 'length'), chat('  ')]
  const { polisher, requests } = fixture(() => replies.shift()!)
  for (const expected of ['润色请求失败 HTTP 503', '润色模型未正常完成', '润色模型未返回文本']) {
    await expect(polisher.polish('client', 'id', input, system, settings('c'))).rejects.toThrow(expected)
  }
  expect(requests).toHaveLength(3)
})

test('cancellation is per client and request, duplicates cannot take ownership, ids can be reused', async () => {
  const started = Promise.withResolvers<void>()
  const released = Promise.withResolvers<Response>()
  const { polisher, requests } = fixture(() => {
    if (requests.length > 1) return chat()
    started.resolve()
    return released.promise
  })
  const run = (client: string, id = 'id') => polisher.polish(client, id, input, system, settings('c'))
  const first = run('a')
  await started.promise
  polisher.cancel('b', 'id')
  await expect(run('a')).rejects.toThrow('正在执行')
  expect(await run('b')).toBe(answer)
  expect(await run('a', 'other')).toBe(answer)
  polisher.cancel('a', 'id')
  await expect(first).rejects.toThrow('已取消润色')
  released.resolve(chat())
  expect(await run('a')).toBe(answer)
  expect(requests).toHaveLength(4)
})

test('manual cancellation and timeout both disconnect the in-flight HTTP request', async () => {
  for (const manual of [true, false]) {
    const started = Promise.withResolvers<void>()
    const disconnected = Promise.withResolvers<void>()
    const { gateway, requests } = fixture(async (_path, req) => {
      req.signal.addEventListener('abort', () => disconnected.resolve(), { once: true })
      started.resolve()
      await disconnected.promise
      return chat()
    })
    const polisher = new PromptPolisher(() => [gateway], async () => null, manual ? 3000 : 250)
    const result = polisher.polish('a', 'id', input, system, settings('c'))
    await started.promise
    if (manual) polisher.cancel('a', 'id')
    await expect(result).rejects.toThrow(manual ? '已取消润色' : '润色超时')
    await disconnected.promise
    expect(requests).toHaveLength(1)
  }
})

test('missing or failing credentials cannot cause a fallback or disclose an internal error', async () => {
  const { gateway, requests } = fixture(() => chat())
  const connection: LlmConnection = { ...gateway, slug: 'local', authType: 'api_key_with_endpoint', models: ['c'] }
  for (const read of [async () => null, async () => { throw Error(input + secret + system) }]) {
    const polisher = new PromptPolisher(() => [connection], read)
    const result = polisher.polish('client', 'id', input, system, settings('c', 'local'))
    await expect(result).rejects.toThrow(/^(请检查润色模型的 API 密钥|润色失败，请检查模型连接)$/)
  }
  expect(requests).toHaveLength(0)
})

test('timeout or cancellation during credential lookup prevents any later send', async () => {
  const { gateway, requests } = fixture(() => chat())
  const connection: LlmConnection = { ...gateway, slug: 'local', authType: 'api_key_with_endpoint', models: ['c'] }
  const lookup = Promise.withResolvers<string>()
  const polisher = new PromptPolisher(() => [connection], () => lookup.promise, 30)
  const run = () => polisher.polish('client', 'id', input, system, settings('c', 'local'))
  const pending = run()
  polisher.cancel('client', 'id')
  await expect(pending).rejects.toThrow('已取消润色')
  await expect(run()).rejects.toThrow('润色超时')
  lookup.resolve(secret)
  await Bun.sleep(10)
  expect(requests).toHaveLength(0)
})
