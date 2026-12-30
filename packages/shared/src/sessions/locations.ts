/** Keep new sessions out of file-provider sync roots. A legacy session never moves. */
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { CONFIG_DIR } from '../config/paths.ts';
import { validateSessionId } from './validation.ts';

export function isSyncPath(path: string): boolean {
  return /\/Library\/(Mobile Documents\/com~apple~CloudDocs|CloudStorage)(?:\/|$)/i.test(resolve(path));
}

// Keep a profile's session data separate even when projects or workspace names coincide.
const roots = new Map<string, string | null>();
// Once resolved during this process, a missing local folder is never a reason to
// create a shadow transcript in a cloud-backed workspace.
const allocated = new Set<string>();
export function localSessionsRoot(workspace: string): string | null {
  const path = resolve(workspace);
  if (roots.has(path)) return roots.get(path)!;
  let physical = path;
  try { physical = realpathSync.native(path); } catch { /* workspace may not exist yet */ }
  const key = createHash('sha256').update(physical.normalize('NFC')).digest('hex').slice(0, 32);
  const local = isSyncPath(physical) || isSyncPath(path) ? join(CONFIG_DIR, 'runtime', key, 'sessions') : null;
  roots.set(path, local);
  return local;
}

export function sessionRoots(workspace: string): string[] {
  const local = localSessionsRoot(workspace);
  const original = join(workspace, 'sessions');
  return local ? [local, original] : [original];
}

function directory(path: string): boolean {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isDirectory()) throw new Error('Session path is not a directory: ' + path);
  return true;
}

export function sessionDirectories(workspace: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const root of sessionRoots(workspace)) {
    if (!directory(root)) continue;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.isDirectory() && !result.has(entry.name)) result.set(entry.name, join(root, entry.name));
    }
  }
  return result;
}

// Only creation can reserve a local directory. Listing, opening and saving old sessions
// must not opt them in, even when the user continues them after an upgrade.
export function reserveLocalSession(workspace: string, id: string): void {
  const root = localSessionsRoot(workspace);
  if (!root) return;
  validateSessionId(id);
  if (directory(join(workspace, 'sessions', id))) throw Error('Session ID already exists');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const real = realpathSync.native(root);
  if (isSyncPath(real) || real !== join(realpathSync.native(CONFIG_DIR), 'runtime', basename(dirname(root)), 'sessions')) {
    throw Error('Local session storage must be outside cloud storage and within the profile');
  }
  const dir = join(root, id);
  mkdirSync(dir, { mode: 0o700 });
  allocated.add(dir);
}

export function resolveSessionDirectory(workspace: string, id: string): string {
  validateSessionId(id);
  const local = localSessionsRoot(workspace);
  if (local) {
    const dir = join(local, id);
    if (directory(dir)) {
      allocated.add(dir);
      return dir;
    }
    if (allocated.has(dir)) throw Error('Local session folder no longer exists');
  }
  return join(workspace, 'sessions', id);
}

export function forgetSessionDirectory(dir: string): void {
  allocated.delete(dir);
}

export function isLocalSession(workspace: string, session: string): boolean {
  return localSessionsRoot(workspace) === dirname(session);
}

// Source lookup, project rules and @mentions retain the selected folder. Shell and
// file tools use a session-specific local cwd for a cloud project. Local checkouts
// explicitly selected by the user keep their own cwd (including git worktrees).
export function executionDirectory(workspace: string, id: string | undefined, selected?: string): string {
  const target = selected || workspace;
  if (!id || !localSessionsRoot(workspace) || (selected && !isSyncPath(selected) && resolve(selected) !== resolve(workspace))) return target;
  const session = resolveSessionDirectory(workspace, id);
  return isLocalSession(workspace, session) ? join(session, 'work') : target;
}
