export type SavedNote = { messageId: string; annotationId: string; note: string; selectedText: string }
type Save = () => Promise<SavedNote | null>
// Only mounted editors participate. A send can join a save started by an outside press.
const editors = new Map<string, Set<Save>>()
export function registerChatDraft(session: string, save: Save) {
  const group = editors.get(session) ?? new Set<Save>()
  editors.set(session, group)
  group.add(save)
  return () => {
    group.delete(save)
    if (!group.size) editors.delete(session)
  }
}
export function flushChatDrafts(session: string) {
  return Promise.all(Array.from(editors.get(session) ?? [], save => save()))
}
