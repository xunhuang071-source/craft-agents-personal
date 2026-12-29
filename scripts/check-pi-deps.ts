import { dirname, join, resolve } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const lock = Bun.JSONC.parse(readFileSync(join(root, 'bun.lock'), 'utf8'))
let checked = 0
for (const dir of ['packages/pi-agent-server', 'packages/shared', 'packages/session-tools-core', 'apps/electron']) {
  const pkg = read(join(root, dir, 'package.json'))
  const deps = { ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.devDependencies }
  for (const name of Object.keys(deps).filter(n => n === 'zod' || n.startsWith('@earendil-works/pi-'))) {
    const spec = lock.packages[`${pkg.name}/${name}`] ?? lock.packages[name]
    const expected = spec?.[0]?.slice(name.length + 1)
    let path = dirname(Bun.resolveSync(name, join(root, dir)))
    while (path !== dirname(path)) {
      const file = join(path, 'package.json')
      if (existsSync(file) && read(file).name === name) break
      path = dirname(path)
    }
    const version = read(join(path, 'package.json')).version
    if (version !== expected || !Bun.semver.satisfies(version, deps[name])) {
      throw Error(`${dir}: ${name} ${version}, expected ${expected} (${deps[name]}). Run a frozen install.`)
    }
    checked++
  }
}
console.log(`Verified ${checked} Pi and Zod dependency resolutions`)
