import {
  BriefcaseBusiness, CodeXml, FileText, Focus, Languages, LayoutGrid, Lightbulb,
  ListChecks, MessageCircleQuestionMark, Mic, Presentation, Sparkles, SquarePen,
} from 'lucide-react'

const genericIcon = { id: 'sparkles', Icon: Sparkles, zh: '通用', en: 'General', pattern: null } as const

export const spellIcons = [
  { id: 'question', Icon: MessageCircleQuestionMark, zh: '提问', en: 'Question', pattern: /grill[\s_-]*me\b|追问|逐一提问|质询|苏格拉底式/i },
  { id: 'grid', Icon: LayoutGrid, zh: '分类', en: 'Categories', pattern: /mece\b|相互独立.{0,6}完全穷尽|不重不漏|mutually exclusive/i },
  { id: 'briefcase', Icon: BriefcaseBusiness, zh: '管理', en: 'Management', pattern: /管理[者层]?.{0,5}(视角|角度|视野)|(?:management|executive) (?:perspective|view)/i },
  { id: 'focus', Icon: Focus, zh: '对齐', en: 'Alignment', pattern: /(?:视角|观点|认知).{0,4}对齐|对齐.{0,4}(?:视角|观点|认知)|align.{0,12}perspectives?/i },
  { id: 'bulb', Icon: Lightbulb, zh: '易懂', en: 'Clarity', pattern: /通俗|易懂|大白话|说人话|深入浅出|plain (?:language|english)|\beli5\b/i },
  { id: 'slides', Icon: Presentation, zh: '演示', en: 'Slides', pattern: /pptx?\b|powerpoint|幻灯片|演示文稿|\bslides?\b/i },
  { id: 'mic', Icon: Mic, zh: '演讲', en: 'Speech', pattern: /电梯时刻|演讲|电梯演说|elevator pitch/i },
  { id: 'languages', Icon: Languages, zh: '翻译', en: 'Translation', pattern: /翻译|英译|中译|\btranslat(?:e|ion)\b/i },
  { id: 'pen', Icon: SquarePen, zh: '写作', en: 'Writing', pattern: /写作|润色|改写|\brewrite\b/i },
  { id: 'checklist', Icon: ListChecks, zh: '清单', en: 'Checklist', pattern: /清单|待办|\b(?:checklist|todo)\b/i },
  { id: 'code', Icon: CodeXml, zh: '代码', en: 'Code', pattern: /代码|编程|\b(?:code|debug)\b/i },
  { id: 'document', Icon: FileText, zh: '文档', en: 'Document', pattern: /摘要|总结|纪要|\b(?:summary|summarize)\b/i },
  genericIcon,
] as const

export type SpellIconId = typeof spellIcons[number]['id']

export function findSpellIcon(id: unknown) {
  return spellIcons.find(icon => icon.id === id)
}

export function matchSpellIcon(name: string, prompt: string) {
  return spellIcons.find(icon => icon.pattern?.test(name))
    ?? spellIcons.find(icon => icon.pattern?.test(prompt))
    ?? genericIcon
}
