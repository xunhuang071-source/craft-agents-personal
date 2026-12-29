import { magpieEndpoint } from '@craft-agent/shared/config'
import { getLlmConnection, loadStoredConfig } from '@craft-agent/shared/config/storage'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, isAbsolute }  from 'node:path'
import { randomUUID } from 'node:crypto'
import { getImageSize } from './image-utils'

function baseUrl() {
  const c = getLlmConnection('magpie')
  const url = c && !c.hiddenFromNewSessions && magpieEndpoint(c)
  if (!url) throw Error('未连接 Magpie')
  return url.replace(/\/models$/, '')
}

const post = async (url: string, body: object, timeout: number) => {
  const res = await fetch(url, { method: 'POST', redirect: 'error', credentials: 'omit',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) })
  if (!res.ok) throw Error(`Magpie HTTP ${res.status}`)
  return res
}

let cache: { url: string; until: number; result: Promise<string[]> } | undefined
export function imageModels(url = baseUrl()) {
  if (cache?.url === url && Date.now() < cache.until) return cache.result
  const result = (async () => {
    const res = await post(url.replace(/\/v1$/, '/mcp/magpie/image'),
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }, 3000)
    const text = await res.text()
    const parsed = JSON.parse(text.split(/\r?\n/).find(s => s.startsWith('data:'))?.slice(5) ?? text)
    const ids: unknown = parsed.result?.tools?.find((t: {name:string}) => t.name === 'generate_image')?.inputSchema?.properties?.model?.enum
    if (!Array.isArray(ids)) throw Error('Magpie 未提供图片模型清单')
    return ids.filter((id): id is string => typeof id === 'string' && /^[\w.-]+\/[\w./:-]+$/.test(id))
  })()
  cache = { url, result, until: Date.now() + 60_000 }
  result.catch(() => { if (cache?.result === result) cache = undefined })
  return result
}

export interface ImageRequest { prompt: string; images?: string[]; size?: string; resolution?: string; model?: string }
export type ImageChoice = { ids: string[]; text: string }
const normalized = (s:string) => s.toLowerCase().replace(/[ _-]/g, '')
export function selectedModel(ids: string[], choice: ImageChoice, requested?: string, preferred?: string) {
  let allowed = choice.ids
  if (!allowed.length) {
    // Only a directive in this user turn can override settings. Mentioning a model
    // in a comparison or in a negative instruction does not select it.
    const directive = choice.text.match(/(?:^|[，。！？,;\s])(?:请|麻烦)?(?:切换到|换成|改用|使用|用|use|switch to)\s*([^，。！？,;\n]+)/iu)?.[1]
    if (directive) {
      const text = normalized(directive)
      const matches = (name:string) => {
        const token = normalized(name)
        return text.startsWith(token) && !/^[a-z0-9.]/.test(text.slice(token.length))
      }
      allowed = ids.filter(id => matches(id) || matches(id.split('/').slice(1).join('/')))
      if (allowed.length > 1) throw Error('有多个匹配的图片模型，请通过 @ 指定')
    }
  }
  const model = allowed.length === 1 ? allowed[0] : allowed.length ? requested : preferred
  if (!model || !ids.includes(model) || (allowed.length && !allowed.includes(model)))
    throw Error('请选择有效的图片模型。可在设置 → AI 设置默认值，或用 @ 指定本次模型')
  if (requested && model !== requested && normalized(requested) !== normalized(model.split('/').slice(1).join('/'))) throw Error('指定图片模型与用户选择不符')
  return model
}

function format(buffer: Buffer) {
  if (buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) return 'png'
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'jpeg'
  if (buffer.toString('ascii',0,4) === 'RIFF' && buffer.toString('ascii',8,12) === 'WEBP') return 'webp'
  throw Error('需要有效的 PNG、JPEG 或 WebP 图片')
}

export async function drawImage(args: ImageRequest, choice: ImageChoice, sessionDir: string,
  validate: (path:string) => Promise<string>, active: () => boolean) {
  const url = baseUrl()
  const model = selectedModel(await imageModels(url), choice, args.model, loadStoredConfig()?.imageModel)
  const images = []
  for (const path of args.images ?? []) {
    const file = await validate(path)
    const local = relative(sessionDir, file)
    if (isAbsolute(local) || !/^(attachments|data|long_responses)\//.test(local))
      throw Error('请将参考图片作为附件添加到当前会话')
    const bytes = await readFile(file)
    images.push(`data:image/${format(bytes)};base64,${bytes.toString('base64')}`)
  }
  if (!active()) throw Error('图片任务已停止')
  const res = await post(`${url}/images/${images.length ? 'edits' : 'generations'}`, {
    model, prompt:args.prompt, size:args.size, resolution:args.resolution, response_format:'b64_json',
    ...(images.length ? {images} : {}),
  }, 600000)
  const data = await res.json() as {data?: {b64_json?:string}[]}
  const encoded = data.data?.[0]?.b64_json
  if (!encoded) throw Error('Magpie 未返回图片数据')
  const bytes = Buffer.from(encoded,'base64')
  const dimensions = await getImageSize(bytes)
  if (!dimensions?.width || !dimensions.height) throw Error('图片解码失败')
  if (!active()) throw Error('图片任务已停止')
  const dir = join(sessionDir,'data','images')
  const path = join(dir,`${new Date().toISOString().slice(0,10)}_${model.split('/').pop()}_${randomUUID()}.${format(bytes)}`)
  await mkdir(dir,{recursive:true})
  await writeFile(path,bytes,{flag:'wx'})
  return JSON.stringify({path, width:dimensions.width, height:dimensions.height, model})
}
