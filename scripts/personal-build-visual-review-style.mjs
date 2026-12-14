#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [baselineArg, outputArg, version] = process.argv.slice(2)
if (!baselineArg || !outputArg || !/^wallee-v1\.12\.0-rc\.(?:[3-9]|[1-9]\d+)$/.test(version ?? '')) {
  throw new Error('Usage: node scripts/personal-build-visual-review-style.mjs VERIFIED_RC2_DIRECTORY NEW_OUTPUT_DIRECTORY NEW_RC_VERSION')
}
const baseline = realpathSync(baselineArg)
const output = resolve(outputArg)
const parent = realpathSync(dirname(output))
if (parent === '/Applications' || parent.startsWith('/Applications' + sep) || parent === baseline || parent.startsWith(baseline + sep)) {
  throw new Error('Choose a new output directory outside Applications and the baseline candidate')
}
const baseApp = join(baseline, 'Craft Agents.app')
const baseLock = join(baseline, 'component-lock.json')
const lock = JSON.parse(readFileSync(baseLock, 'utf8'))
if (lock.version !== 'wallee-v1.12.0-rc.2') throw new Error('Use the verified rc.2 candidate as the base')
const resources = 'Contents/Resources/app/dist/resources/visual-review'
const manifestFile = 'module-manifest.json'
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const verify = (path, expected) => {
  if (hash(path) !== expected) throw new Error(`Baseline content mismatch: ${basename(path)}`)
}
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 })
  if (result.error || result.status !== 0) throw new Error(`${basename(command)}: ${result.error ?? (result.stderr || result.stdout)}`)
  return result.stdout.trim()
}
const existingManifest = join(baseApp, resources, manifestFile)
verify(existingManifest, lock.visualReview.moduleManifestSha256)
const module = JSON.parse(readFileSync(existingManifest, 'utf8'))
for (const [file, digest] of Object.entries(module.files)) {
  if (basename(file) !== file) throw new Error('Invalid review module file name')
  verify(join(baseApp, resources, file), digest)
}
run('/bin/mkdir', [output])
const baseInventory = join(output, 'baseline-application-files.json')
console.log(run('/usr/bin/python3', ['scripts/personal-app-inventory.py', '--app', baseApp, '--lock', baseLock, '--output', baseInventory]))
const app = join(output, 'Craft Agents.app')
run('/usr/bin/ditto', ['--norsrc', '--noextattr', '--noacl', baseApp, app])
const index = join(app, resources, 'index.html')
copyFileSync(join(root, 'extensions/visual-review/index.html'), index)
module.files['index.html'] = hash(index)
const manifest = join(app, resources, manifestFile)
writeFileSync(manifest, JSON.stringify(module, null, 2) + '\n')
run('/usr/bin/codesign', ['--force', '--sign', '-', '--preserve-metadata=entitlements,requirements,flags,runtime', app])
lock.version = version
lock.acceptance = { version, installedByUser: false, manualReview: 'pending', publicationAuthorizedByUser: false }
lock.visualReview.moduleManifestSha256 = hash(manifest)
const lockFile = join(output, 'component-lock.json')
writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n')
const inventory = join(output, 'application-files.json')
console.log(run('/usr/bin/python3', ['scripts/personal-app-inventory.py', '--app', app, '--lock', lockFile, '--output', inventory]))
run('/usr/bin/python3', ['scripts/personal-audit-candidate.py', '--base-app', baseApp, '--app', app, '--baseline-inventory', baseInventory,
  '--inventory', inventory, '--out', output, '--scope', 'visual-review-style'])
const candidate = {
  schemaVersion: 1, version, baselineVersion: 'wallee-v1.12.0-rc.2', mainSha256: lock.expectedBuild.mainSha256,
  visualReview: lock.visualReview, sourceCommit: run('/usr/bin/git', ['rev-parse', 'HEAD']),
  sourceDirty: !!run('/usr/bin/git', ['status', '--porcelain']), installed: false, published: false,
}
writeFileSync(join(output, 'candidate-manifest.json'), JSON.stringify(candidate, null, 2) + '\n')
console.log(app)
