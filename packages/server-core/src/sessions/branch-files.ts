import { constants } from 'node:fs'
import { copyFile, mkdir, readdir, lstat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { StoredMessage } from '@craft-agent/core/types'

// Copy only files referenced by the retained prefix. A branch must outlive its parent.
export async function inheritBranchFiles(messages: StoredMessage[], source: string, target: string) {
  const serialized = messages.map(message => {
    // A branch inherits the transcript, never a live delivery or its reply grant.
    const { queueContext, isQueued, ...history } = message as StoredMessage & { queueContext?: unknown }
    return JSON.stringify(history)
  })
  const required = new Set(messages.flatMap(m => m.attachments?.map(a => a.storedPath) ?? [])
    .filter(path => path?.startsWith(source + '/attachments/')))
  async function collect(relative: string): Promise<void> {
    const directory = join(source, relative)
    const stat = await lstat(directory).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!stat?.isDirectory()) return
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const name = join(relative, entry.name)
      if (entry.isDirectory()) {
        const prefix = join(source, name) + '/'
        if (serialized.some(text => text.includes(JSON.stringify(prefix).slice(1,-1)) || text.includes(encodeURI(prefix)))) await collect(name)
        continue
      }
      if (!entry.isFile()) continue
      const path = join(source, name)
      const escaped = JSON.stringify(path).slice(1,-1)
      if (!required.has(path) && !serialized.some(text => text.includes(escaped) || text.includes(encodeURI(path)))) continue
      const dest = join(target, name)
      await mkdir(dirname(dest), { recursive: true })
      await copyFile(path, dest, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
      required.delete(path)
    }
  }
  for (const folder of ['attachments', 'data', 'plans', 'long_responses', 'downloads', 'work', 'outputs']) {
    if (serialized.some(text => text.includes(`${source}/${folder}/`) || text.includes(`${encodeURI(source)}/${folder}/`))) await collect(folder)
  }
  if (required.size) throw Error(`Missing branch attachment: ${[...required][0]}`)
  return serialized.map(text => JSON.parse(text.replaceAll(source + '/', target + '/')
    .replaceAll(encodeURI(source) + '/', encodeURI(target) + '/')) as StoredMessage)
}
