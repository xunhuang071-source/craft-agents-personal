/**
 * Session Options Types
 *
 * Type definitions and helpers for session-scoped settings.
 * The actual hook is in AppShellContext.tsx as useSessionOptionsFor().
 *
 * ADDING A NEW SESSION OPTION:
 * 1. Add field to SessionOptions interface below
 * 2. Update defaultSessionOptions
 * 3. Add UI control in FreeFormInput.tsx (or wherever needed)
 */

import type { PermissionMode, Session } from '../../shared/types'
import type { ThinkingLevel } from '@craft-agent/shared/agent/thinking-levels'
import { DEFAULT_THINKING_LEVEL } from '@craft-agent/shared/agent/thinking-levels'

/**
 * All session-scoped options in one place.
 */
export interface SessionOptions {
  /** Permission mode ('safe', 'ask', 'guarded', 'allow-all') */
  permissionMode: PermissionMode
  /** Monotonic version from backend permission mode state (used to ignore stale events) */
  permissionModeVersion?: number
  /** Mode before the last change (an approved plan leaving Explore returns to Guarded from it) */
  previousPermissionMode?: PermissionMode
  /** Session-level thinking level — sticky, persisted. See {@link ThinkingLevel}. */
  thinkingLevel: ThinkingLevel
}

/** Default values for new sessions */
export const defaultSessionOptions: SessionOptions = {
  permissionMode: 'ask', // Default to ask mode (prompt for permissions)
  thinkingLevel: DEFAULT_THINKING_LEVEL, // Default to 'medium' level
}

/** Type for partial updates to session options */
export type SessionOptionUpdates = Partial<SessionOptions>

/** Helper to merge session options with updates */
export function mergeSessionOptions(
  current: SessionOptions | undefined,
  updates: SessionOptionUpdates
): SessionOptions {
  return {
    ...defaultSessionOptions,
    ...current,
    ...updates,
  }
}


/** Reconcile a snapshot with at most one copy, preserving permission versions. */
export function syncSessionOptions(
  previous: Map<string, SessionOptions>,
  sessions: readonly Pick<Session, 'id' | 'permissionMode' | 'thinkingLevel'>[],
) {
  let next = previous
  for (const session of sessions) {
    const current = next.get(session.id)
    const permissionMode = session.permissionMode ?? defaultSessionOptions.permissionMode
    const thinkingLevel = session.thinkingLevel ?? defaultSessionOptions.thinkingLevel
    const remove = permissionMode === defaultSessionOptions.permissionMode &&
      thinkingLevel === defaultSessionOptions.thinkingLevel && current?.permissionModeVersion == null
    if (remove ? !current : current?.permissionMode === permissionMode && current.thinkingLevel === thinkingLevel) continue
    if (next === previous) next = new Map(previous)
    if (remove) next.delete(session.id)
    else next.set(session.id, { ...current, permissionMode, thinkingLevel })
  }
  return next
}
