import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, statSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSessionHeader, readSessionJsonl } from '../jsonl'
import type { SessionHeader, StoredMessage } from '../types'
import { SnapshotWriter } from '../incremental'

for (const mode of ['clone','unsupported','portable']) test(`snapshot remains canonical after edits: ${mode}`,async()=>{
  const dir=mkdtempSync(join(tmpdir(),'快照-'))
  const file=join(dir,'session.jsonl')
  const writer=new SnapshotWriter(mode!=='portable', mode==='unsupported'?async()=>{throw Error('unsupported')}:undefined)
  const rows:StoredMessage[]=Array.from({length:97},(_,i)=>({id:`m${i}`,type:'tool',content:'中文🌿'.repeat(410),toolResult:`${dir}/data/${i}`,toolInput:{n:i}}))
  const save=async(name:string)=>{
    const bytes=await writer.write(file,{id:'demo',workspaceRootPath:dir,name,messageCount:rows.length} as SessionHeader,rows)
    expect(readSessionHeader(file)?.name).toBe(name)
    expect(readSessionJsonl(file)?.messages).toEqual(rows)
    expect(readdirSync(dir)).toEqual(['session.jsonl'])
    return bytes
  }
  await save('first')
  const written=await save('标题变更')
  if(mode==='clone' && process.platform==='darwin')expect(written).toBeLessThan(8192)
  else if(mode!=='clone')expect(written).toBe(statSync(file).size)
  rows.push({id:'u',type:'user',content:'问题',isQueued:true})
  await save('追加')
  rows[97]!.isQueued=false;rows[64]!.content+='👋';rows[40]!.toolInput!.n='changed'
  await save('修改历史')
  rows.splice(64);await save('缩短')
  writeFileSync(file,readFileSync(file,'utf8').replace('m0','bad'))
  await save('外部变更后重建')
  await save('长'.repeat(600))
  rows.splice(0);await save('empty')
})
