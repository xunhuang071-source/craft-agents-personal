import * as fs from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const inbox = '未分类'
const clean = (value: string) =>
  Array.from(
    value
      .normalize('NFC')
      .replace(/[\x00-\x1f/\\:*?"<>|]/g, ' ')
      .trim()
      .replace(/^\.+/, ''),
  )
    .slice(0, 72)
    .join('')
function folder(path: string) {
  if (!fs.existsSync(path)) fs.mkdirSync(path)
  if (!fs.lstatSync(path).isDirectory()) throw Error('Invalid shutter folder')
}
function replace(path: string, data: string) {
  const tmp = path + '.' + randomUUID()
  fs.writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 })
  fs.renameSync(tmp, path)
}
function unique(dir: string, title: string) {
  const stem = clean(title) || '摘录'
  let path = join(dir, stem + '.md'),
    i = 1
  while (fs.existsSync(path)) path = join(dir, `${stem} (${++i}).md`)
  return path
}
type Mark = {
  length: number
  key: string
  mid: string
  start?: number
  end?: number
  quote?: string
  time: number
}
type Meta = {
  sid: string
  source: string
  title: string
  project: string
  projectId: string
  marks: Mark[]
}
type Entry = { meta: Meta; body: string; path: string; group: string }
const cache = new Map<
  string,
  { stamp: string; meta: Meta; offset: number; preview: string }
>()
function save(n: Entry) {
  const { meta, body, path } = n
  const header = JSON.stringify(meta).replaceAll('--', '\\u002d\\u002d')
  replace(
    path,
    `<!-- shutter ${header} -->\n# ${meta.title}\n\n[${meta.source.replace(/[\[\]\\]/g, '\\$&')}](craftagents://allSessions/session/${encodeURIComponent(meta.sid)})\n\n${body}`,
  )
}
export function shutter(root: string, q: any, reveal?: (path: string) => void) {
  const base = join(root, 'shutter')
  if (['list', 'marks'].includes(q.op) && !fs.existsSync(base))
    return { groups: [inbox], notes: [] }
  folder(base)
  folder(join(base, inbox))
  const groups = fs
    .readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name)
  const mapping = join(base, '.projects.json')
  if (fs.existsSync(mapping) && !fs.lstatSync(mapping).isFile())
    throw Error('Invalid mapping')
  const defaults = new Map<string, string>(
    fs.existsSync(mapping) ? JSON.parse(fs.readFileSync(mapping, 'utf8')) : [],
  )
  const update = (from: string, to?: string) => {
    for (const [id, g] of defaults)
      if (g === from) to ? defaults.set(id, to) : defaults.delete(id)
    replace(mapping, JSON.stringify([...defaults]))
  }
  const notes: Entry[] = []
  for (const group of groups) {
    const dir = join(base, group)
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!f.isFile() || !f.name.endsWith('.md')) continue
      const path = join(dir, f.name)
      const stat = fs.statSync(path),
        stamp = `${stat.ino}:${stat.size}:${stat.mtimeMs}`
      let hit = cache.get(path)
      if (!hit || hit.stamp !== stamp) {
        const raw = fs.readFileSync(path, 'utf8')
        const match = raw.match(/^<!-- shutter (.*) -->\n#[^\n]*\n\n[^\n]*\n\n/)
        if (!match) continue
        const meta: Meta = JSON.parse(match[1]!)
        const offset = match[0].length
        hit = {
          stamp,
          meta,
          offset,
          preview: raw.slice(
            offset,
            offset + Math.min(1600, meta.marks[0]?.length ?? 0),
          ),
        }
        cache.set(path, hit)
      }
      const full =
        q.sid === hit.meta.sid && ['capture', 'rename', 'read'].includes(q.op)
      notes.push({
        meta: full ? structuredClone(hit.meta) : hit.meta,
        path,
        group,
        body: full
          ? fs.readFileSync(path, 'utf8').slice(hit.offset)
          : hit.preview,
      })
    }
  }
  if (q.op === 'marks')
    return {
      groups,
      notes: notes.map(({ meta, group }) => ({ meta, group, body: '' })),
    }
  if (q.op === 'list')
    return { groups, notes: notes.map(({ path, ...n }) => n) }
  const name = clean(q.name || '')
  const groupPath = (g: string) => {
    if (!groups.includes(g)) throw Error('Unknown group')
    return join(base, g)
  }
  const move = (n: Entry, g: string) =>
    fs.renameSync(n.path, unique(groupPath(g), n.meta.title))
  if (q.op === 'create' || q.op === 'renameGroup') {
    if (!name || fs.existsSync(join(base, name)))
      throw Error('Invalid or duplicate name')
    if (q.op === 'create') fs.mkdirSync(join(base, name))
    else if (q.group !== inbox) {
      fs.renameSync(groupPath(q.group), join(base, name))
      update(q.group, name)
    }
    return
  }
  if (q.op === 'removeGroup' && q.group !== inbox) {
    const dir = groupPath(q.group)
    for (const n of notes) if (n.group === q.group) move(n, inbox)
    fs.rmdirSync(dir)
    update(q.group)
    return
  }
  let n = notes.find((x) => x.meta.sid === q.sid)
  if (q.op === 'capture') {
    if (!q.sid || !q.mid || typeof q.text !== 'string' || !q.text.trim())
      throw Error('Invalid capture')
    const key = JSON.stringify([q.mid, q.start ?? null, q.end ?? null])
    if (n?.meta.marks.some((m) => m.key === key)) return 'duplicate'
    if (!n) {
      const source = String(q.source || q.sid).replace(/[\r\n]+/g, ' ')
      const mapped = defaults.get(q.projectId)
      const group =
        (mapped && groups.includes(mapped) ? mapped : clean(q.project || '')) ||
        inbox
      if (q.projectId && group !== inbox && mapped !== group) {
        defaults.set(q.projectId, group)
        replace(mapping, JSON.stringify([...defaults]))
      }
      const dir = join(base, group)
      folder(dir)
      n = {
        group,
        path: unique(dir, source),
        body: '',
        meta: {
          source,
          title: source,
          sid: q.sid,
          project: q.project,
          projectId: q.projectId,
          marks: [],
        },
      }
    }
    n.meta.marks.push({
      length: q.text.length,
      key,
      mid: q.mid,
      start: q.start,
      end: q.end,
      quote: q.quote,
      time: Date.now(),
    })
    n.body += (n.body ? '\n\n---\n\n' : '') + q.text
    save(n)
    return 'saved'
  }
  if (!n) throw Error('Missing note')
  if (q.op === 'reveal') {
    if (!reveal || !fs.lstatSync(n.path).isFile()) throw Error('Cannot reveal note')
    return reveal(n.path)
  }
  if (q.op === 'read') return n.body
  if (q.op === 'move' && q.group !== n.group) move(n, q.group)
  if (q.op === 'rename' && name && name !== n.meta.title) {
    const dest = unique(groupPath(n.group), name)
    n.meta.title = name
    save(n)
    fs.renameSync(n.path, dest)
  }
  if (q.op === 'remove') {
    fs.unlinkSync(n.path)
    cache.delete(n.path)
  }
}
