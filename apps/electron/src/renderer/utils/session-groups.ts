import type { SessionMeta } from '@/atoms/sessions'

/** Use only sessions visible in the current view. A filtered-out owner cannot hide a matching row. */
export function groupSessionList(items: SessionMeta[]) {
  const byId = new Map(items.map(item => [item.id, item]))
  const children = new Map<string, SessionMeta[]>()
  const nested = new Set<string>()
  for (const item of items) {
    const owner = item.sessionGroupId ? byId.get(item.sessionGroupId) : undefined
    if (!owner || owner.sessionGroupId || owner.workspaceId !== item.workspaceId) continue
    const siblings = children.get(owner.id) ?? []
    siblings.push(item)
    children.set(owner.id, siblings)
    nested.add(item.id)
  }
  const roots = items.filter(item => !nested.has(item.id)).map(root => {
    const members = children.get(root.id)
    if (!members) return root
    // Keep rows in creation order as results arrive. Only the group moves.
    members.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    const lastMessageAt = members.reduce((latest, member) => Math.max(latest, member.lastMessageAt ?? 0), root.lastMessageAt ?? 0)
    return { ...root, lastMessageAt }
  })
  roots.sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0))
  return { roots, children, byId }
}

export function isMovableSession(session: SessionMeta): boolean {
  return !session.hidden && !session.taskDraft && !session.taskNodeId
}

export function canDropIntoSession(source: SessionMeta, target: SessionMeta): boolean {
  return source.id !== target.id && source.sessionGroupId !== target.id && !target.sessionGroupId &&
    source.workspaceId === target.workspaceId && source.projectId === target.projectId &&
    isMovableSession(source) && isMovableSession(target)
}
