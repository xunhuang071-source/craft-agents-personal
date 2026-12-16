import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const root=mkdtempSync(join(tmpdir(),'craft-aux-migration-'))
process.env.CRAFT_CONFIG_DIR=root
process.env.HOME=root
const {CONFIG_DIR}=await import('../packages/shared/src/config/paths.ts')
assert.equal(CONFIG_DIR,root)
const {getCredentialManager}=await import('../packages/shared/src/credentials/index.ts')
const {retireDecisions}=await import('../packages/server-core/src/handlers/rpc/auxiliary.ts')
const cm=getCredentialManager()
const key={type:'decision_api_key',name:'custom'} as const
const normal={type:'llm_api_key',connectionSlug:'custom'} as const
const file=join(root,'config.json')
writeFileSync(file,JSON.stringify({workspaces:[],decisionLayer:{enabled:false},auxiliaryModel:{thinking:'low'}}))
mkdirSync(join(root,'logs'),{recursive:true})
for(const item of ['decisions.jsonl','decisions.prev.jsonl','keep.jsonl'])writeFileSync(join(root,'logs',item),'{}')
await cm.set(key,{value:'fixture-only'})
await cm.set(normal,{value:'keep'})
assert.ok(await cm.get(key))
await retireDecisions()
assert.equal(await cm.get(key),null)
assert.equal((await cm.get(normal))?.value,'keep')
const cfg=JSON.parse(readFileSync(file,'utf8'))
assert.equal(cfg.auxiliaryModel.thinking,'low')
assert.ok(!('decisionLayer' in cfg))
assert.ok(!existsSync(join(root,'logs','decisions.jsonl')) && !existsSync(join(root,'logs','decisions.prev.jsonl')))
assert.ok(existsSync(join(root,'logs','keep.jsonl')))
await retireDecisions()
assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),cfg)
console.log('PASS isolated migration and repeat startup')
