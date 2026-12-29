import { expect, test } from 'bun:test'
import { defaultSessionOptions, syncSessionOptions, type SessionOptions } from '../useSessionOptions'

test('option batches retain versioned permissions and avoid publishing unchanged maps', () => {
  const before = new Map<string, SessionOptions>([
    ['versioned', { ...defaultSessionOptions, permissionMode: 'safe', permissionModeVersion: 4, previousPermissionMode: 'ask' }],
    ['reset', { ...defaultSessionOptions, permissionMode: 'safe' }],
  ])
  const next = syncSessionOptions(before, [{ id: 'versioned' }, { id: 'reset' }, { id: 'new', permissionMode: 'safe' }])
  expect(next.get('versioned')).toEqual({ ...defaultSessionOptions, permissionModeVersion: 4, previousPermissionMode: 'ask' })
  expect(next.has('reset')).toBe(false)
  expect(before.has('reset')).toBe(true)
  expect(next.get('new')?.permissionMode).toBe('safe')
  expect(syncSessionOptions(next, [{ id: 'new', permissionMode: 'safe' }, { id: 'versioned' }, { id: 'defaults' }])).toBe(next)
})
