import { supportsPromptPolish, validateSettings, type AuxiliarySettings } from '@craft-agent/shared/agent/auxiliary'
import { magpieEndpoint, type LlmConnection } from '@craft-agent/shared/config'
import { clampThinkingLevel, completeSimple, getModels, type Api, type BuiltinProvider, type Model } from '@earendil-works/pi-ai/compat'

// Only these messages can cross RPC. Provider errors can include the full payload and headers.
class PolishError extends Error {}

function resolveModel(connection: LlmConnection, model: string): Model<Api> {
  const id = model.replace(/^pi\//, '')
  if (connection.providerType !== 'pi_compat') {
    const provider = connection.providerType === 'anthropic' ? 'anthropic' : connection.piAuthProvider
    const builtin = getModels(provider as BuiltinProvider).find(m => m.id === id)
    if (!builtin) throw new PolishError('润色模型不在提供商目录中')
    const baseUrl = connection.baseUrl?.trim() || builtin.baseUrl
    return { ...builtin, baseUrl }
  }

  const configured = connection.models?.find(m => typeof m !== 'string' && m.id === model)
  const entry = typeof configured === 'string' ? undefined : configured
  const gateway = connection.slug === 'magpie' ? entry?.magpie : undefined
  if (connection.slug === 'magpie' && !magpieEndpoint(connection)) throw new PolishError('Magpie 连接不可用')
  const api = gateway?.api ?? connection.customEndpoint?.api
  if (!api || !connection.baseUrl) throw new PolishError('润色模型缺少接口配置')
  const levels = gateway?.levels ?? entry?.thinkingLevels ?? []
  const baseUrl = connection.baseUrl.trim().replace(/\/$/, '')
  // Match the Pi custom endpoint adapter. The Messages SDK adds /v1/messages itself.
  return {
    id, name: id, api, provider: 'custom',
    baseUrl: api === 'anthropic-messages' ? baseUrl.replace(/\/v1$/, '') : baseUrl,
    input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: entry?.contextWindow ?? 131072,
    maxTokens: entry?.maxOutputTokens ?? 8192,
    reasoning: entry?.supportsThinking ?? levels.some(level => level !== 'off'),
    thinkingLevelMap: levels.length ? Object.fromEntries(
      ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(level => [
        level, levels.includes(level) ? (level === 'off' ? 'none' : level) : null,
      ]),
    ) : undefined,
    compat: api === 'openai-completions' ? { supportsStore: false }
      : api === 'anthropic-messages' ? { forceAdaptiveThinking: levels.length > 0 } : undefined,
  }
}

export class PromptPolisher {
  private readonly active = new Map<string, AbortController>()

  constructor(
    private readonly connections: () => LlmConnection[],
    private readonly readKey: (slug: string) => Promise<string | null>,
    private readonly timeoutMs = 25_000,
  ) {}

  cancel(clientId: string, id: string) {
    this.active.get(JSON.stringify([clientId, id]))?.abort(new PolishError('已取消润色'))
  }

  async polish(clientId: string, id: string, input: string, system: string, settings: AuxiliarySettings): Promise<string> {
    if (typeof id !== 'string' || !id.trim() || typeof input !== 'string' || !input.trim() || typeof system !== 'string' || !system.trim()) {
      throw new PolishError('润色请求缺少必要信息')
    }
    const key = JSON.stringify([clientId, id])
    if (this.active.has(key)) throw new PolishError('此润色请求正在执行')
    const controller = new AbortController()
    this.active.set(key, controller)
    const { signal } = controller
    const timer = setTimeout(() => controller.abort(new PolishError('润色超时')), this.timeoutMs)
    try {
      // Credential lookup may not accept a signal. Race it too, and check again before sending.
      const aborted = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      return await Promise.race([this.generate(input, system, settings, signal), aborted])
    } catch (error) {
      if (signal.aborted) throw signal.reason
      if (error instanceof PolishError) throw error
      throw new PolishError('润色失败，请检查模型连接')
    } finally {
      clearTimeout(timer)
      this.active.delete(key)
    }
  }

  private async generate(input: string, system: string, settings: AuxiliarySettings, signal: AbortSignal) {
    const connection = this.connections().find(c => c.slug === settings?.target?.connection)
    if (!connection) throw new PolishError('请选择可用的润色模型')
    const { target, thinking } = validateSettings(settings, [connection])
    if (!target || !supportsPromptPolish(connection, target.model)) throw new PolishError('此连接不支持润色')
    const model = resolveModel(connection, target.model)
    const level = clampThinkingLevel(model, thinking)
    const anonymous = connection.authType === 'none'
    // An explicit placeholder prevents the SDK from loading ambient credentials.
    const apiKey = anonymous ? 'unused' : await this.readKey(connection.slug)
    signal.throwIfAborted()
    if (!apiKey?.trim() || apiKey.includes('sk-ant-oat')) throw new PolishError('请检查润色模型的 API 密钥')

    let sent = false
    let httpError: number | undefined
    const singleFetch = async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      signal.throwIfAborted()
      if (sent) throw new PolishError('润色请求已发送')
      sent = true
      const headers = new Headers(init?.headers)
      if (anonymous) {
        headers.delete('authorization')
        headers.delete('x-api-key')
      }
      const response = await fetch(url, { ...init, headers, signal, redirect: 'error', credentials: 'omit' })
      if (!response.ok) {
        httpError = response.status
        await response.body?.cancel()
        throw new PolishError('润色请求失败')
      }
      // The packaged Pi subprocess patches its SSE decoder for adjacent Magpie events.
      // Here only the final text is needed, so restore missing separators before SDK decoding.
      if (connection.slug === 'magpie' && model.api === 'anthropic-messages') {
        const events = (await response.text()).replace(/^(data:[^\r\n]*)\r?\n(?=event:)/gm, '$1\n\n')
        return new Response(events, { headers: { 'Content-Type': 'text/event-stream' } })
      }
      return response
    }
    const reply = await completeSimple(model, {
      systemPrompt: system,
      messages: [{ role: 'user', content: input, timestamp: Date.now() }],
    }, {
      apiKey, signal, fetch: singleFetch as typeof fetch, maxRetries: 0, transport: 'sse',
      cacheRetention: 'none', reasoning: level === 'off' ? undefined : level,
    })
    signal.throwIfAborted()
    if (httpError) throw new PolishError(`润色请求失败 HTTP ${httpError}`)
    if (reply.stopReason !== 'stop') throw new PolishError('润色模型未正常完成')
    const text = reply.content.filter(part => part.type === 'text').map(part => part.text).join('').trim()
    if (!text) throw new PolishError('润色模型未返回文本')
    return text
  }
}
