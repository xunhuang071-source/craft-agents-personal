import { describe, it, expect } from 'bun:test'
import type { LabelConfig } from '../types.ts'
import {
  autoLabelMatchToEntry,
  collectAutoLabelRules,
  collectSemanticAutoLabelRules,
  evaluateAutoLabels,
  semanticRuleEntry,
} from './evaluator.ts'
import { validateSemanticAutoLabelRule } from './validation.ts'

const LABELS: LabelConfig[] = [
  {
    id: 'linear-issue',
    name: 'Linear Issue',
    valueType: 'string',
    autoRules: [{ pattern: '\\b([A-Z]{2,5}-\\d+)\\b', valueTemplate: '$1' }],
  },
  {
    id: 'billing',
    name: 'Billing',
    autoRules: [{ semantic: 'Is the user asking about billing, invoices or charges?' }],
  },
  {
    id: 'area',
    name: 'Area',
    valueType: 'string',
    children: [
      {
        id: 'mobile',
        name: 'Mobile',
        autoRules: [{ semantic: 'Is this about the iOS or Android app?', threshold: 0.6, value: 'mobile-app' }],
      },
    ],
  },
]

describe('auto-label rules: regex path stays synchronous and ignores semantic rules', () => {
  it('collects both kinds but evaluates only regex rules synchronously', () => {
    expect(collectAutoLabelRules(LABELS)).toHaveLength(3)
    expect(collectSemanticAutoLabelRules(LABELS).map(r => r.label.id)).toEqual(['billing', 'mobile'])
    const matches = evaluateAutoLabels('Please look at CRA-123, my invoice is wrong', LABELS)
    expect(matches).toEqual([{ labelId: 'linear-issue', value: 'CRA-123', matchedText: 'CRA-123', via: 'regex' }])
  })

  it('formats entries: regex keeps the historical id::value form, semantic plain matches use the bare id', () => {
    expect(autoLabelMatchToEntry({ labelId: 'linear-issue', value: 'CRA-1', matchedText: 'CRA-1', via: 'regex' })).toBe('linear-issue::CRA-1')
    // empty regex capture → unchanged legacy form, so existing sessions do not get duplicate chips
    expect(autoLabelMatchToEntry({ labelId: 'budget', value: '', matchedText: 'budget:', via: 'regex' })).toBe('budget::')
    expect(autoLabelMatchToEntry({ labelId: 'budget', value: '', matchedText: 'budget:' })).toBe('budget::')
    expect(autoLabelMatchToEntry({ labelId: 'billing', value: '', matchedText: 'q', via: 'semantic' })).toBe('billing')
    expect(autoLabelMatchToEntry({ labelId: 'area', value: 'mobile-app', matchedText: 'q', via: 'semantic' })).toBe('area::mobile-app')
  })

  it('treats a hybrid pattern+semantic rule as a regex rule everywhere', () => {
    const hybrid: LabelConfig[] = [{ id: 'h', name: 'H', autoRules: [{ pattern: 'foo', semantic: 'Is it foo?' } as never] }]
    expect(collectSemanticAutoLabelRules(hybrid)).toHaveLength(0)
    expect(evaluateAutoLabels('foo bar', hybrid)).toHaveLength(1)
  })
})

describe('validateSemanticAutoLabelRule', () => {
  it('accepts a plain question and flags bad thresholds', () => {
    expect(validateSemanticAutoLabelRule({ semantic: 'Is the user asking about billing?' }).valid).toBe(true)
    expect(validateSemanticAutoLabelRule({ semantic: '' }).valid).toBe(false)
    expect(validateSemanticAutoLabelRule({ semantic: 'Is it urgent?', threshold: 1.2 }).valid).toBe(false)
    expect(validateSemanticAutoLabelRule({ semantic: 'Is it urgent?', threshold: 0 }).valid).toBe(false)
    expect(validateSemanticAutoLabelRule({ semantic: 'Is it urgent?', threshold: 0.3 }).warnings.length).toBeGreaterThan(0)
    expect(validateSemanticAutoLabelRule({ semantic: 'billing stuff' }).warnings.length).toBeGreaterThan(0)
    expect(validateSemanticAutoLabelRule({ semantic: 'Is it urgent?', value: 5 as unknown as string }).valid).toBe(false)
  })
})
