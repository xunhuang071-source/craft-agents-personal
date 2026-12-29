import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSdkChecker, SDK_VERSION } from '../pi-sdk-update'
import { PI_CHANGELOG } from '../../shared/pi-sdk-update'
import { RPC_CHANNELS } from '../../shared/types'

const name = '@earendil-works/pi-coding-agent'
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fixture(reply: () => Response = () => Response.json({ name, version: '1.12.0' })) {
  const dir = mkdtempSync(join(tmpdir(), 'sdk-check-'))
  dirs.push(dir)
  const cacheFile = join(dir, 'cache.json')
  const calls: Array<{ url: string, init: RequestInit }> = []
  const create = () => createSdkChecker({
    currentVersion: '0.14.1', cacheFile, log: () => {},
    request: async (url, init) => { calls.push({ url, init }); return reply() },
  })
  return { checker: create(), cacheFile, calls, create }
}

describe('Pi SDK metadata check', () => {
  it('separates the host version from the pinned SDK and never follows an installer URL', async () => {
    const { checker, calls, cacheFile } = fixture(() => Response.json({ name, version: '1.12.0', dist: { tarball: 'https://invalid.example' } }))
    expect(SDK_VERSION).toBe('1.11.0')
    expect(checker.getInfo()).toEqual({ currentVersion: '0.14.1', sdkVersion: '1.11.0', available: false, latestVersion: null })
    expect(await checker.check(true)).toMatchObject({ available: true, latestVersion: '1.12.0' })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe('https://registry.npmjs.org/@earendil-works%2Fpi-coding-agent/latest')
    expect(calls[0]?.init).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' })
    expect(calls[0]?.init.signal).toBeDefined()
    expect(Object.keys(JSON.parse(readFileSync(cacheFile, 'utf8'))).sort()).toEqual(['checkedAt', 'latestVersion'])
    expect(PI_CHANGELOG).toBe('https://github.com/earendil-works/pi/blob/main/packages/coding-agent/CHANGELOG.md')
    expect(RPC_CHANNELS.update).not.toHaveProperty('INSTALL')
    expect(RPC_CHANNELS.update).not.toHaveProperty('DOWNLOAD_PROGRESS')
  })

  for (const version of ['1.11.0', '1.9.9']) {
    it(`does not propose ${version} over the installed SDK`, async () => {
      const { checker } = fixture(() => Response.json({ name, version }))
      expect(await checker.check(true)).toMatchObject({ available: false, latestVersion: version })
    })
  }

  it('uses the successful cache on a new launch but always refreshes on manual checks', async () => {
    const { create, checker, calls } = fixture()
    await checker.check(false)
    await create().check(false)
    expect(calls).toHaveLength(1)
    const next = create()
    await Promise.all([next.check(false), next.check(true), next.check(true)])
    expect(calls).toHaveLength(2)
  })

  it('refreshes expired, corrupt and future-dated caches', async () => {
    const { cacheFile, calls, create } = fixture()
    for (const cached of ['{', ...[Date.now() - 86400000, Date.now() + 60000].map(checkedAt => JSON.stringify({ latestVersion: '1.9.9', checkedAt }))]) {
      writeFileSync(cacheFile, cached)
      expect((await create().check(false)).latestVersion).toBe('1.12.0')
    }
    expect(calls).toHaveLength(3)
  })

  it('preserves the previous successful result on a timeout and clears the error after recovery', async () => {
    let offline = true
    const { checker, cacheFile } = fixture(() => {
      if (offline) throw new Error('timeout')
      return Response.json({ name, version: '1.13.0' })
    })
    const cached = { latestVersion: '1.12.0', checkedAt: 1 }
    writeFileSync(cacheFile, JSON.stringify(cached))
    expect(await checker.check(false)).toMatchObject({ ...cached, error: 'check-failed' })
    expect(JSON.parse(readFileSync(cacheFile, 'utf8'))).toEqual(cached)
    offline = false
    expect((await checker.check(true)).error).toBeUndefined()
    expect(checker.getInfo().latestVersion).toBe('1.13.0')
  })

  it('rejects previews, malformed data, unexpected packages and registry errors', async () => {
    for (const reply of [Response.json({ name, version: '2.0.0-rc.1' }), Response.json({ name, version: 'latest' }),
      Response.json({ name: 'other', version: '2.0.0' }), new Response('{'), new Response(null, { status: 503 })]) {
      const { checker } = fixture(() => reply)
      expect(await checker.check(true)).toMatchObject({ available: false, latestVersion: null, error: 'check-failed' })
    }
  })
})

it('coalesces concurrent launch and menu checks and only opens the changelog on request', () => {
  // Isolate Electron mocks from the rest of the suite.
  const dir = mkdtempSync(join(tmpdir(), 'sdk-dialog-'))
  dirs.push(dir)
  const script = `
    import { mock, expect } from 'bun:test'
    let requests = 0, dialogs = 0, clicks = 0, events = 0
    const links = []
    mock.module('electron', () => ({
      app: { getPath: () => ${JSON.stringify(dir)} },
      net: { fetch: async () => { requests++; return Response.json({ name: '${name}', version: '1.12.0' }) } },
      dialog: { showMessageBox: async () => { dialogs++; return { response: clicks } } },
      shell: { openExternal: async url => links.push(url) },
    }))
    mock.module('./logger', () => ({ autoUpdateLog: { info() {}, warn() {} } }))
    mock.module('@craft-agent/shared/i18n', () => ({ i18n: { t: key => key } }))
    const updater = await import('./auto-update.ts')
    updater.setAutoUpdateEventSink(() => { events++ })
    await Promise.all([updater.checkForUpdatesOnLaunch(), updater.checkForUpdates(), updater.checkForUpdates()])
    expect([requests, dialogs, events, links.length]).toEqual([1, 1, 1, 0])
    expect(updater.getUpdateInfo().manual).toBe(true)
    clicks = 1
    await updater.checkForUpdates()
    expect(links).toEqual(['${PI_CHANGELOG}'])
  `
  const result = Bun.spawnSync([process.execPath, '--eval', script], { cwd: join(import.meta.dir, '..') })
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
})
