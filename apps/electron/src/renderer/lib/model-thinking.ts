import { DEFAULT_THINKING_LEVEL, THINKING_LEVELS, type ThinkingLevel } from '@craft-agent/shared/agent/thinking-levels'
import type { ModelDefinition } from '@config/models'
import type { LlmConnectionWithStatus } from '@config/llm-connections'
import type { CreateSessionOptions, WorkspaceSettings } from '../../shared/types'

type Model = Pick<ModelDefinition, 'id' | 'supportsThinking' | 'thinkingLevels' | 'thinkingAlwaysOn'>
type Connection = Pick<LlmConnectionWithStatus, 'slug' | 'defaultModel'> & { models?: (Model | string)[] }

export function nativeLevels(slug: string | undefined, model?: Model | string) {
  const definition = typeof model === 'string' ? undefined : model
  if (definition?.supportsThinking === false) return []
  // A Magpie catalog entry without native effort metadata offers no known choices.
  if (slug === 'magpie' && !definition?.thinkingLevels) return []
  return THINKING_LEVELS.filter(({ id }) =>
    (!definition?.thinkingLevels || definition.thinkingLevels.includes(id)) &&
    !(definition?.thinkingAlwaysOn && id === 'off'))
}

export function chatLevels(connection: Connection | null | undefined, modelId: string) {
  if (connection?.slug !== 'magpie') return THINKING_LEVELS
  return nativeLevels(connection.slug, connection.models?.find(m => typeof m !== 'string' && m.id === modelId))
}

export function rememberLevel(scope: 'chat' | 'mention', id: string, level: string) {
  try {
    localStorage.setItem(`craft.${scope}.level.${id}`, level)
  } catch { /* Local storage may be unavailable. */ }
}

export function preferredLevel<T extends string>(
  scope: 'chat' | 'mention',
  id: string,
  levels: readonly T[] | undefined,
  fallback?: ThinkingLevel,
): T | undefined {
  if (!levels?.length) return undefined
  let saved: string | null = null
  try {
    saved = localStorage.getItem(`craft.${scope}.level.${id}`)
  } catch { /* Use the supported default. */ }
  return levels.find(level => level === saved) ?? levels.find(level => level === fallback)
    ?? levels.find(level => level === DEFAULT_THINKING_LEVEL) ?? levels[0]
}

export function restoreChatLevel(connection: Connection | undefined, model: string, fallback?: ThinkingLevel) {
  if (connection?.slug !== 'magpie') return undefined
  return preferredLevel('chat', JSON.stringify([connection.slug, model]), chatLevels(connection, model).map(l => l.id), fallback)
}

export function switchedChatLevel(
  connection: Connection | undefined,
  model: string,
  previousSlug: string | undefined,
  previousModel: string,
) {
  if (connection?.slug === previousSlug && model === previousModel) return undefined
  return restoreChatLevel(connection, model)
}

export function newChatOptions(
  options: CreateSessionOptions | undefined,
  connection: Connection | undefined,
  defaults: WorkspaceSettings | null,
) {
  if (options?.thinkingLevel || options?.branchFromSessionId || options?.parentSessionId ||
      options?.hidden || options?.taskSlug || options?.systemPromptPreset === 'mini') return options
  // Magpie resolves an omitted model from the connection, even with a workspace model.
  const requested = options?.model
  const model = !requested || requested === 'default' ? connection?.defaultModel : requested
  if (!model || model === 'fast') return options
  const thinkingLevel = restoreChatLevel(connection, model, defaults?.thinkingLevel)
  return thinkingLevel ? { ...options, thinkingLevel } : options
}
