import { it, expect } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inheritBranchFiles } from './branch-files'
it('retains referenced files independently without copying later attachments', async()=>{
  const root=mkdtempSync(join(tmpdir(),'craft branch ')), source=join(root,'parent'), target=join(root,'branch')
  mkdirSync(join(source,'attachments'),{recursive:true});mkdirSync(join(source,'data/images'),{recursive:true})
  for (const name of ['attachments/图 1.png','attachments/crop.png','attachments/later','data/images/a.png']) writeFileSync(join(source,name),'original')
  for (const folder of ['outputs/turn','work','downloads']) {
    mkdirSync(join(source,folder),{recursive:true})
    writeFileSync(join(source,folder,'report.md'),'keep')
    writeFileSync(join(source,folder,'untouched.mp4'),'skip')
  }
  const original=join(source,'attachments/图 1.png')
  const messages=await inheritBranchFiles([{id:'u',type:'user',content:`${source}/attachments/crop.png ${source}/data/images/a.png ${source}/outputs/turn/report.md ${source}/work/report.md ${source}/downloads/report.md`, attachments:[{storedPath:original} as any]}],source,target)
  writeFileSync(original,'changed')
  expect(readFileSync(messages[0]!.attachments![0]!.storedPath,'utf8')).toBe('original')
  expect(readdirSync(join(target,'attachments')).sort()).toEqual(['crop.png','图 1.png'])
  expect(readFileSync(join(target,'data/images/a.png'),'utf8')).toBe('original')
  for (const folder of ['outputs/turn','work','downloads']) expect(readdirSync(join(target,folder))).toEqual(['report.md'])
  expect(messages[0]!.content).not.toContain(source)
})
