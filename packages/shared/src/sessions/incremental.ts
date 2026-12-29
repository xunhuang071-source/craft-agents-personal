import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { open, rename, stat, writeFile, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { historyMessage, makeSessionPathPortable } from './jsonl.ts'
import { snapshotPath } from './recovery.ts'
import type { StoredMessage, SessionHeader } from './types.ts'

const run = promisify(execFile)
const clone = (file:string, stage:string) => run('/bin/cp', ['-c', file, stage], {env:{ PATH: '/usr/bin:/bin' }})
const blockSize = 32
const minBytes = 256 * 1024
type Block = { fields: (string | undefined)[]; bytes: number }
type Index = { stamp: string; blocks: Block[]; headerSize: number; length: number; id: string }
const maxIndexedBytes = 32 * 1024 * 1024
async function stamp(path: string) {
  const s = await stat(path, { bigint: true })
  return `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`
}

// Share immutable body strings with the live session, never the mutable message.
// Snapshot nested metadata independently so in-place edits invalidate the block.
function fieldsOf(rows: StoredMessage[]) {
  const fields: (string | undefined)[] = []
  for (const row of rows) {
    const { content, toolResult, ...metadata } = row
    fields.push(content, toolResult, JSON.stringify(metadata))
  }
  return fields
}

// The only durable format remains ordinary JSONL. No journal is needed by old
// builds, exports, watchers or crash recovery.
export class SnapshotWriter {
  private index = new Map<string, Index>()
  constructor(private enabled = process.platform === 'darwin', private cloneFile = clone) {}
  forget(id: string) {
    for (const [file, entry] of this.index) if (entry.id === id) this.index.delete(file)
  }
  async write(file: string, header: SessionHeader, messages: StoredMessage[]) {
    const dir = dirname(file)
    const encode = (row: unknown) => makeSessionPathPortable(JSON.stringify(row), dir)
    const text = encode(header)
    const bytes = Buffer.byteLength(text) + 1
    const old = this.index.get(file)
    const canReuse = old && bytes <= old.headerSize && await stamp(file).catch(() => '') === old.stamp
    if (!old && (!this.enabled || messages.length < blockSize ||
      messages.reduce((n,m) => n + (m.content?.length ?? 0) + (m.toolResult?.length ?? 0), 0) < minBytes / 3)) {
      const snapshot = snapshotPath(file)
      const data = [text, ...messages.map(row => encode(historyMessage(row)))].join('\n') + '\n'
      await writeFile(snapshot, data, {flag:'wx'})
      await rename(snapshot, file)
      return Buffer.byteLength(data)
    }
    const blocks: Block[] = []
    const chunks: string[] = []
    let prefix = 0, changed = !canReuse
    for (let i = 0; i < messages.length; i += blockSize) {
      const rows = messages.slice(i, i + blockSize).map(historyMessage)
      const fields = fieldsOf(rows)
      const previous = old?.blocks[blocks.length]
      if (!changed && previous && previous.fields.length === fields.length && fields.every((f,j) => f === previous.fields[j])) {
        blocks.push(previous)
        prefix += previous.bytes
      } else {
        changed = true
        const chunk = rows.map(encode).join('\n') + '\n'
        chunks.push(chunk)
        blocks.push({fields, bytes: Buffer.byteLength(chunk)})
      }
    }
    const length = blocks.reduce((total, block) => total + block.bytes, 0)
    const large = this.enabled && length >= minBytes
    const headerSize = canReuse ? old.headerSize : large && bytes <= 8192 ? Math.ceil(bytes / 1024) * 1024 : bytes
    const first = text + ' '.repeat(headerSize - bytes) + '\n'
    const tmp = snapshotPath(file)
    let written = 0
    if (prefix && old) {
      // A half-patched clone must never be a recovery candidate.
      const stage = tmp + '.building'
      try {
        await this.cloneFile(file, stage)
        if (await stamp(file) !== old.stamp) throw Error('Session changed during clone')
        const fd = await open(stage, 'r+')
        try {
          await fd.writeFile(first)
          const tail = Buffer.from(chunks.join(''))
          let pos = 0
          while (pos < tail.length) {
            const result = await fd.write(tail, pos, tail.length - pos, headerSize + prefix + pos)
            if (!result.bytesWritten) throw Error('Incomplete session write')
            pos += result.bytesWritten
          }
          await fd.truncate(headerSize + length)
        } finally { await fd.close() }
        await rename(stage, tmp)
        written = headerSize + length - prefix
      } catch (error) {
        await unlink(stage).catch(() => {})
        if (await stamp(file).catch(() => '') !== old.stamp) throw error
        // A volume may not support cloning. Rebuild from the unchanged prefix.
        const source = await open(file, 'r')
        try {
          const buf = Buffer.alloc(prefix)
          if ((await source.read(buf, 0, prefix, headerSize)).bytesRead !== prefix) throw Error('Incomplete session prefix')
          await writeFile(tmp, Buffer.concat([Buffer.from(first), buf, Buffer.from(chunks.join(''))]), {flag:'wx'})
          written = headerSize + length
        } finally { await source.close() }
      }
    } else {
      await writeFile(tmp, first + chunks.join(''), {flag:'wx'})
      written = headerSize + length
    }
    if (canReuse && await stamp(file) !== old.stamp) throw Error('Session changed before publication')
    await rename(tmp, file)
    this.index.delete(file)
    if (large && length <= maxIndexedBytes) {
      let size = length
      for (const entry of this.index.values()) size += entry.length
      for (const [path, entry] of this.index) {
        if (size <= maxIndexedBytes && this.index.size < 8) break
        this.index.delete(path)
        size -= entry.length
      }
      this.index.set(file, { stamp: await stamp(file), headerSize, blocks, length, id:header.id })
    }
    return written
  }
}
