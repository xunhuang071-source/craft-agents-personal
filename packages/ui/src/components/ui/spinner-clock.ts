// All visible grids in a document share one tick. Continuous CSS transform
// animations otherwise keep the entire translucent Electron surface compositing.
const visible = new Set<HTMLElement>()
const offsets = [2,3,4,1,2,3,0,1,2]
let timer: ReturnType<typeof setInterval> | undefined
let observer: IntersectionObserver | undefined
let motion: MediaQueryList | undefined
let mounted = 0

function paint() {
  const t = performance.now()
  const scales = Array.from({length:5}, (_,i) => {
    const phase = (t + 1300 - i * 100) % 1300
    const x = Math.min(1, Math.abs(phase / 455 - 1))
    return `scale(${(.5 * x * x * (3 - 2 * x)).toFixed(3)})`
  })
  for (const grid of visible) {
    for (let i=0; i<offsets.length; i++) {
      const cell = grid.children[i] as HTMLElement | undefined
      if (cell) cell.style.transform = scales[offsets[i]!]!
    }
  }
}
function sync() {
  if (!visible.size || document.hidden || motion?.matches) {
    clearInterval(timer)
    timer = undefined
  } else if (!timer) {
    paint()
    timer = setInterval(paint, 80)
  }
}
export function watchSpinner(grid: HTMLElement) {
  if (typeof IntersectionObserver === 'undefined' || !window.matchMedia) return
  if (!mounted++) {
    motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    motion.addEventListener('change', sync)
    document.addEventListener('visibilitychange', sync)
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const node = entry.target as HTMLElement
        if (entry.isIntersecting && node.isConnected) visible.add(node)
        else visible.delete(node)
      }
      sync()
    })
  }
  observer!.observe(grid)
  return () => {
    observer?.unobserve(grid)
    visible.delete(grid)
    if (!--mounted) {
      observer?.disconnect()
      observer = undefined
      motion?.removeEventListener('change', sync)
      document.removeEventListener('visibilitychange', sync)
    }
    sync()
  }
}
