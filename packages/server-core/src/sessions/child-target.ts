/** Resolve only within a live group. Never guess between similarly named workers. */
export function childTarget<T extends { id: string; name?: string; model?: string }>(children: T[], key: string): T {
  const query = key.trim().toLowerCase()
  const exact = children.filter(c => c.id === query)
  const matches = exact.length ? exact : children.filter(c => query && (
    c.name?.trim().toLowerCase() === query || c.model?.toLowerCase() === query ||
    c.model?.toLowerCase().split(/[-/_.]/).includes(query)))
  if (matches.length !== 1) throw new Error('No unique current child. Call get_session_info() and clarify ambiguous targets. Do not search the workspace.')
  return matches[0]!
}
