export type CustomEndpointInput = 'text' | 'image'

/** Custom endpoint protocol — determines which streaming adapter Pi SDK uses. */
export type CustomEndpointApi = 'openai-completions' | 'anthropic-messages'

export interface CustomEndpointModelDefaults {
  supportsImages?: boolean
}

export interface CustomEndpointModelOverrides {
  contextWindow?: number
  supportsImages?: boolean
  supportsThinking?: boolean
  magpie?: { api: CustomEndpointApi | 'openai-responses'; levels: string[] }
  maxTokens?: number
}

export interface CustomEndpointModelEntry extends CustomEndpointModelOverrides {
  id: string
}

export type CustomEndpointModelConfig = string | (CustomEndpointModelOverrides & { id: string })

/** Strip bare model IDs (remove pi/ prefix if present). */
export function stripPiPrefix(id: string): string {
  return id.startsWith('pi/') ? id.slice(3) : id
}

/**
 * Normalize a user-configured custom endpoint model for Pi SDK registration.
 *
 * Keep explicit per-model capability overrides intact. In particular,
 * `supportsImages: false` is meaningful because it can override a global
 * endpoint default of `supportsImages: true` for text-only models.
 */
export function normalizeCustomEndpointModelEntry(model: CustomEndpointModelConfig): CustomEndpointModelEntry {
  if (typeof model === 'string') {
    return { id: stripPiPrefix(model) }
  }

  return {
    id: stripPiPrefix(model.id),
    ...(model.contextWindow !== undefined ? { contextWindow: model.contextWindow } : {}),
    ...(model.supportsImages !== undefined ? { supportsImages: model.supportsImages } : {}),
    ...(model.supportsThinking !== undefined ? { supportsThinking: model.supportsThinking } : {}),
    ...(model.magpie ? { magpie: model.magpie } : {}),
    ...(model.maxTokens !== undefined ? { maxTokens: model.maxTokens } : {}),
  }
}

/**
 * Build a synthetic model definition for a custom endpoint.
 * Uses reasonable defaults for context window and max tokens since we can't
 * query the endpoint for its actual capabilities. Image support must be
 * explicitly enabled either at the connection level or per-model.
 *
 * For `openai-completions` endpoints we set `compat.supportsStore = false` so the
 * pi-ai driver omits the OpenAI-platform-specific `store` param entirely. Third-party
 * OpenAI-compatible gateways gain nothing from `store`, and strict ones reject unknown
 * params with a 400 — which made those connections unusable. See craft-agents-oss#1022.
 */
export function buildCustomEndpointModelDef(
  id: string,
  defaults?: CustomEndpointModelDefaults,
  overrides?: CustomEndpointModelOverrides,
  api?: CustomEndpointApi,
  baseUrl?: string,
) {
  const supportsImages = overrides?.supportsImages ?? defaults?.supportsImages ?? false
  const input: CustomEndpointInput[] = supportsImages ? ['text', 'image'] : ['text']

  return {
    id,
    name: id,
    reasoning: overrides?.supportsThinking ?? false,
    input,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: overrides?.contextWindow ?? 131_072,
    maxTokens: overrides?.maxTokens && Number.isFinite(overrides.maxTokens) && overrides.maxTokens > 0
      ? Math.floor(overrides.maxTokens) : 8_192,
    ...(overrides?.magpie ? gatewayOptions(overrides.magpie, baseUrl) : api === 'openai-completions' ? { compat: { supportsStore: false } } : {}),
  }
}

// Model-level api overrides the connection default in Pi. Its simple adapters
// clamp the declared output cap against the estimated remaining context.
function gatewayOptions({ api, levels }: NonNullable<CustomEndpointModelOverrides['magpie']>, baseUrl?: string) {
  const choices = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
  return {
    api,
    // The Anthropic adapter appends /v1/messages itself.
    ...(api === 'anthropic-messages' && baseUrl ? {baseUrl:baseUrl.replace(/\/v1\/?$/, '')} : {}),
    ...(levels.length ? { thinkingLevelMap: Object.fromEntries(choices.map(level => [level,
      levels.includes(level) ? (level === 'off' ? 'none' : level) : null,
    ])) } : {}),
    compat: api === 'openai-responses'
      ? { sessionAffinityFormat: 'openai' as const, promptCacheKeyMode: 'auto' as const }
      : api === 'anthropic-messages'
        ? { sendSessionAffinityHeaders: true, magpieEvents: true, forceAdaptiveThinking: levels.length > 0 }
        : { sendSessionAffinityHeaders: true, supportsStore: false },
  }
}
