export const tabs = ['all', 'model', 'skill', 'source', 'conversation'] as const
export type Tab = (typeof tabs)[number]
export const titles = {
  all: '全部',
  model: '模型',
  skill: '技能',
  source: '数据源',
  conversation: '对话',
  file: '文件',
  folder: '文件夹',
}
export type Usage = Record<string, { n: number; at: number }>
export function rank<
  T extends {
    type: string
    id: string
    label: string
    description?: string
    priority?: number
    recent?: number
    image?: boolean
  },
>(items: T[], tab: Tab, q: string, usage: Usage, now = Date.now()) {
  const query = q.trim().toLowerCase()
  const sorted = items
    .flatMap((item) => {
      if (tab !== 'all' && item.type !== tab) return []
      const label = item.label.toLowerCase(),
        haystack = `${label} ${item.id} ${item.description ?? ''}`.toLowerCase()
      const match = !query
        ? 0
        : label === query
          ? 5
          : label.startsWith(query)
            ? 4
            : label.includes(query)
              ? 3
              : haystack.includes(query)
                ? 2
                : 0
      if (query && !match) return []
      const hit = usage[`${item.type}:${item.id}`]
      const age = Math.max(0, now - Math.max(hit?.at ?? 0, item.recent ?? 0)) / 86400000
      return [
        {
          item,
          score:
            match * 100 +
            (item.priority ?? 0) +
            10 / (1 + age) +
            Math.min(10, Math.log2(1 + (hit?.n ?? 0)) * 2),
        },
      ]
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item)
  // Partition after matching so usage, exact hits and interleaving never promote image models.
  const images = sorted.filter(item => item.image)
  const ordinary = sorted.filter(item => !item.image)
  if (tab !== 'all' || query) return ordinary.concat(images)
  const result: T[] = []
  for (let i = 0; i < ordinary.length; i++) {
    if (i >= 2 && ordinary[i].type === result[i - 1].type && ordinary[i].type === result[i - 2].type) {
      let j = i + 1
      while (j < ordinary.length && ordinary[j].type === ordinary[i].type) j++
      if (j === ordinary.length) return result.concat(ordinary.slice(i), images)
      ordinary.splice(i, 0, ...ordinary.splice(j, 1))
    }
    result.push(ordinary[i])
  }
  return result.concat(images)
}
