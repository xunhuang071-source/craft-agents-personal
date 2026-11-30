import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'
import { spawn, execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

if (!process.argv[2]) throw new Error('Usage: node scripts/personal-browser-performance-bench.mjs APP_PATH [SAMPLE_MS]')
const app = path.resolve(process.argv[2])
const sampleMs = Number(process.argv[3] ?? 8000)
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'craft-performance-'))
const config = path.join(root, 'config')
const workspace = path.join(root, 'workspace')
await fs.mkdir(config)
await fs.mkdir(workspace)
const workspaceId = '4a737c1e-478e-4594-a6d6-9586af649eaa'
await fs.writeFile(path.join(config, 'config.json'), JSON.stringify({ setupDeferred: true, workspaces: [{ id: workspaceId, name: 'Performance fixture', slug: 'performance-fixture', rootPath: workspace }], activeWorkspaceId: workspaceId }))
const serve = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' })
  res.end(`<title>${req.url}</title><h1>Fixture</h1><p>Local comparison page.</p><script>
    const data = new Uint32Array(4 * 1024 * 1024); data.fill(42); window.fixtureData = data;
    let i = 0; setInterval(() => { for (let j = 0; j < 20000; j++) i = (i + data[j]) >>> 0; }, 100);
  </script>`)
})
await new Promise(resolve => serve.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${serve.address().port}`
async function freePort() {
  const probe = net.createServer()
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve))
  const port = probe.address().port
  await new Promise(resolve => probe.close(resolve))
  return port
}
const port = await freePort()
const inspector = await freePort()
const proc = spawn(path.join(app, 'Contents/MacOS/Craft Agents'), [
  `--user-data-dir=${root}/electron`, `--remote-debugging-port=${port}`,
  '--remote-debugging-address=127.0.0.1', `--inspect=127.0.0.1:${inspector}`,
], { cwd: root, env: { HOME: root, USERPROFILE: root, CRAFT_CONFIG_DIR: config, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TMPDIR: os.tmpdir() } })
const exited = new Promise(resolve => proc.once('exit', resolve))
let logs = ''
proc.stderr.on('data', chunk => { logs = (logs + chunk).slice(-12000) })
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
async function wait(fn, description) {
  for (let i = 0; i < 300; i++) {
    try { const result = await fn(); if (result) return result } catch {}
    await delay(100)
  }
  throw new Error(`Timed out: ${description}`)
}
const tabs = async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const sockets = new Set()
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  sockets.add(ws)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data)
    if (pending.has(data.id)) {
      pending.get(data.id)(data)
      pending.delete(data.id)
    }
  })
  return (method, params = {}) => new Promise((resolve, reject) => {
    const seq = ++id
    pending.set(seq, value => value.error ? reject(Error(value.error.message)) : resolve(value.result))
    ws.send(JSON.stringify({ id: seq, method, params }))
  })
}
async function evaluate(cdp, expression) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'Runtime error')
  return result.result.value
}
try {
  const version = await wait(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).json(), 'browser debugger')
  const engine = await connect(version.webSocketDebuggerUrl)
  const mainTarget = await wait(async () => (await tabs()).find(tab => tab.url.includes('/renderer/index.html')), 'desktop')
  const desktop = await connect(mainTarget.webSocketDebuggerUrl)
  let main
  try {
    const targets = await (await fetch(`http://127.0.0.1:${inspector}/json/list`)).json()
    if (targets[0]) main = await connect(targets[0].webSocketDebuggerUrl)
  } catch {}
  async function measure(label) {
    const first = await engine('SystemInfo.getProcessInfo')
    const started = performance.now()
    await delay(sampleMs)
    const second = await engine('SystemInfo.getProcessInfo')
    const elapsed = (performance.now() - started) / 1000
    const old = new Map(first.processInfo.map(item => [item.id, item.cpuTime]))
    const rss = new Map(execFileSync('ps', ['-axo', 'pid=,rss='], { encoding: 'utf8' }).trim().split('\n').map(line => line.trim().split(/\s+/).map(Number)))
    const round = number => Math.round(number * 10) / 10
    const groups = {}
    for (const proc of second.processInfo) {
      const metrics = groups[proc.type] ??= { count: 0, cpu: 0, rssMiB: 0 }
      metrics.count++
      if (old.has(proc.id)) metrics.cpu += (proc.cpuTime - old.get(proc.id)) * 100 / elapsed
      metrics.rssMiB += (rss.get(proc.id) ?? 0) / 1024
    }
    for (const value of Object.values(groups)) {
      value.cpu = round(value.cpu)
      value.rssMiB = round(value.rssMiB)
    }
    const roles = await (main ? evaluate(main, `process.mainModule.require('electron').webContents.getAllWebContents().map(w => ({pid: w.getOSProcessId(), role: w.getURL().includes('/renderer/index.html') ? 'desktop' : w.getURL().includes('/browser-toolbar.html') ? 'toolbar' : w.getURL().startsWith(${JSON.stringify(origin)}) ? 'fixture' : w.getURL().startsWith('data:') ? 'overlay-or-data' : 'other'}))`) : Promise.resolve([])).catch(() => [])
    const byPid = new Map(second.processInfo.map(p => [p.id, p]))
    for (const role of roles) {
      const proc = byPid.get(role.pid)
      if (proc && old.has(role.pid)) role.cpu = round((proc.cpuTime - old.get(role.pid)) * 100 / elapsed)
    }
    const rendererCpu = groups.renderer?.cpu
    console.log(JSON.stringify({ label, groups, rendererCpu, roles, pageTargets: (await tabs()).filter(tab => tab.url.startsWith(origin)).length }))
  }
  await wait(() => evaluate(desktop, `!!document.querySelector('[aria-label="Add panel menu"], [aria-label="添加面板"]')`), 'main toolbar')
  await delay(3000)
  await measure('desktop-only')
  await evaluate(desktop, `(()=>{const el=document.querySelector('[aria-label="Add panel menu"], [aria-label="添加面板"]');el.focus();el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()`)
  await wait(() => evaluate(desktop, `!!Array.from(document.querySelectorAll('[role=menuitem]')).find(x=>/Open browser|打开浏览器/.test(x.textContent))`), 'browser menu')
  await evaluate(desktop, `Array.from(document.querySelectorAll('[role=menuitem]')).find(x=>/Open browser|打开浏览器/.test(x.textContent)).click()`)
  const selected = () => evaluate(desktop, `window.electronAPI.browserPane.list().then(items=>items.find(i=>i.isVisible)?.id)`)
  let previous
  for (let index = 1; index <= 10; index++) {
    if (index > 1) await evaluate(desktop, `window.electronAPI.browserDock.update('new-tab')`)
    const id = await wait(async () => { const id = await selected(); return id !== previous ? id : undefined }, 'selected tab')
    const home = await wait(async () => (await tabs()).find(tab => tab.url.includes('browser-empty-state.html')), 'new tab ready')
    const homeCdp = await connect(home.webSocketDebuggerUrl)
    await wait(() => evaluate(homeCdp, `document.readyState === 'complete'`), 'new tab load complete')
    await delay(400)
    const url = `${origin}/fixture-${index}`
    await evaluate(desktop, `window.electronAPI.browserPane.navigate(${JSON.stringify(id)}, ${JSON.stringify(url)})`)
    await wait(async () => (await tabs()).some(tab => tab.url === url), 'fixture opened')
    previous = id
    if ([1, 5, 10].includes(index)) {
      await delay(2000)
      await measure(`${index}-tabs`)
    }
  }
  await delay(32000)
  await measure('10-tabs-after-idle-check')
  const start = performance.now()
  await evaluate(desktop, `document.querySelector('[role=tablist] [role=tab]').click()`)
  await wait(async () => (await tabs()).some(tab => tab.url === `${origin}/fixture-1`), 'oldest tab recovered')
  await wait(() => evaluate(desktop, `document.querySelector('[role=tablist] [role=tab]').getAttribute('aria-selected') === 'true'`), 'oldest tab selected')
  console.log(JSON.stringify({ label: 'oldest-tab-reselected', ms: Math.round(performance.now() - start), livePages: (await tabs()).filter(tab => tab.url.startsWith(origin)).length }))
  await evaluate(desktop, `Array.from(document.querySelectorAll('button[aria-label]')).find(x=>x.getAttribute('aria-label')==='关闭浏览器').click()`)
  await wait(async () => !(await tabs()).some(tab => tab.url.startsWith(origin)), 'fixture targets cleaned up')
  await measure('after-browser-close')
  assert.equal((await tabs()).filter(tab => tab.url.startsWith(origin)).length, 0)
} catch (error) {
  console.error(error)
  console.error(logs)
  process.exitCode = 1
} finally {
  for (const socket of sockets) socket.close()
  if (proc.exitCode === null && proc.signalCode === null) proc.kill()
  await exited
  await new Promise(resolve => serve.close(resolve))
  await fs.rm(root, { recursive: true, force: true })
}
