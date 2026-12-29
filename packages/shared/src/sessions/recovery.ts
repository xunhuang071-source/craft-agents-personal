import { existsSync, lstatSync, readFileSync, renameSync, linkSync, readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { debug } from '../utils/debug.ts'

// Hidden files are excluded from session exports. Never unlink the committed file.
export function snapshotPath(file: string) {
  return join(dirname(file), `.pending-${process.pid}-${randomUUID()}.jsonl`)
}

function complete(text: string, id: string): boolean {
  try {
    const [first, ...lines] = text.trimEnd().split('\n')
    const header = JSON.parse(first!)
    return header.id === id && typeof header.workspaceRootPath === 'string' &&
      header.messageCount === lines.length && lines.every(line => {
        const msg = JSON.parse(line)
        return typeof msg.id === 'string' && typeof msg.type === 'string' && typeof msg.content === 'string'
      })
  } catch { return false }
}

export function recoverSnapshot(file: string) {
  const dir = dirname(file)
  if (!existsSync(dir)) return
  try {
    const pending = readdirSync(dir).filter(name => name === 'session.jsonl.tmp' || /^\.pending-\d+-[a-f0-9-]+\.jsonl$/.test(name))
    if (!pending.length) return
    const candidates = pending.flatMap(name => {
      const path = join(dir, name)
      const stat = lstatSync(path)
      if (!stat.isFile()) return []
      if (name.endsWith('.tmp')) {
        if (Date.now() - stat.mtimeMs < 60_000) return []
      } else {
        try { process.kill(Number(name.split('-')[1]), 0); return [] }
        catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ESRCH') return [] }
      }
      return [{ path, time: stat.mtimeMs }]
    }).sort((a,b) => b.time - a.time)
    if (!candidates.length) return
    const id = basename(dir)
    const original = existsSync(file) ? readFileSync(file, 'utf8') : null
    let found = original !== null && complete(original, id)
    const keep = () => join(dir, `.interrupted-${randomUUID()}.jsonl`)
    for (const { path } of candidates) {
      if (!found && complete(readFileSync(path, 'utf8'), id)) {
        if (original === null) linkSync(path, file) // fails closed if another writer won
        else {
          if (readFileSync(file, 'utf8') !== original) return
          linkSync(file, keep())
          renameSync(path, file)
          found = true
          continue
        }
        found = true
      }
      renameSync(path, keep())
    }
  } catch (error) { debug('[sessions] Retaining interrupted write', error) }
}
