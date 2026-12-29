import { preferredLevel, rememberLevel } from '@/lib/model-thinking'
import { MentionEffort } from './mention-effort'
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { Bot, Image as ImageIcon, MessagesSquare } from 'lucide-react'
import { rank, tabs, titles, type Tab, type Usage } from '@/lib/mention-ranking'
import { encodeReference, type Reference } from '@craft-agent/shared/mentions'
import { SkillAvatar } from '@/components/ui/skill-avatar'
import { SourceAvatar } from '@/components/ui/source-avatar'
import type { LoadedSkill, LoadedSource } from '../../../shared/types'
import { AGENTS_PLUGIN_NAME } from '@craft-agent/shared/skills/types'

// ============================================================================
// Types
// ============================================================================

export type MentionItemType = 'skill' | 'source' | 'file' | 'folder' | 'conversation' | 'model'

export interface MentionItem {
  id: string
  type: MentionItemType
  label: string
  description?: string
  refData?: Reference
  levels?: string[]
  image?: boolean
  priority?: number
  recent?: number
  status?: string
  // Type-specific data
  skill?: LoadedSkill
  source?: LoadedSource
  file?: { path: string; type: 'file' | 'directory'; relativePath: string }
}

export interface MentionSection {
  id: string
  label: string
  items: MentionItem[]
}

export interface InlineMentionMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sections: MentionSection[]
  onSelect: (item: MentionItem) => void
  filter?: string
  position: { x: number; y: number }
  workspaceId?: string
  maxWidth?: number
  className?: string
  /** Whether file search is in progress */
  isSearching?: boolean
}

// ============================================================================
// Shared Styles
// ============================================================================

const MENU_CONTAINER_STYLE = 'overflow-hidden rounded-[8px] bg-background text-foreground shadow-modal-small'
const MENU_LIST_STYLE = 'max-h-[240px] overflow-y-auto py-1'
const MENU_ITEM_STYLE =
  'flex cursor-pointer select-none items-center gap-3 rounded-[6px] mx-1 px-2 py-1.5 text-[13px]'
const MENU_ITEM_SELECTED = 'bg-foreground/5'
// Type badge shown to the right of each item label (e.g. "Skill", "Source")
const MENU_TYPE_BADGE =
  'rounded-[4px] shadow-minimal bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground shrink-0'
