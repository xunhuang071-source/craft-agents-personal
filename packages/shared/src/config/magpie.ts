import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CONFIG_DIR } from './paths.ts'
import type { LlmConnection } from './llm-connections.ts'
import type { ModelDefinition } from './models.ts'

// Magpie owns config.json. Overlay the catalog at read time without rewriting that file.
export function magpieEndpoint(c: LlmConnection) {
  if (c.slug !== 'magpie' || c.providerType !== 'pi_compat' || c.authType !== 'none' || !c.baseUrl) return
  try {
    const u = new URL(c.baseUrl)
    if (
      u.protocol === 'http:' &&
      ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      /^\/agent\/craft-agents\/v1\/?$/.test(u.pathname)
    )
      return u.href.replace(/\/$/, '') + '/models'
  } catch {
    /* incomplete user config */
  }
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const strings = (a: unknown): string[] => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : [])
export function parseCatalog(value: unknown): ModelDefinition[] {
  if (!Array.isArray(value) || value.length > 4096) return []
  const rows = new Map<string, ModelDefinition>()
  for (const m of value) {
    if (!m || typeof m.id !== 'string' || !m.id.trim() || m.id.length > 512 || rows.has(m.id)) return []
    const endpoints = strings(m.native_endpoints)
    const api = endpoints.includes('/v1/responses')
      ? 'openai-responses'
      : endpoints.includes('/v1/messages')
        ? 'anthropic-messages'
        : 'openai-completions'
    const name = [m.display_name, m.name, m.id].find((n) => typeof n === 'string' && n.trim())
    const levels = [
      ...new Set(
        strings(m.reasoning_levels ?? m.supported_reasoning_levels)
          .map((x) => (x === 'none' ? 'off' : x))
          .filter((x) => ['off', 'low', 'medium', 'high', 'xhigh', 'max'].includes(x)),
      ),
    ]
    rows.set(m.id, {
      id: m.id,
      name,
      shortName: name,
      description: '',
      provider: 'pi',
      contextWindow: [m.context_window, m.context_length, m.max_input_tokens].find(positive) ?? 131072,
      ...(positive(m.max_output_tokens) ? { maxOutputTokens: m.max_output_tokens } : {}),
      supportsImages: strings(m.modalities?.input).includes('image'),
      supportsThinking: m.reasoning !== false && (m.reasoning === true || levels.some((x) => x !== 'off')),
      ...(levels.length ? { thinkingLevels: levels, thinkingAlwaysOn: !levels.includes('off') } : {}),
      magpie: {
        api,
        toolCall: m.tool_call !== false,
        inputs: strings(m.modalities?.input),
        parameters: strings(m.supported_parameters),
        levels,
      },
    })
  }
  return [...rows.values()]
}

export class MagpieCatalog {
  private cache?: { url: string; models: ModelDefinition[] }
  private pending?: { url: string; request: Promise<boolean> }
  private next = 0
  private loaded = false
  constructor(private file = join(CONFIG_DIR, 'magpie-models-v1.json')) {}
  apply(c: LlmConnection): LlmConnection {
    const url = magpieEndpoint(c)
    if (!url) return c
    if (!this.loaded) {
      this.loaded = true
      try {
        const saved = JSON.parse(readFileSync(this.file, 'utf8'))
        if (
          saved.url === url &&
          Array.isArray(saved.models) &&
          saved.models.length &&
          saved.models.every(
            (m: ModelDefinition) => typeof m.id === 'string' && m.magpie && Array.isArray(m.magpie.levels),
          )
        )
          this.cache = saved
      } catch {
        /* cold start */
      }
    }
    if (this.cache?.url !== url) return c
    return { ...c, models: this.cache.models }
  }
  // Wait only on a cold start. Never block a warm send on catalog I/O.
  async ready(c: LlmConnection) {
    const url = magpieEndpoint(c)
    if (url && this.cache?.url !== url && this.pending?.url === url) await this.pending.request
  }
  async refresh(c: LlmConnection, force = false): Promise<boolean> {
    const url = magpieEndpoint(c)
    if (!url) return false
    this.apply(c)
    if (this.pending?.url === url) {
      await this.pending.request
      return false
    }
    if (!force && this.cache?.url === url && Date.now() < this.next) return false
    const request = this.load(url)
    this.pending = { url, request }
    try {
      return await request
    } finally {
      if (this.pending?.request === request) this.pending = undefined
    }
  }
  private async load(url: string): Promise<boolean> {
    try {
      const response = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
        credentials: 'omit',
      })
      if (!response.ok) return false
      const models = parseCatalog((await response.json() as { data?: unknown }).data)
      if (!models.length || this.pending?.url !== url) return false
      this.next = Date.now() + 60_000
      const encoded = JSON.stringify({ url, models })
      if (JSON.stringify(this.cache) === encoded) return false
      this.cache = { url, models }
      try {
        const tmp = this.file + '.' + process.pid + '.tmp'
        writeFileSync(tmp, encoded, { mode: 0o600 })
        renameSync(tmp, this.file)
      } catch {
        /* read-only config still supports in-memory refresh */
      }
      return true
    } catch {
      return false
    }
  }
}
export const magpieCatalog = new MagpieCatalog()
