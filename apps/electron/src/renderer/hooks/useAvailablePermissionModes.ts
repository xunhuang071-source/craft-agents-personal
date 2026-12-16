import { useMemo } from 'react'
import { availablePermissionModes, type PermissionMode } from '@craft-agent/shared/agent/modes'
export function useAvailablePermissionModes(current?: PermissionMode): PermissionMode[] {
  return useMemo(() => availablePermissionModes(false, current), [current])
}
