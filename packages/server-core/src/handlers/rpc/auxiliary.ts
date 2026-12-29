import { imageModels } from '../../services/magpie-images'
import { PromptPolisher } from '../../services/prompt-polish'
import { RPC_CHANNELS } from '@craft-agent/shared/protocol'
import { loadStoredConfig, saveConfig, getLlmConnections, getDefaultLlmConnection, getLlmConnection, CONFIG_DIR } from '@craft-agent/shared/config/storage'
import { getCredentialManager } from '@craft-agent/shared/credentials'
import { queryIsolated } from '@craft-agent/shared/agent/backend'
import { validateSettings, type AuxiliarySettings } from '@craft-agent/shared/agent/auxiliary'
import { getWorkspaceOrThrow, buildBackendHostRuntimeContext } from '@craft-agent/server-core/handlers'
import type { RpcServer } from '@craft-agent/server-core/transport'
import type { HandlerDeps } from '../handler-deps'
import { join } from 'node:path'
import { rmSync } from 'node:fs'

export const HANDLED_CHANNELS = Object.values(RPC_CHANNELS.auxiliary)
export async function retireDecisions(root = CONFIG_DIR, credentials = getCredentialManager()) {
  const config = loadStoredConfig()
  if (!config || config.auxiliaryMigration === 1) return
  for (const id of await credentials.list({type:'decision_api_key'})) {
    if (id.type === 'decision_api_key' && !(await credentials.delete(id))) throw Error('Credential cleanup incomplete')
  }
  for (const file of ['decisions.jsonl','decisions.prev.jsonl']) rmSync(join(root,'logs',file),{force:true})
  const latest = loadStoredConfig()
  if (!latest) return
  Reflect.deleteProperty(latest,'decisionLayer')
  latest.auxiliaryMigration = 1
  saveConfig(latest)
}
export function registerAuxiliaryHandlers(server: RpcServer, deps: HandlerDeps) {
  void retireDecisions().catch(() => deps.platform.logger?.warn('Auxiliary migration incomplete; retry on next start'))
  const polisher = new PromptPolisher(getLlmConnections, slug => getCredentialManager().getLlmApiKey(slug))
  server.handle(RPC_CHANNELS.auxiliary.POLISH, async (ctx, id: string, input: string, system: string, settings: AuxiliarySettings) =>
    polisher.polish(ctx.clientId, id, input, system, settings))
  server.handle(RPC_CHANNELS.auxiliary.CANCEL_POLISH, async (ctx, id: string) => polisher.cancel(ctx.clientId, id))
  server.handle(RPC_CHANNELS.auxiliary.IMAGES, async () => ({
    models: await imageModels(), selected: loadStoredConfig()?.imageModel,
  }))
  server.handle(RPC_CHANNELS.auxiliary.SET_IMAGE, async (_ctx, id: string) => {
    if (id !== '' && !(await imageModels()).includes(id)) throw Error('图片模型不可用')
    const config = loadStoredConfig()
    if (!config) throw Error('Missing settings')
    config.imageModel = id || undefined
    saveConfig(config)
  })
  const read = (): AuxiliarySettings => loadStoredConfig()?.auxiliaryModel ?? {thinking:'off'}
  server.handle(RPC_CHANNELS.auxiliary.GET,async () => read())
  server.handle(RPC_CHANNELS.auxiliary.SET,async (_ctx,value: AuxiliarySettings) => {
    const config = loadStoredConfig()
    if (!config) throw Error('Missing settings')
    config.auxiliaryModel=validateSettings(value,getLlmConnections())
    saveConfig(config)
    return config.auxiliaryModel
  })
  server.handle(RPC_CHANNELS.auxiliary.TEST,async (_ctx,workspaceId:string,sessionId?:string) => {
    const workspace=getWorkspaceOrThrow(workspaceId)
    const settings=read()
    const session=!settings.target && sessionId ? await deps.sessionManager.getSession(sessionId) : null
    const connection=session?.llmConnection ?? getDefaultLlmConnection() ?? ''
    const target=settings.target ?? {connection,model:session?.model ?? getLlmConnection(connection)?.defaultModel ?? ''}
    validateSettings({...settings,target},getLlmConnections())
    const start=Date.now()
    const reply=await queryIsolated(target,{prompt:'Reply only OK',thinkingLevel:settings.thinking},workspace,buildBackendHostRuntimeContext(deps.platform))
    if (!reply.text?.trim()) throw Error('Empty response')
    return {model:target.model, ms: Date.now()-start}
  })
}
