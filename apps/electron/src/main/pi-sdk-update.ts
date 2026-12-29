import { readFile, writeFile } from 'node:fs/promises'
import { gt, valid } from 'semver'
import server from '../../../../packages/pi-agent-server/package.json'
import type { UpdateInfo } from '../shared/types'

const SDK_PACKAGE = '@earendil-works/pi-coding-agent'
export const SDK_VERSION = server.dependencies[SDK_PACKAGE]
const LATEST_URL = 'https://registry.npmjs.org/@earendil-works%2Fpi-coding-agent/latest'
const CACHE_TTL = 24 * 60 * 60 * 1000

function stable(value: unknown): value is string {
  return typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value) && valid(value) === value
}

interface Options {
  currentVersion: string
  cacheFile: string
  request: (url: string, init: RequestInit) => Promise<Response>
  log: (message: string, details: Record<string, unknown>) => void
}

/** Only version metadata crosses the network. The app and SDK are never modified. */
export function createSdkChecker({ currentVersion, cacheFile, request, log }: Options) {
  let info: UpdateInfo = { currentVersion, sdkVersion: SDK_VERSION, latestVersion: null, available: false }
  let pending: Promise<UpdateInfo> | undefined

  function snapshot(latestVersion: string, checkedAt: number): UpdateInfo {
    return { currentVersion, sdkVersion: SDK_VERSION, latestVersion, checkedAt, available: gt(latestVersion, SDK_VERSION) }
  }

  async function readCache() {
    try {
      const cached = JSON.parse(await readFile(cacheFile, 'utf8'))
      if (stable(cached.latestVersion) && Number.isSafeInteger(cached.checkedAt) &&
          cached.checkedAt > 0 && cached.checkedAt <= Date.now()) {
        info = snapshot(cached.latestVersion, cached.checkedAt)
      }
    } catch { /* Missing or unreadable cache. */ }
  }

  let initialized: Promise<void> | undefined
  async function query(manual: boolean): Promise<UpdateInfo> {
    try {
      const response = await request(LATEST_URL, {
        signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store',
        credentials: 'omit', headers: { Accept: 'application/json' },
      })
      if (!response.ok) throw new Error(`npm HTTP ${response.status}`)
      const data = await response.json() as { name?: unknown, version?: unknown }
      if (data?.name !== SDK_PACKAGE || !stable(data.version)) throw new Error('Invalid npm latest metadata')
      info = snapshot(data.version, Date.now())
      log('Pi SDK checked', { manual, installed: SDK_VERSION, latestVersion: data.version })
      try {
        await writeFile(cacheFile, JSON.stringify({ latestVersion: data.version, checkedAt: info.checkedAt }), 'utf8')
      } catch { log('Pi SDK cache write failed', {}) }
    } catch (error) {
      log('Pi SDK check failed', { manual, error: String(error) })
      info = { ...info, error: 'check-failed' }
    }
    return info
  }

  return {
    getInfo: () => ({ ...info }),
    async check(manual: boolean) {
      await (initialized ??= readCache())
      if (pending) return pending
      if (!manual && info.checkedAt && Date.now() - info.checkedAt < CACHE_TTL) {
        log('Pi SDK cache hit', { latestVersion: info.latestVersion, checkedAt: info.checkedAt })
        return info
      }
      pending = query(manual).finally(() => { pending = undefined })
      return pending
    },
  }
}
