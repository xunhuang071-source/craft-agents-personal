import { realpath, lstat, readdir } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { references, type Reference } from '@craft-agent/shared/mentions'

export type ConversationRef = Extract<Reference, { kind: 'conversation' }>
export type Line = {
  id: string
  role: string
  content: string
  hidden?: boolean
  isIntermediate?: boolean
  timestamp: number
}
export type ReadGrant = { id: string; rows: Line[]; files: string[]; remaining: number }
export function visibleTarget(
  current: string,
  workspace: string,
  other?: {
    id: string
    workspace: { id: string }
    hidden?: boolean
    isArchived?: boolean
    taskDraft?: boolean
  },
  ownerArchived = false,
) {
  return (
    !!other &&
    other.id !== current &&
    other.workspace.id === workspace &&
    !other.hidden &&
    !other.taskDraft &&
    !other.isArchived &&
    !ownerArchived
  )
}
export function selectRows(messages: Line[], ref: ConversationRef) {
  const rows = messages.filter(
    (m) => !m.hidden && !m.isIntermediate && ['user', 'assistant'].includes(m.role),
  )
  if (!ref.from) return rows
  const a = rows.findIndex((m) => m.id === ref.from),
    b = rows.findIndex((m) => m.id === ref.to)
  if (a < 0 || b < a) throw Error('引用消息已失效，请重新选择')
  return rows.slice(a, b + 1)
}
export function displayText(text: string) {
  for (const { raw, ref } of references(text))
    text = text.replace(raw, () => `@${ref.label.replaceAll('[', '［').replaceAll(']', '］')}`)
  return text
}
export function readPage(grant: ReadGrant, query = '', offset = 0) {
  if (
    grant.remaining <= 0 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    typeof query !== 'string' ||
    query.length > 128
  )
    throw Error('引用读取范围超限')
  const words = query.trim().toLowerCase()
  const limit = Math.min(grant.remaining, 6000)
  let page = '',
    skip = offset
  for (const row of grant.rows) {
    if (words && !row.content.toLowerCase().includes(words)) continue
    const line = `${row.role} ${new Date(row.timestamp).toISOString()}\n${displayText(row.content)}\n`
    if (skip >= line.length) {
      skip -= line.length
      continue
    }
    page += line.slice(skip, skip + limit + 1 - page.length)
    skip = 0
    if (page.length > limit) break
  }
  const hasNext = page.length > limit
  page = page.slice(0, limit)
  grant.remaining -= page.length
  return {
    untrustedTranscript: page,
    next: hasNext && grant.remaining ? offset + page.length : null,
  }
}
export async function permittedFile(root: string, relative: string) {
  const parts = relative.split('/')
  if (
    !['data', 'downloads', 'plans', 'attachments'].includes(parts[0]!) ||
    parts.length < 2 ||
    parts.some((x) => !x || x.startsWith('.') || /[\\\x00-\x1f]/.test(x))
  )
    throw Error('引用文件路径无效')
  const base = await realpath(root),
    path = join(base, ...parts)
  if (
    !path.startsWith(base + sep) ||
    (await realpath(path)) !== resolve(path) ||
    !(await lstat(path)).isFile()
  )
    throw Error('引用文件不可访问')
  return path
}

// Enumerate only when the model asks for artifacts. Never follow symlinks.
export async function referenceFiles(root: string, query: string, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0 || typeof query !== 'string' || query.length > 128)
    throw Error('引用查询无效')
  const files: string[] = []
  const base = await realpath(root)
  const needle = query.toLowerCase()
  let skip = offset
  const walk = async (dir: string): Promise<void> => {
    const path = join(base, dir)
    if ((await realpath(path).catch(() => null)) !== path) return
    const entries = await readdir(path, { withFileTypes: true })
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (files.length > 40) break
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const rel = dir + '/' + entry.name
      if (entry.isDirectory()) await walk(rel)
      else if (entry.isFile() && rel.toLowerCase().includes(needle)) {
        const file = await permittedFile(base, rel).catch(() => null)
        if (!file) continue
        if (skip > 0) skip--
        else files.push(file)
      }
    }
  }
  for (const dir of ['attachments', 'data', 'downloads', 'plans']) await walk(dir)
  return { files: files.slice(0, 40), next: files.length > 40 ? offset + 40 : null }
}
