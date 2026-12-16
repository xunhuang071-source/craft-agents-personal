import { getModelsForProviderType, type LlmConnection } from '../config/llm-connections.ts'
import { isValidThinkingLevel, type ThinkingLevel } from './thinking-levels.ts'
import type { LLMQueryRequest, LLMQueryResult } from './llm-tool.ts'

export type Target = { connection: string; model: string }
export type AuxiliarySettings = { target?: Target; thinking: ThinkingLevel }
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
