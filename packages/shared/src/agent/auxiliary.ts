import { getModelsForProviderType, type LlmConnection } from '../config/llm-connections.ts'
import { isValidThinkingLevel, type ThinkingLevel } from './thinking-levels.ts'
import type { LLMQueryRequest, LLMQueryResult } from './llm-tool.ts'

export type Target = { connection: string; model: string }
export type AuxiliarySettings = { target?: Target; thinking: ThinkingLevel }

// Keep this list browser-safe. The server resolves the exact model and API from Pi's catalog.
const polishProviders = new Set([
  'openai', 'anthropic', 'google', 'deepseek', 'openrouter', 'xai', 'groq', 'cerebras',
  'minimax', 'minimax-cn', 'moonshotai', 'moonshotai-cn', 'zai', 'zai-coding-cn',
  'qwen-token-plan', 'qwen-token-plan-cn', 'qwen-token-plan-individual', 'qwen-token-plan-individual-cn',
  'kimi-coding', 'together', 'fireworks', 'nvidia', 'huggingface',
])

/** Apply to catalog entries. Credential availability is checked separately. */
export function supportsPromptPolish(c: LlmConnection, model: string): boolean {
  if (typeof model !== 'string' || !model.trim() || c.hiddenFromNewSessions || c.managedProvider) return false
  if (c.baseUrl) {
    try {
      const url = new URL(c.baseUrl)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return false
      // Mirror the server's magpieEndpoint check without importing the filesystem-backed catalog.
      if (c.slug === 'magpie' && (c.providerType !== 'pi_compat' || c.authType !== 'none' ||
        url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        !/^\/agent\/craft-agents\/v1\/?$/.test(url.pathname))) return false
    } catch { return false }
  }
  if (c.providerType === 'pi_compat') {
    if (!c.baseUrl || !['none', 'api_key', 'api_key_with_endpoint'].includes(c.authType)) return false
    if (c.slug === 'magpie') {
      const entry = c.models?.find(m => typeof m !== 'string' && m.id === model)
      if (entry && typeof entry !== 'string' && entry.magpie) {
        if (entry.magpie.inputs?.length && !entry.magpie.inputs.includes('text')) return false
        return ['openai-responses', 'anthropic-messages', 'openai-completions'].includes(entry.magpie.api)
      }
    }
    return c.customEndpoint?.api === 'openai-completions' || c.customEndpoint?.api === 'anthropic-messages'
  }
  if (c.authType !== 'api_key') return false
  return c.providerType === 'anthropic' || (c.providerType === 'pi' && polishProviders.has(c.piAuthProvider ?? ''))
}

export function catalog(connections: LlmConnection[]) {
  return connections.filter(c => c.providerType !== 'antigravity_acp' && !c.hiddenFromNewSessions).flatMap(c => {
    const models = c.models?.length ? c.models : getModelsForProviderType(c.providerType, c.piAuthProvider)
    return models.map(m => ({ connection: c.slug, provider: c.name, model: typeof m === 'string' ? m : m.id }))
  })
}
export function validateSettings(value: AuxiliarySettings, connections: LlmConnection[]): AuxiliarySettings {
  if (!isValidThinkingLevel(value?.thinking)) throw Error('Invalid thinking level')
  if (!value.target) return { thinking: value.thinking }
  const {connection,model} = value.target
  if (!catalog(connections).some(c => c.connection === connection && c.model === model)) throw Error('Unavailable auxiliary model')
  return { target: {connection, model}, thinking: value.thinking }
}
export async function routeAuxiliary(current: Target, settings: AuxiliarySettings, request: LLMQueryRequest,
  execute: (target: Target, level: ThinkingLevel) => Promise<LLMQueryResult>) {
  if (request.connection && !request.model) throw Error('Specify a model with the connection')
  const explicit = !!(request.model || request.connection)
  const target = explicit ? {connection: request.connection || current.connection, model: request.model || current.model} : settings.target ?? current
  const level = request.thinkingLevel ?? settings.thinking
  if (!isValidThinkingLevel(level)) throw Error('Invalid thinking level')
  const call = async (to: Target) => {
    const result = await execute(to,level)
    if (!result.text?.trim()) throw Error('Empty auxiliary response')
    return result
  }
  try { return await call(target) } catch (error) {
    if (explicit || (target.connection === current.connection && target.model === current.model)) throw error
    return call(current)
  }
}
