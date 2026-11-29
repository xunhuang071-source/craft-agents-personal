#!/usr/bin/env node
/** Build the desktop browser dock on the accepted personal distribution. */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const [baseArg, outArg, version] = process.argv.slice(2)
if (!baseArg || !outArg || !/^wallee-v\d+\.\d+\.\d+-rc\.\d+$/.test(version || '')) throw Error('Usage: node scripts/personal-build-browser-dock-candidate.mjs VERIFIED_BASE_APP NEW_OUTPUT_DIR NEW_CANDIDATE_VERSION')
const base = fs.realpathSync(baseArg), out = path.resolve(outArg), app = path.join(out, 'Craft Agents.app')
if (fs.existsSync(out) || out.startsWith('/Applications/') || app === base || app.startsWith(base + path.sep) || base.startsWith(app + path.sep)) throw Error('Choose a fresh, non-overlapping candidate directory')
const lockPath = path.join(root, 'docs/personal/baselines/wallee-v1.6.0.json'), baseline = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
if (baseline.version !== 'wallee-v1.6.0') throw Error('Review the stable baseline before using this build')
const work = path.join(root, '.personal-build'); fs.mkdirSync(work, { recursive: true })
const staging = fs.mkdtempSync(path.join(work, 'browser-dock-')), renderer = path.join(staging, 'renderer')
const preload = path.join(staging, 'bootstrap-preload.cjs')
const main = path.join(staging, 'main.cjs')
const relMain = 'Contents/Resources/app/dist/main.cjs'
const pagePreload = path.join(staging, 'browser-page-preload.cjs')
const relPagePreload = 'Contents/Resources/app/dist/browser-page-preload.cjs'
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
const defines = ['SLACK_OAUTH_CLIENT_ID', 'SLACK_OAUTH_CLIENT_SECRET', 'MICROSOFT_OAUTH_CLIENT_ID', 'MICROSOFT_OAUTH_CLIENT_SECRET', 'SENTRY_ELECTRON_INGEST_URL', 'CRAFT_DEV_RUNTIME']
run(path.join(root, 'node_modules/.bin/esbuild'), ['apps/electron/src/main/index.ts', '--bundle', '--platform=node', '--format=cjs', `--outfile=${main}`,
  '--external:electron', '--alias:node-fetch=./apps/electron/src/main/shims/node-fetch.cjs',
  '--alias:abort-controller=./apps/electron/src/main/shims/abort-controller.cjs', ...defines.map(key => `--define:process.env.${key}=""`)])
run(bun, ['run', 'esbuild', 'apps/electron/src/preload/bootstrap.ts', '--bundle', '--platform=node', '--format=cjs', `--outfile=${preload}`, '--external:electron'])
run('node', ['--check', preload])
run(bun, ['run', 'esbuild', 'apps/electron/src/preload/browser-page.ts', '--bundle', '--platform=node', '--format=cjs', `--outfile=${pagePreload}`, '--external:electron'])
run('node', ['--check', pagePreload])
run(bun, ['node_modules/vite/bin/vite.js', 'build', '--config', 'apps/electron/vite.config.ts', '--outDir', renderer, '--emptyOutDir'])
const lock = structuredClone(baseline); lock.version = version; lock.frozen.rendererTreeSha256 = tree(renderer)
lock.previousAcceptance = baseline.acceptance
lock.acceptance = { version, installedByUser: false, manualReview: 'pending', publicationAuthorizedByUser: false }
lock.frozen.files[relPreload] = sha(preload)
lock.frozen.files[relPagePreload] = sha(pagePreload)
lock.expectedBuild.mainSha256 = sha(main)
lock.browserDockUpdate = { baselineVersion: baseline.version, upstreamPullRequest: 495 }
fs.mkdirSync(out)
const relRenderer = 'Contents/Resources/app/dist/renderer'
fs.cpSync(base, app, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, filter: source => { const rel = path.relative(base, source); return rel !== relRenderer && !rel.startsWith(relRenderer + path.sep) } })
fs.cpSync(renderer, path.join(app, relRenderer), { recursive: true, preserveTimestamps: true })
fs.copyFileSync(preload, path.join(app, relPreload))
fs.copyFileSync(pagePreload, path.join(app, relPagePreload))
fs.copyFileSync(main, path.join(app, relMain))
const reviewDirectory = path.join(app, 'Contents/Resources/app/dist/resources/visual-review')
const reviewManifestPath = path.join(reviewDirectory, 'module-manifest.json')
const reviewManifest = JSON.parse(fs.readFileSync(reviewManifestPath, 'utf8'))
for (const file of ['app.js', 'index.html', 'html-bridge.js']) {
  const destination = path.join(reviewDirectory, file)
  fs.copyFileSync(path.join(root, 'extensions/visual-review', file), destination)
  reviewManifest.files[file] = sha(destination)
}
fs.writeFileSync(reviewManifestPath, JSON.stringify(reviewManifest, null, 2) + '\n')
lock.visualReview.moduleManifestSha256 = sha(reviewManifestPath)
fs.writeFileSync(path.join(out, 'component-lock.json'), JSON.stringify(lock, null, 2) + '\n')
fs.copyFileSync(path.join(staging, 'baseline-application-files.json'), path.join(out, 'baseline-application-files.json'))
run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', '--preserve-metadata=entitlements,requirements,flags,runtime', app])
run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
run('python3', ['scripts/personal-app-inventory.py', '--app', app, '--lock', path.join(out, 'component-lock.json'), '--output', path.join(out, 'application-files.json')])
const sourceCommit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim()
const dirty = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout.trim()
fs.writeFileSync(path.join(out, 'candidate-manifest.json'), JSON.stringify({ schemaVersion: 1, version, baselineVersion: baseline.version, sourceCommit, sourceDirty: !!dirty, rendererTreeSha256: lock.frozen.rendererTreeSha256, bootstrapPreloadSha256: lock.frozen.files[relPreload], mainSha256: lock.expectedBuild.mainSha256, standardPiSha256: lock.expectedBuild.standardPiSha256, installed: false, published: false }, null, 2) + '\n')
run('python3', ['scripts/personal-audit-candidate.py', '--base-app', base, '--app', app, '--baseline-inventory', path.join(out, 'baseline-application-files.json'), '--inventory', path.join(out, 'application-files.json'), '--out', out, '--scope', 'browser-dock'])
console.log(JSON.stringify({ version, app, installed: false, published: false }))
