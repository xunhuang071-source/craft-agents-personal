// One observer per transcript. Keep every mounted row in the DOM for native
// selection, Find and annotation ranges. Never estimate a turn's height.
export function observeChatTurns(viewport: HTMLElement, list: HTMLElement) {
  let turns: HTMLElement[] = []
  const visibility = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
    // Read before writing. The intrinsic fallback measures the content box,
    // whereas IntersectionObserver reports a border box including turn padding.
    const changes = entries.map(entry => {
      const row = entry.target as HTMLElement
      if (entry.isIntersecting || !entry.boundingClientRect.height) return { row, size: null }
      const css = getComputedStyle(row)
      const padding = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom)
      const border = parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth)
      return { row, size: Math.max(0, entry.boundingClientRect.height - padding - border) }
    })
    for (const { row, size } of changes) {
      if (row.parentElement !== list) continue
      if (size == null) row.style.removeProperty('--chat-turn-height')
      else row.style.setProperty('--chat-turn-height', `${size}px`)
      row.toggleAttribute('data-chat-distant', size != null)
    }
  }, { root: viewport, rootMargin: '240px 0px' })

  const reset = (row: HTMLElement) => {
    row.removeAttribute('data-chat-distant')
    row.style.removeProperty('--chat-turn-height')
  }
  const collect = () => {
    const next = Array.from(list.children).filter((el): el is HTMLElement => el.hasAttribute('data-reading-turn'))
    const previous = new Set(turns)
    for (const row of next) if (!previous.delete(row)) visibility?.observe(row)
    for (const row of previous) {
      visibility?.unobserve(row)
      reset(row)
    }
    turns = next
  }
  collect()
  // Only direct child changes affect order. Streaming markdown and highlights
  // can mutate thousands of descendants without invalidating this list.
  const children = new MutationObserver(collect)
  children.observe(list, { childList: true })
  // A split resize reflows text. Release old heights before the next geometry
  // sample. Height-only changes (including each streaming update) do nothing.
  let width: number | undefined
  const resize = new ResizeObserver(([entry]) => {
    const next = entry.contentRect.width
    if (width !== undefined && next !== width && visibility) {
      visibility.disconnect()
      for (const row of turns) {
        reset(row)
        visibility.observe(row)
      }
    }
    width = next
  })
  resize.observe(list)
  return {
    rows: () => turns,
    disconnect() {
      resize.disconnect()
      children.disconnect()
      visibility?.disconnect()
      turns.forEach(reset)
    },
  }
}
