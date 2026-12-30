import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createSession, ensureSessionDir, getOrCreateSessionById, getSessionAttachmentsPath, getSessionPath, listSessions, loadSession, saveSession, updateSessionMetadata } from '../storage'
import { executionDirectory, localSessionsRoot, reserveLocalSession, sessionRoots } from '../locations'
import { CONFIG_DIR } from '../../config/paths'

// Use a child process for a profile isolated even from the developer's normal test configuration.
describe('local runtime', () => {
  test('an ordinary local project retains its original paths', () => {
    expect(sessionRoots('/projects/test')).toEqual(['/projects/test/sessions'])
    expect(executionDirectory('/projects/test', 'test', '/code')).toBe('/code')
  })
  test('mixed storage in a temporary profile', async () => {
    const temp = mkdtempSync(join(tmpdir(), 'craft-dual-'))
    try {
      const config = join(temp,'profile')
      const result = Bun.spawnSync([process.execPath, 'test', import.meta.path, '-t', 'profile fixture'], {env: {...process.env, CRAFT_CONFIG_DIR:config, CRAFT_LOCATION_FIXTURE:temp}})
      if (result.exitCode) throw Error(result.stderr.toString())
      expect(existsSync(join(config,'runtime'))).toBeTrue()
    } finally { rmSync(temp, {recursive:true,force:true}) }
  })
  if (process.env.CRAFT_LOCATION_FIXTURE) test('profile fixture', async () => {
    const temp = process.env.CRAFT_LOCATION_FIXTURE!
    expect(CONFIG_DIR).toBe(join(temp,'profile'))
    const ws = join(temp,'Library/Mobile Documents/com~apple~CloudDocs/业务 空间')
    const legacy = join(ws,'sessions','old')
    mkdirSync(legacy,{recursive:true})
    const header = {id:'old',createdAt:1,lastUsedAt:1,workspaceRootPath:ws,sdkSessionId:'old-context',name:'before'}
    writeFileSync(join(legacy,'session.jsonl'),JSON.stringify(header)+'\n')
    const before = readFileSync(join(legacy,'session.jsonl'),'utf8')
    const child = await createSession(ws,{workingDirectory:ws, parentSessionId:'old',projectId:'fixture'})
    const root = localSessionsRoot(ws)!
    const local = join(root,child.id)
    expect(root.startsWith(CONFIG_DIR)).toBeTrue()
    expect(getSessionPath(ws,child.id)).toBe(local)
    expect(getSessionAttachmentsPath(ws,child.id)).toBe(join(local,'attachments'))
    expect(existsSync(join(local,'work','.scratch'))).toBeTrue()
    expect(executionDirectory(ws,child.id,ws)).toBe(join(local,'work'))
    expect(executionDirectory(ws,child.id,'/code')).toBe('/code')
    expect(executionDirectory(ws,'old',ws)).toBe(ws)
    expect(readdirSync(join(ws,'sessions'))).toEqual(['old'])
    expect(readFileSync(join(legacy,'session.jsonl'),'utf8')).toBe(before)
    expect(listSessions(ws).map(x=>x.id).sort()).toEqual(['old',child.id].sort())
    expect(loadSession(ws,child.id)?.projectId).toBe('fixture')
    const loaded = loadSession(ws,child.id)!
    loaded.messages.push({id:'note',role:'assistant',content:join(local,'data','a.pdf'),timestamp:3} as any)
    await saveSession(loaded)
    expect(loadSession(ws,child.id)?.messages.at(-1)?.content).toBe(join(local,'data','a.pdf'))
    await updateSessionMetadata(ws,'old',{name:'continued'})
    expect(loadSession(ws,'old')?.name).toBe('continued')
    expect(loadSession(ws,'old')?.sdkSessionId).toBe('old-context')
    expect(getSessionPath(ws,'old')).toBe(legacy)
    expect(existsSync(join(root,'old'))).toBeFalse()
    expect((await getOrCreateSessionById(ws,'fresh')).sdkCwd).toBe(join(root,'fresh'))
    expect(()=>reserveLocalSession(ws,'old')).toThrow()
    expect(()=>reserveLocalSession(ws,'../escape')).toThrow()
    expect(()=>ensureSessionDir(ws,'..')).toThrow()
    expect(localSessionsRoot(ws+'2')).not.toBe(root)
    rmSync(local,{recursive:true})
    expect(()=>ensureSessionDir(ws,child.id)).toThrow()
    expect(existsSync(join(ws,'sessions',child.id))).toBeFalse()
  })
})
