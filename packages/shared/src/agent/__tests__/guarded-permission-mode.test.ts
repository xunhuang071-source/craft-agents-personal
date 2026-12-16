import { test, expect } from 'bun:test'
import { resolveEffectivePermissionMode } from '../mode-manager.ts'
test('old guarded sessions retain Ask permissions',()=>{
 expect(resolveEffectivePermissionMode('guarded')).toBe('ask')
 for(const mode of ['safe','ask','allow-all'] as const) expect(resolveEffectivePermissionMode(mode)).toBe(mode)
})
