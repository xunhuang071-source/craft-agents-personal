import { it, expect } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { recoverSnapshot, snapshotPath } from '../recovery'
import { SessionPersistenceQueue } from '../persistence-queue'
import { readSessionJsonl } from '../jsonl'
import type { StoredSession } from '../types'

const temp = () => mkdtempSync(join(tmpdir(), 'craft-write-'))
for (const mode of ['missing','corrupt','valid','mismatch','partial','active']) it(`interrupted save: ${mode}`, () => {
  const dir = temp(), file = join(dir,'session.jsonl')
  const candidate = mode === 'active' ? snapshotPath(file) : file+'.tmp'
  const text = JSON.stringify({id:mode==='mismatch'?'wrong':basename(dir),workspaceRootPath:dir,messageCount:1})+'\n'+JSON.stringify({id:'u',type:'user',content:'new'})+'\n'
  if (mode==='corrupt') writeFileSync(file,'{bad')
  if (mode==='valid') writeFileSync(file,text.replace('new','old'))
  writeFileSync(candidate,mode==='partial'?text.slice(0,-4):text)
  utimesSync(candidate,1,1)
  recoverSnapshot(file)
  if (['mismatch','partial','active'].includes(mode)) expect(readdirSync(dir)).not.toContain('session.jsonl')
  else expect(readFileSync(file,'utf8')).toBe(mode==='valid'?text.replace('new','old'):text)
  if (mode==='corrupt') expect(readdirSync(dir).some(name=>name.startsWith('.interrupted-'))).toBe(true)
})
it('flushOrThrow waits for writes, retains thumbnail and strips transient input without mutating it',async()=>{
  const root=temp(),q=new SessionPersistenceQueue(1)
  const image={storedPath:'a.png',thumbnailBase64:'thumb',resizedBase64:'x'.repeat(400000)}
  const session={id:'one',workspaceRootPath:root,createdAt:1,messages:[{id:'u',type:'user',content:'abc',attachments:[image]}]} as unknown as StoredSession
  q.enqueue(session); await Promise.all([q.flush('one'),q.flushOrThrow('one')])
  const file=join(root,'sessions/one/session.jsonl')
  expect(readFileSync(file).length).toBeLessThan(2000)
  expect(readSessionJsonl(file)?.messages[0]?.attachments?.[0]?.thumbnailBase64).toBe('thumb')
  expect(image.resizedBase64.length).toBe(400000)
  const invalid=join(root,'invalid');writeFileSync(invalid,'file')
  q.enqueue({...session,workspaceRootPath:invalid});await q.flush('one')
  await expect(q.flushOrThrow('one')).rejects.toThrow()
  q.enqueue(session);await q.flushOrThrow('one')
})