export function isValidMentionTrigger(textBeforeCursor: string, atPosition: number): boolean {
  if (atPosition < 0) return false
  if (atPosition === 0) return true
  const charBefore = textBeforeCursor[atPosition - 1]
  if (charBefore === undefined) return false
  // Allow whitespace or opening brackets/quotes before @
  return /[\s\p{Script=Han}，。！？：、（]/u.test(charBefore) || /[("']/.test(charBefore)
}

// ============================================================================
// InlineMentionMenu Component
// ============================================================================

export function InlineMentionMenu({
  open,
  onOpenChange,
  sections,
  onSelect,
  filter = '',
  position,
  workspaceId,
  maxWidth = 280,
  className,
}: InlineMentionMenuProps) {
  const { t } = useTranslation()
  const menuRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const [selectedIndex, setSelectedIndex] = React.useState(0)
  const focusOwner = React.useRef<HTMLElement | null>(null)
  React.useEffect(() => {
    if (open) focusOwner.current = document.activeElement as HTMLElement
  }, [open])
  const [tab, setTab] = React.useState<Tab>('all')
  const [, refresh] = React.useReducer((n) => n + 1, 0)
  const key = `craft.mentions.usage.${workspaceId}`
  let usage: Usage = {}
  if (open)
    try {
      usage = JSON.parse(localStorage.getItem(key) || '{}') ?? {}
    } catch {}
  const [images, setImages] = React.useState<MentionItem[]>([])
  React.useEffect(() => {
    if (!open || !window.electronAPI?.getImageModels) return
    let active = true
    window.electronAPI.getImageModels().then(({ models }) => {
      if (active) setImages(models.map(id => {
        const label = id.split('/').slice(1).join('/')
        return { id: `image:${id}`, label, description: id, type: 'model', image: true,
          refData: { kind: 'model', id, label, connection: 'magpie', image: true } }
      }))
    }).catch(() => { if (active) setImages([]) })
    return () => { active = false }
  }, [open])
  const flatItems = open
    ? rank(
        sections.flatMap((s) => s.items).concat(images),
        tab,
        filter,
        usage,
      )
    : []
  const pick = (item: MentionItem) => {
    const id = `${item.type}:${item.id}`
    usage[id] = { n: (usage[id]?.n ?? 0) + 1, at: Date.now() }
    try {
      localStorage.setItem(
        key,
        JSON.stringify(
          Object.fromEntries(
            Object.entries(usage)
              .sort((a, b) => b[1].at - a[1].at)
              .slice(0, 300),
          ),
        ),
      )
    } catch {}
    const ref = item.refData
    onSelect(ref?.kind === 'model' && !ref.image ? { ...item, refData: { ...ref, level: preferred(item) } } : item)
    onOpenChange(false)
  }
  React.useEffect(() => {
    if (!open) setTab('all')
  }, [open])
  React.useEffect(() => setSelectedIndex(0), [filter, tab, open])
  React.useEffect(() => {
    if (!open) return
    const handle = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        document.querySelector('[data-mention-effort][data-state=open]') ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey
      )
        return
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key))
        return
      e.preventDefault()
      e.stopPropagation()
      const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1
      if (e.key === 'Escape') onOpenChange(false)
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        setTab(tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length])
      else if (flatItems.length && e.key.startsWith('Arrow'))
        setSelectedIndex((selectedIndex + step + flatItems.length) % flatItems.length)
      else if (flatItems[selectedIndex]) pick(flatItems[selectedIndex])
    }
    document.addEventListener('keydown', handle, true)
    return () => document.removeEventListener('keydown', handle, true)
  })
  // Close on click outside
  React.useEffect(() => {
    if (!open) return

    const handleClickOutside = (e: MouseEvent) => {
      if ((e.target as Element)?.closest?.('[data-mention-effort]')) return
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onOpenChange(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [open, onOpenChange])

  // Scroll selected item into view when navigating with keyboard
  React.useEffect(() => {
    if (!listRef.current) return
    const selectedEl = listRef.current.querySelector('[data-selected="true"]')
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedIndex])

  if (!open) return null

  // Calculate bottom position from window height (menu appears above cursor)
  const bottomPosition = typeof window !== 'undefined' ? window.innerHeight - Math.round(position.y) + 8 : 0

  return (
    <div
      ref={menuRef}
      data-inline-menu
      className={cn('fixed z-dropdown', MENU_CONTAINER_STYLE, className)}
      style={{
        left: Math.max(4, Math.min(window.innerWidth - maxWidth - 4, Math.round(position.x) - 10)),
        bottom: Math.max(4, Math.min(window.innerHeight - 300, bottomPosition)),
        width: maxWidth,
        maxWidth,
      }}
    >
      <div
        role="tablist"
        className="flex items-center px-1.5 py-1 border-b border-foreground/10"
        onMouseDown={(e) => e.preventDefault()}
      >
        {tabs.map((id) => (
          <button
            type="button"
            key={id}
            role="tab"
            aria-selected={id === tab}
            onClick={() => setTab(id)}
            className={cn(
              'flex-1 rounded-[5px] text-[12px] py-1 whitespace-nowrap',
              tab === id
                ? 'bg-foreground/10 text-foreground font-medium'
                : 'text-muted-foreground hover:bg-foreground/5',
            )}
          >
            {titles[id]}
          </button>
        ))}
      </div>
      <div ref={listRef} className={MENU_LIST_STYLE} role="listbox">
        {!flatItems.length && (
          <div className="px-3 py-2 text-xs text-muted-foreground">{t('chat.noResults')}</div>
        )}
        {flatItems.map((item, i) => (
          <div
            role="option"
            key={item.type + item.id}
            data-selected={i === selectedIndex}
            aria-selected={i === selectedIndex}
            title={item.description || item.label}
            onMouseDown={(e) => {
              if (!(e.target as Element).closest('[data-mention-effort]')) e.preventDefault()
            }}
            onMouseEnter={() => setSelectedIndex(i)}
            onClick={() => pick(item)}
            className={cn(MENU_ITEM_STYLE, i === selectedIndex && MENU_ITEM_SELECTED)}
          >
            <div className="flex flex-1 min-w-0 items-center gap-2.5">
              {item.skill ? (
                <SkillAvatar skill={item.skill} size="sm" workspaceId={workspaceId} />
              ) : item.source ? (
                <SourceAvatar source={item.source} size="sm" />
              ) : item.type === 'model' ? (
                item.image ? <ImageIcon size={15} className="shrink-0" /> : <Bot size={15} className="shrink-0" />
              ) : (
                <MessagesSquare size={15} className="shrink-0" />
              )}
              <span className="truncate">{item.label}</span>
            </div>
            {tab === 'model' ? (
              item.levels?.length ? (
                <MentionEffort
                  levels={item.levels}
                  value={preferred(item)}
                  select={(level) => {
                    remember(item.id, level)
                    refresh()
                  }}
                  restore={() => focusOwner.current?.focus({ preventScroll: true })}
                />
              ) : null
            ) : (
              <span className={MENU_TYPE_BADGE}>
                {tab === 'conversation' ? item.status : titles[item.type]}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
export function remember(id: string, level: string) {
  rememberLevel('mention', id, level)
}
function preferred(item: MentionItem) {
  return preferredLevel('mention', item.id, item.levels)
}
export interface MentionInputElement {
  getBoundingClientRect: () => DOMRect
  getCaretRect?: () => DOMRect | null
  value: string
  selectionStart: number
}

export interface UseInlineMentionOptions {
  /** Ref to input element (textarea or RichTextInput handle) */
  inputRef: React.RefObject<MentionInputElement | null>
  skills: LoadedSkill[]
  sources: LoadedSource[]
  /** Base path for file search (working directory) */
  extra?: MentionItem[]
  onSelect: (item: MentionItem) => void
  /** Workspace ID for fully-qualified skill names */
  workspaceId?: string
}

export interface UseInlineMentionReturn {
  isOpen: boolean
  filter: string
  position: { x: number; y: number }
  sections: MentionSection[]
  /** Whether file search is in progress */
  isSearching: boolean
  handleInputChange: (value: string, cursorPosition: number) => void
  close: () => void
  handleSelect: (item: MentionItem) => { value: string; cursorPosition: number }
}

export function useInlineMention({
  inputRef,
  skills,
  sources,
  extra,
  onSelect,
  workspaceId,
}: UseInlineMentionOptions): UseInlineMentionReturn {
  const [isOpen, setIsOpen] = React.useState(false)
  const [filter, setFilter] = React.useState('')
  const [position, setPosition] = React.useState({ x: 0, y: 0 })
  const [atStart, setAtStart] = React.useState(-1)
  const currentInputRef = React.useRef({ value: '', cursorPosition: 0 })
  const sections = React.useMemo((): MentionSection[] => {
    const result: MentionSection[] = []

    // Skills section
    if (skills.length > 0) {
      result.push({
        id: 'skills',
        label: 'Skills',
        items: skills.map((skill) => ({
          id: skill.slug,
          type: 'skill' as const,
          label: skill.metadata.name,
          description: skill.metadata.description,
          skill,
        })),
      })
    }

    // Sources section
    if (sources.length > 0) {
      result.push({
        id: 'sources',
        label: 'Sources',
        items: sources
          .filter((source) => source.config.slug && source.config.name)
          .map((source) => ({
            id: source.config.slug,
            type: 'source' as const,
            label: source.config.name,
            description: source.config.tagline,
            source,
          })),
      })
    }

    if (extra) result.unshift({ id: 'references', label: 'References', items: extra })
    return result
  }, [skills, sources, extra])
  const close = React.useCallback(() => {
    setIsOpen(false)
    setFilter('')
    setAtStart(-1)
  }, [])
  const handleInputChange = React.useCallback(
    (value: string, cursorPosition: number) => {
      currentInputRef.current = { value, cursorPosition }
      const prefix = value.slice(0, cursorPosition),
        start = prefix.lastIndexOf('@'),
        q = prefix.slice(start + 1)
      if (!isValidMentionTrigger(prefix, start) || q.length > 100 || /[\n\r[\]@]/.test(q)) {
        close()
        return
      }
      setAtStart(start)
      setFilter(q)
      setIsOpen(true)
      const rect = inputRef.current?.getCaretRect?.() ?? inputRef.current?.getBoundingClientRect()
      if (rect) setPosition({ x: rect.x, y: rect.y })
    },
    [inputRef, close],
  )
  const handleSelect = React.useCallback(
    (item: MentionItem): { value: string; cursorPosition: number } => {
      let result = ''
      let newCursorPosition = 0

      if (atStart >= 0) {
        const { value: currentValue, cursorPosition } = currentInputRef.current
        const before = currentValue.slice(0, atStart)
        const after = currentValue.slice(cursorPosition)

        const buildMentionText = (kind: 'skill' | 'source' | 'file' | 'folder', value: string): string =>
          '[' + kind + ':' + value + '] '

        // Build the mention text based on type using bracket syntax.
        // Skills use fully-qualified names (workspaceId:slug) because the SDK's
        // Skill tool requires this format to resolve workspace-scoped skills.
        let mentionText: string
        if (item.refData) mentionText = encodeReference(item.refData) + ' '
        else if (item.type === 'skill') {
          // Plugin name depends on which tier the skill came from:
          //   workspace → workspaceId, project/global → ".agents"
          const pluginName = item.skill?.source === 'workspace' ? workspaceId : AGENTS_PLUGIN_NAME
          const qualifiedName = pluginName ? `${pluginName}:${item.id}` : item.id
          mentionText = buildMentionText('skill', qualifiedName)
        } else if (item.type === 'source') {
          mentionText = buildMentionText('source', item.id)
        } else if (item.type === 'file') {
          // Use relative path for file mentions
          mentionText = buildMentionText('file', item.file?.relativePath || item.id)
        } else if (item.type === 'folder') {
          mentionText = buildMentionText('folder', item.file?.relativePath || item.id)
        } else {
          mentionText = buildMentionText('skill', item.id)
        }

        result = before + mentionText + after
        newCursorPosition = before.length + mentionText.length
      }

      onSelect(item)
      close()
      return { value: result, cursorPosition: newCursorPosition }
    },
    [onSelect, atStart, workspaceId, close],
  )
  return { isOpen, filter, position, sections, isSearching: false, handleInputChange, close, handleSelect }
}
