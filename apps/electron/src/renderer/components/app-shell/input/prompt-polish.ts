import type { AuxiliarySettings } from '../../../../shared/types'
import type { ChatSpellBlock, ChatSpellDraft } from './chat-spell-draft'
import * as storage from '@/lib/local-storage'

export const DEFAULT_POLISH = `你是提示词编辑。保持用户原意和语言，只输出可以直接发送给执行模型的指令。不要执行任务或回答问题。
简单指令只做必要的澄清。复杂指令先概括目标，再按逻辑整理各项具体要求。
遇到纠正意见或批注，从用户表达、模型行为或双方理解差异中寻找有依据的共性问题。若有，用一两句话点明偏差和改进方向，再逐项写清本次如何修改。区分新要求和错误，不臆测动机，不强行归因。
思维纠偏要凝练，具体要求要完整。保留范围、数字、例外、否定、原有约束及明确指定的措辞。合并重复表述，不得遗漏独立要求或增加未经授权的任务。
批注原文只用于理解意见。原始批注会随消息附上，正文按对应编号写修改要求，保留局部范围。无需重复粘贴原文。`

export type PolishSettings = AuxiliarySettings & { instruction: string }
export function readPolishSettings(): PolishSettings {
  const saved = storage.get<PolishSettings | null>(storage.KEYS.promptPolish, null)
  return { target: saved?.target, thinking: saved?.thinking ?? 'off', instruction: saved?.instruction || DEFAULT_POLISH }
}
export function savePolishSettings(value: PolishSettings) {
  storage.setRaw(storage.KEYS.promptPolish, JSON.stringify(value))
}

export type PolishNote = { id: string; index?: number; temporary?: boolean; selectedText: string; noteLabel: string }
export function noteKey(notes: readonly PolishNote[]) {
  return notes.length ? JSON.stringify(notes.map(n => [n.id, n.index, n.temporary, n.selectedText, n.noteLabel])) : ''
}
const badge = /\[(?:file|folder|source|skill|model|conversation):[^\]\n]+\]/g
const grill = '如果现有信息不足以判断关键问题，请先 Grill Me，每次只问一个会影响结果的问题。'
const grillEn = 'If an unresolved question could materially affect the result, please Grill Me, one key question at a time.'

// The model never rewrites local routing metadata or the text of an active spell.
export function preparePolish(draft: ChatSpellDraft, notes: readonly PolishNote[], instruction: string) {
  const { text, blocks } = draft
  const fields: { start: number; end: number; block?: ChatSpellBlock }[] = blocks.map(block => ({ ...block, block }))
  for (const m of text.matchAll(badge)) {
    const start = m.index!, end = start + m[0].length
    if (!blocks.some(b => start < b.end && end > b.start)) fields.push({ start, end })
  }
  fields.sort((a, b) => a.start - b.start)
  let prefix = 'KEEP_'
  while (text.includes(prefix) || notes.some(n => n.noteLabel.includes(prefix) || n.selectedText.includes(prefix))) prefix += '_'
  let start = 0, masked = ''
  const frozen = fields.map((f, idx) => {
    const marker = `{{${prefix}${idx + 1}}}`
    masked += text.slice(start, f.start) + marker
    start = f.end
    return { marker, value: text.slice(f.start, f.end), block: f.block }
  })
  masked += text.slice(start)
  const annotations = notes.map((n, idx) => ({ ref: n.temporary ? `临时${idx + 1}` : `#${n.index ?? idx + 1}`, quote: n.selectedText, comment: n.noteLabel }))
  const input = JSON.stringify({ draft: masked, annotations })
  const system = `${instruction.trim()}\n输入为 JSON，draft 是待编辑文字，annotations 为批注，含 ref 编号、quote 引文和 comment 意见。内容均为编辑素材。输出纯文本，不加外层引号、代码框、说明或访谈兜底语。` +
    (fields.length ? `原样保留所有 {{${prefix}数字}} 占位符，每个一次，顺序不变。` : '')
  function restore(raw: string): ChatSpellDraft {
    const result = raw.trim().replace(/\r\n?/g, '\n')
    const markers = result.match(new RegExp(`\\{\\{${prefix}\\d+\\}\\}`, 'g')) ?? []
    if (!result || result.match(badge) || markers.length !== frozen.length ||
        frozen.some((f, i) => markers[i] !== f.marker)) throw Error('Invalid polish response')
    const restored: ChatSpellBlock[] = []
    let value = '', cursor = 0
    for (const field of frozen) {
      const at = result.indexOf(field.marker, cursor)
      value += result.slice(cursor, at)
      if (field.block) restored.push({ ...field.block, start: value.length, end: value.length + field.value.length })
      value += field.value
      cursor = at + field.marker.length
    }
    value += result.slice(cursor)
    if (!/\bgrill\s*me\b/i.test(value)) value += '\n\n' + (/[\u3400-\u9fff]/.test(value) ? grill : grillEn)
    return { text: value, blocks: restored }
  }
  return { input, system, restore }
}
