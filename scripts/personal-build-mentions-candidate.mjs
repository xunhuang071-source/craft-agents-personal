#!/usr/bin/env node
/** Build the mention menu on the accepted personal distribution. */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const [baseArg, outArg, version, baseLock] = process.argv.slice(2)
if (!baseArg || !outArg || !/^wallee-v\d+\.\d+\.\d+-rc\.\d+$/.test(version || '')) throw Error('Usage: node scripts/personal-build-mentions-candidate.mjs VERIFIED_BASE_APP NEW_OUTPUT_DIR NEW_CANDIDATE_VERSION')
const base = fs.realpathSync(baseArg), out = path.resolve(outArg), app = path.join(out, 'Craft Agents.app')
if (fs.existsSync(out) || out.startsWith('/Applications/') || app === base || app.startsWith(base + path.sep) || base.startsWith(app + path.sep)) throw Error('Choose a fresh, non-overlapping candidate directory')
const localWork = /^wallee-v1\.31\.0-rc\.\d+$/.test(version)
const perf = /^wallee-v1\.29\.0-rc\.\d+$/.test(version)
const polish = /^wallee-v1\.30\.0-rc\.\d+$/.test(version)
const current = localWork || polish || perf || /^wallee-v1\.2[78]\.0-rc\.\d+$/.test(version)
const magpie = current || /^wallee-v1\.26\.0-rc\.\d+$/.test(version)
const integrated = magpie || /^wallee-v1\.25\.0-rc\.\d+$/.test(version)
const compactionCandidate = integrated || /^wallee-v1\.23\.1-rc\.\d+$/.test(version)
const focusCandidate = /^wallee-v1\.23\.0-rc\.[123]$/.test(version)
const rendererOnly = focusCandidate || ['wallee-v1.22.0-rc.4', 'wallee-v1.22.0-rc.5', 'wallee-v1.22.0-rc.6'].includes(version)
const rebuildMain = compactionCandidate || !rendererOnly && (!baseLock || (version.startsWith('wallee-v1.22.0-rc.') && Number(version.split('.').at(-1)) >= 3))
const inputVersion = localWork ? 'wallee-v1.30.0' : polish ? 'wallee-v1.29.0-rc.1' : perf ? 'wallee-v1.28.0' : current ? 'wallee-v1.26.0' : magpie ? 'wallee-v1.25.0' : integrated ? 'wallee-v1.23.1-rc.2' : compactionCandidate ? 'wallee-v1.23.0' : version === 'wallee-v1.23.0-rc.3' ? 'wallee-v1.23.0-rc.2' : version === 'wallee-v1.23.0-rc.2' ? 'wallee-v1.23.0-rc.1' : focusCandidate ? 'wallee-v1.22.0' : version === 'wallee-v1.22.0-rc.6' ? 'wallee-v1.22.0-rc.5' : rendererOnly ? 'wallee-v1.22.0-rc.3' : version.startsWith('wallee-v1.22.0-rc.') ? (baseLock ? 'wallee-v1.22.0-rc.1' : 'wallee-v1.21.1') : baseLock && version.startsWith('wallee-v1.21.1-rc.') ? 'wallee-v1.21.0' : baseLock ? 'wallee-v1.21.0-rc.4' : 'wallee-v1.20.0-rc.4'
const lockPath = baseLock ? path.resolve(baseLock) : path.join(root, `docs/personal/${inputVersion.includes('-rc.') ? 'candidates' : 'baselines'}/${inputVersion}.json`), baseline = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
if (baseline.version !== inputVersion) throw Error('Review the stable baseline before using this build')
const work = path.join(root, '.personal-build'); fs.mkdirSync(work, { recursive: true })
const staging = fs.mkdtempSync(path.join(work, 'mentions-')), renderer = path.join(staging, 'renderer')
if (current) run('bun', ['run','deps:check'])
const main = path.join(staging, 'main.cjs')
const relMain = 'Contents/Resources/app/dist/main.cjs'
const relPreload = 'Contents/Resources/app/dist/bootstrap-preload.cjs'
const bun = path.join(base, 'Contents/Resources/app/vendor/bun/bun')
function run(command, args) { const p = spawnSync(command, args, { cwd: root, stdio: 'inherit', env: { PATH: process.env.PATH, HOME: staging, NODE_OPTIONS: '--max-old-space-size=6144' } }); if (p.error || p.status !== 0) throw Error(`${path.basename(command)} failed (${p.error?.message || p.status})`) }
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
function tree(directory) {
  const files = []
  function collect(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isSymbolicLink()) throw Error('Unexpected renderer symlink'); if (e.isDirectory()) collect(f); else if (e.isFile()) files.push(f) } }
  collect(directory); const hash = crypto.createHash('sha256'); for (const file of files.sort()) hash.update(path.relative(directory, file)).update('\0').update(Buffer.from(sha(file), 'hex')); return hash.digest('hex')
}
run('python3', ['scripts/personal-app-inventory.py', '--app', base, '--lock', lockPath, '--output', path.join(staging, 'baseline-application-files.json')])
if (rebuildMain) {
const defines = ['SLACK_OAUTH_CLIENT_ID', 'SLACK_OAUTH_CLIENT_SECRET', 'MICROSOFT_OAUTH_CLIENT_ID', 'MICROSOFT_OAUTH_CLIENT_SECRET', 'SENTRY_ELECTRON_INGEST_URL', 'CRAFT_DEV_RUNTIME']
run(path.join(root, 'node_modules/.bin/esbuild'), ['apps/electron/src/main/index.ts', '--bundle', '--platform=node', '--format=cjs', `--outfile=${main}`,
  '--external:electron', '--alias:node-fetch=./apps/electron/src/main/shims/node-fetch.cjs',
  '--alias:abort-controller=./apps/electron/src/main/shims/abort-controller.cjs', ...defines.map(key => `--define:process.env.${key}=""`)])
}
if (!localWork) run(bun, ['node_modules/vite/bin/vite.js', 'build', '--config', 'apps/electron/vite.config.ts', '--outDir', renderer, '--emptyOutDir'])
const lock = structuredClone(baseline); lock.version = version
if (!localWork) lock.frozen.rendererTreeSha256 = tree(renderer)
lock.previousAcceptance = baseline.acceptance
lock.acceptance = { version, installedByUser: false, manualReview: 'pending', publicationAuthorizedByUser: false }
if (rebuildMain) lock.expectedBuild.mainSha256 = sha(main)
const pi = path.join(staging, 'pi')
if (compactionCandidate && !polish) {
  run(bun, ['packages/pi-agent-server/build.ts', pi])
  lock.expectedBuild.standardPiSha256 = sha(path.join(pi, 'index.js'))
}
fs.mkdirSync(out)
const relRenderer = 'Contents/Resources/app/dist/renderer'
fs.cpSync(base, app, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, filter: source => { const rel = path.relative(base, source); return localWork || rel !== relRenderer && !rel.startsWith(relRenderer + path.sep) } })
if (!localWork) fs.cpSync(renderer, path.join(app, relRenderer), { recursive: true, preserveTimestamps: true })
if (compactionCandidate && !polish) fs.copyFileSync(path.join(pi, 'index.js'), path.join(app, 'Contents/Resources/app/resources/pi-agent-server/index.js'))
if (rebuildMain) fs.copyFileSync(main, path.join(app, relMain))
if (magpie && !localWork) {
  run(path.join(root,'node_modules/.bin/esbuild'), ['apps/electron/src/preload/bootstrap.ts','--bundle','--platform=node','--format=cjs',`--outfile=${path.join(app,relPreload)}`,'--external:electron'])
  lock.frozen.files[relPreload] = sha(path.join(app,relPreload))
}
fs.writeFileSync(path.join(out, 'component-lock.json'), JSON.stringify(lock, null, 2) + '\n')
fs.copyFileSync(path.join(staging, 'baseline-application-files.json'), path.join(out, 'baseline-application-files.json'))
run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', '--preserve-metadata=entitlements,requirements,flags,runtime', app])
run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
run('python3', ['scripts/personal-app-inventory.py', '--app', app, '--lock', path.join(out, 'component-lock.json'), '--output', path.join(out, 'application-files.json')])
const sourceCommit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim()
const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout.trim()
fs.writeFileSync(path.join(out, 'candidate-manifest.json'), JSON.stringify({ schemaVersion: 1, version, baselineVersion: baseline.version, sourceCommit, sourceDirty: !!dirty, rendererTreeSha256: lock.frozen.rendererTreeSha256, bootstrapPreloadSha256: lock.frozen.files[relPreload], mainSha256: lock.expectedBuild.mainSha256, standardPiSha256: lock.expectedBuild.standardPiSha256, installed: false, published: false }, null, 2) + '\n')
console.log(JSON.stringify({ version, app, installed: false, published: false }))
