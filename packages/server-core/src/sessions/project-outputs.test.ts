import { test, expect, afterEach } from 'bun:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, existsSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { deliverOutputs, outputTurn, type OutputTurn } from './project-outputs'
const dirs: string[] = []
afterEach(() => { for (const p of dirs.splice(0)) rmSync(p, {recursive:true, force:true}) })
function fixture() {
  const root = mkdtempSync(join(tmpdir(),'agent-output-'))
  dirs.push(root)
  const session = join(root,'local')
  const stage = join(session,'outputs','test-turn')
  const project = join(root,'业务 项目')
  const target = join(project,'成果')
  mkdirSync(stage,{recursive:true}); mkdirSync(project)
  const turn: OutputTurn = {session,stage,project,target,context:''}
  return turn
}
const live = () => true
const content = (p:string) => readFileSync(p,'utf8')
test('existing cloud sessions have no publishing behavior', () => {
  const base='/example/Library/Mobile Documents/com~apple~CloudDocs/work'
  expect(outputTurn(base,join(base,'sessions','old'),base,true)).toBeUndefined()
})
test('only final linked files from this turn, with no silent replacements', async () => {
  const t=fixture(), name='2026-12-30_示例_报告 1.pdf', path=join(t.stage,name)
  writeFileSync(path,'new');writeFileSync(join(t.stage,'tmp.png'),'scratch')
  mkdirSync(t.target);writeFileSync(join(t.target,name),'manual edits')
  const [a,b]=await Promise.all([deliverOutputs(t,`[报告](${path})`,live), deliverOutputs(t,`[报告](${encodeURI(path)})`,live)])
  expect(a).not.toBe(b);expect(decodeURI(a+b)).toContain('_v2.pdf');expect(decodeURI(a+b)).toContain('_v3.pdf')
  expect(content(join(t.target,name))).toBe('manual edits');expect(content(path)).toBe('new')
  expect(readdirSync(t.target)).toHaveLength(3)
})
test('cancellation and non-execute mode do not publish', async () => {
  const t=fixture(),path=join(t.stage,'new.docx'),text=`[报告](${path})`
  writeFileSync(path,'new')
  expect(await deliverOutputs(t,text,()=>false)).toBe(text)
  expect(await deliverOutputs({...t,stage:''},text,live)).toBe(text)
  expect(existsSync(t.target)).toBeFalse()
})
test('refuse substituted source and target paths, unsupported scripts and credentials', async () => {
  const t=fixture();const paths=['ref.pdf','make.py','credentials.json'].map(n=>join(t.stage,n))
  symlinkSync(join(t.session,'private'),paths[0]!);writeFileSync(paths[1]!,'script');writeFileSync(paths[2]!,'sample')
  const text=paths.map(p=>`[f](${p})`).join(' ')
  expect(await deliverOutputs(t,text,live)).toContain('未能保存');expect(existsSync(t.target)).toBeFalse()
  symlinkSync(t.session,t.target);const p=join(t.stage,'result.md');writeFileSync(p,'new')
  expect(await deliverOutputs(t,`[f](${p})`,live)).toContain('未能保存');expect(existsSync(join(t.session,'result.md'))).toBeFalse()
})
