import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { navigate, routes } from '@/lib/navigate'
import { noteKey, preparePolish, readPolishSettings, type PolishNote } from './prompt-polish'
import type { ChatSpellDraft } from './chat-spell-draft'
import type { RichTextInputHandle } from '@/components/ui/rich-text-input'

export type PolishState = 'empty' | 'idle' | 'pending' | 'active' | 'cached'
export type PolishControl = { toggle: () => void }
export function PolishButton({ state, onClick }: { state: PolishState; onClick: () => void }) {
  const zh = useTranslation().i18n.language.startsWith('zh')
  const label = {
    empty: zh ? '输入文字或添加批注后润色' : 'Enter text or add comments to polish',
    idle: zh ? '润色提示词' : 'Polish prompt',
    pending: zh ? '取消润色' : 'Cancel polish',
    active: zh ? '撤销润色，恢复原文' : 'Undo polish and restore original',
    cached: zh ? '恢复最初的润色稿' : 'Restore generated draft',
  }[state]
  return <button type="button" data-prompt-polish={state} title={label} aria-label={label}
    aria-pressed={state === 'active'} aria-busy={state === 'pending'} disabled={state === 'empty'}
    onMouseDown={e => e.preventDefault()} onClick={onClick}
    className={cn('grid size-[30px] shrink-0 place-items-center rounded-[8px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-45',
      state === 'active' || state === 'pending' ? 'bg-accent/10 text-accent shadow-tinted [--shadow-color:var(--accent-rgb)] hover:bg-accent/15'
        : 'text-foreground/80 shadow-minimal bg-[color-mix(in_srgb,var(--background)_97%,var(--foreground)_3%)] enabled:hover:bg-foreground/5')}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8V5h11v3M8.5 5v15m-3 0h6"/>
      <g className={state === 'pending' ? 'motion-safe:animate-pulse' : undefined}>
        <path d="M18 9c.5 3 1.5 4 4 4.5-2.5.5-3.5 1.5-4 4.5-.5-3-1.5-4-4-4.5 2.5-.5 3.5-1.5 4-4.5Z" fill={state === 'active' ? 'currentColor' : 'none'}/>
        <path d="M19.5 2.5v4m-2-2h4" strokeWidth="1.5"/>
      </g>
    </svg>
  </button>
}

type Pair = { original: ChatSpellDraft; generated: ChatSpellDraft; showing: boolean; notes: string }
// Session changes remount the editor. Retain a small, window-local undo cache only.
const recent = new Map<string, Pair>()
function remember(sessionId: string, value: Pair | null) {
  if (!sessionId) return
  recent.delete(sessionId)
  if (!value) return
  recent.set(sessionId, value)
  if (recent.size > 8) recent.delete(recent.keys().next().value!)
}

type Args = {
  sessionId?: string
  control?: React.Ref<PolishControl>
  report?: (state: PolishState) => void
  draft: ChatSpellDraft
  notes: readonly PolishNote[]
  editor: React.RefObject<RichTextInputHandle | null>
  replace: (next: ChatSpellDraft) => void
  disabled: boolean
}

// Only the original and initial generation are cached. Never send any previous drafts.
export function usePromptPolish({ sessionId = '', control, report, draft, notes, editor, replace, disabled }: Args) {
  const zh = useTranslation().i18n.language.startsWith('zh')
  const key = React.useMemo(() => noteKey(notes), [notes])
  const [initial] = React.useState(() => {
    const old = recent.get(sessionId)
    if (!old || old.notes !== key) return null
    if (old.generated.text === draft.text) return { ...old, showing: true }
    if (old.original.text === draft.text) return { ...old, showing: false }
    return null
  })
  const pair = React.useRef<Pair | null>(initial)
  const pending = React.useRef<string | null>(null)
  const latest = React.useRef(draft)
  const cancel = React.useCallback(() => {
    const id = pending.current
    pending.current = null
    if (id) void window.electronAPI.cancelPromptPolish(id).catch(() => {})
  }, [])
  const clear = React.useCallback(() => {
    cancel()
    pair.current = null
    remember(sessionId, null)
  }, [cancel, sessionId])
  React.useLayoutEffect(() => cancel, [cancel])
  const available = !disabled && Boolean(draft.text.trim() || notes.length)
  React.useLayoutEffect(() => {
    if (draft !== latest.current || disabled) cancel()
    latest.current = draft
    const saved = pair.current
    if (saved) {
      if (draft.text === saved.original.text) saved.showing = false
      else if (draft.text === saved.generated.text) saved.showing = true
      if ((!saved.showing && (draft.text !== saved.original.text || saved.notes !== key)) ||
          (!draft.text && saved.original.text)) clear()
    }
    report?.(!available ? 'empty' : pending.current ? 'pending' : pair.current?.showing ? 'active' : pair.current ? 'cached' : 'idle')
  }, [draft, key, disabled, cancel, available, report, clear])
  React.useLayoutEffect(() => () => cancel(), [key, cancel])

  const toggle = React.useCallback(async () => {
    if (pending.current) { cancel(); report?.('idle'); return }
    if (!available || editor.current?.composing) return
    const saved = pair.current
    if (saved) {
      saved.showing = !saved.showing
      replace(saved.showing ? saved.generated : saved.original)
      return
    }
    const { target, thinking, instruction } = readPolishSettings()
    if (!target) {
      toast.info(zh ? '请在 AI → 辅助模型中选择提示词优化模型' : 'Choose a prompt model under AI → Auxiliary model', {
        action: { label: zh ? '打开设置' : 'Settings', onClick: () => navigate(routes.view.settings('ai')) },
      })
      return
    }
    const id = crypto.randomUUID()
    pending.current = id
    report?.('pending')
    try {
      const { input, system, restore } = preparePolish(draft, notes, instruction)
      const response = await window.electronAPI.polishPrompt(id, input, system, { target, thinking })
      if (pending.current !== id || latest.current !== draft || editor.current?.composing) return
      const generated = restore(response)
      if (generated.text === draft.text) {
        toast.info(zh ? '已是优化后的内容' : 'Draft is already polished')
        return
      }
      pair.current = { original: draft, generated, notes: key, showing: true }
      remember(sessionId, pair.current)
      replace(generated)
    } catch {
      if (pending.current === id) toast.error(zh ? '润色失败，原文已保留。请检查模型连接或引用。' : 'Polish failed. Draft unchanged. Check model and references.')
    } finally {
      if (pending.current === id) {
        pending.current = null
        report?.(pair.current?.showing ? 'active' : 'idle')
      }
    }
  }, [available, cancel, draft, editor, key, notes, replace, report, sessionId, zh])
  React.useImperativeHandle(control, () => ({ toggle }), [toggle])
  return { clear, cancel, pair }
}
