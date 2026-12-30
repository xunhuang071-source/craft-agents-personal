import { open, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const IDLE_MS = 60 * 60_000
const KEEP_RECENT = 2

// PiAgent.isProcessing covers chat only. The pinned adapter also owns requests
// between turns, which disposeForRestart would reject. Read these guards only.
const pendingRequests = ['pendingPermissions', 'pendingToolExecutions', 'pendingMiniCompletions',
  'pendingLlmQueries', 'pendingEnsureSessionReady', 'pendingCompactions', 'pendingAutoCompactionToggles',
  'pendingRuntimeConfigUpdates']
export function hasPendingPiWork(agent: object) {
  return !!Reflect.get(agent, 'startup') || !!Reflect.get(agent, 'agentRunActive') ||
    pendingRequests.some(key => Reflect.get(agent, key)?.size > 0)
}

// Only track successful Pi constructions, never walk or hydrate cold sessions.
export class IdlePiRuntimes {
  private readonly activity = new Map<string, number>()
  private timer?: ReturnType<typeof setInterval>
  private sweeping = false
  private closed = false

  constructor(private readonly release: (id: string, stillIdle: () => boolean) => Promise<void>) {}

  track(id: string) {
    if (this.closed) return
    this.activity.delete(id)
    this.activity.set(id, Date.now())
    if (!this.timer && this.activity.size > KEEP_RECENT) {
      this.timer = setInterval(() => void this.sweep(), 5 * 60_000)
      this.timer.unref?.()
    }
  }

  touch(id?: string) {
    if (id && this.activity.has(id)) this.track(id)
  }

  forget(id: string) {
    this.activity.delete(id)
    if (this.activity.size <= KEEP_RECENT) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  close() {
    this.closed = true
    this.activity.clear()
    clearInterval(this.timer)
    this.timer = undefined
  }

  async sweep(now = Date.now()) {
    if (this.sweeping || this.closed) return
    this.sweeping = true
    try {
      const cutoff = now - IDLE_MS
      for (const [id, at] of [...this.activity].slice(0, -KEEP_RECENT)) {
        // While checking disk, a view, send or replacement may have changed the order.
        const stillIdle = () => this.activity.get(id) === at && at <= cutoff &&
          ![...this.activity.keys()].slice(-KEEP_RECENT).includes(id)
        if (!stillIdle()) continue
        try { await this.release(id, stillIdle) } catch { /* Uncertain state: keep it until a later sweep. */ }
      }
    } finally { this.sweeping = false }
  }
}

// No full transcript loads. A missing, ambiguous, truncated or unusually large
// final record means we cannot verify a resume and must retain the live engine.
async function readEnds(path: string) {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const length = Math.min(size, 128 * 1024)
    const tail = Buffer.alloc(length)
    if ((await file.read(tail, 0, length, size - length)).bytesRead !== length || tail.at(-1) !== 10) return
    const split = tail.lastIndexOf(10, length - 2)
    if (split < 0) return
    const head = size === length ? tail : Buffer.alloc(8192)
    if (head !== tail) await file.read(head, 0, head.length, 0)
    const newline = head.indexOf(10)
    if (newline < 1) return
    return { header: JSON.parse(head.toString('utf8', 0, newline)), last: JSON.parse(tail.toString('utf8', split + 1)) }
  } finally { await file.close() }
}

export async function canResumePi(dir: string, cwd: string, id: string, sdkId: string, finalId: string, text: string) {
  // continueRecent chooses by cwd and mtime, not by the saved SDK id. Do not
  // guess which history will win when more than one transcript exists.
  const piDir = join(dir, '.pi-sessions')
  const files = (await readdir(piDir, { withFileTypes: true })).filter(f => f.name.endsWith('.jsonl'))
  if (files.length !== 1 || !files[0].isFile()) return false
  const pi = await readEnds(join(piDir, files[0].name))
  const expectedCwd = cwd === '~' || cwd.startsWith('~/') ? join(homedir(), cwd.slice(2)) : cwd
  if (!pi || pi.header.type !== 'session' || pi.header.id !== sdkId || !pi.header.cwd ||
      resolve(pi.header.cwd) !== resolve(expectedCwd) || pi.last.type !== 'message' ||
      pi.last.message?.role !== 'assistant' || pi.last.message.stopReason !== 'stop') return false
  const content = pi.last.message.content
  const answer = Array.isArray(content) ? content.filter(block => block.type === 'text').map(block => block.text).join('') : content
  if (!text || answer !== text) return false
  const craft = await readEnds(join(dir, 'session.jsonl'))
  return !!craft && craft.header.id === id && craft.header.sdkSessionId === sdkId &&
    craft.header.lastFinalMessageId === finalId && craft.last.id === finalId && craft.last.type === 'assistant'
}
