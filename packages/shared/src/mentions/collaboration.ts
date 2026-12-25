export type Reference = { label: string; id: string } & (
  | { kind: 'model'; connection: string; level?: string }
  | { kind: 'conversation'; from?: string; to?: string; files?: string[]; send?: boolean }
)
export function encodeReference(ref: Reference) {
  return `[${ref.kind}:${encodeURIComponent(JSON.stringify(ref))}]`
}
export function decodeReference(raw: string): Reference | undefined {
  const match = /^\[(model|conversation):([\w%.!~*'()-]{1,32000})\]$/.exec(raw)
  if (!match) return
  try {
    const r = JSON.parse(decodeURIComponent(match[2]!))
    const valid = (s: unknown) =>
      typeof s === 'string' && s.length > 0 && s.length <= 1024 && !/[\x00-\x1f]/.test(s)
    if (!r || r.kind !== match[1] || !valid(r.label) || !valid(r.id)) return
    if (r.kind === 'model') {
      if (
        !valid(r.connection) ||
        (r.level !== undefined && !['off', 'low', 'medium', 'high', 'xhigh', 'max'].includes(r.level))
      )
        return
    } else {
      if (r.send !== undefined && typeof r.send !== 'boolean') return
      if (r.files !== undefined && (!Array.isArray(r.files) || r.files.length > 8 || !r.files.every(valid)))
        return
      if ((r.from !== undefined || r.to !== undefined) && !(valid(r.from) && valid(r.to))) return
    }
    return r as Reference
  } catch {
    return
  }
}
export function references(text: string) {
  return Array.from(text.matchAll(/\[(?:model|conversation):[\w%.!~*'()-]{1,32000}\]/g)).flatMap((m) => {
    const ref = decodeReference(m[0])
    return ref ? [{ ref, raw: m[0], start: m.index! }] : []
  })
}
export function refLabel(ref: Reference) {
  return (
    ref.label +
    (ref.kind === 'model'
      ? ref.level
        ? ` · ${ref.level}`
        : ''
      : ref.send
        ? ' · 发送任务'
        : ref.from || ref.files?.length
          ? ' · 已选内容'
          : '')
  )
}
