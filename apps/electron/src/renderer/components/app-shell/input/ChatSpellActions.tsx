import * as React from 'react'
import { ArrowDown, ArrowUp, Check, ChevronDown, WandSparkles, Settings, Pin, Trash2, Plus } from 'lucide-react'
import { useAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { chatSpellsAtom, moveSpell, pinnedFirst, PIN_LIMIT, type ChatSpell } from '@/atoms/chat-spells'
import { findSpellIcon, matchSpellIcon, spellIcons, type SpellIconId } from '@/lib/chat-spell-icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SettingsCard, SettingsCardContent } from '@/components/settings/SettingsCard'
import { SettingsInput } from '@/components/settings/SettingsInput'
import { SettingsTextarea } from '@/components/settings/SettingsTextarea'
import { cn } from '@/lib/utils'

const badgeClass = 'h-[30px] rounded-[8px] px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
const idleBadge = 'text-foreground/80 shadow-minimal bg-[color-mix(in_srgb,var(--background)_97%,var(--foreground)_3%)] hover:bg-foreground/5'
const activeBadge = 'bg-accent/5 text-accent shadow-tinted [--shadow-color:var(--accent-rgb)] hover:bg-accent/10'

const toolButton = 'grid size-7 shrink-0 place-items-center rounded-md hover:bg-foreground/5 focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30'

interface IconPickerProps {
  spell: ChatSpell
  language: 'zh' | 'en'
  onChange: (icon?: SpellIconId) => void
}

function SpellIconOptions({ spell, language, onChange }: IconPickerProps) {
  return spellIcons.map(({ id, Icon, zh, en }) => (
    <DropdownMenuItem key={id} role="menuitemradio" aria-checked={spell.icon === id} onSelect={() => onChange(id)}>
      <Icon aria-hidden="true" />{language === 'zh' ? zh : en}
      {spell.icon === id && <Check className="ml-auto size-3.5" aria-hidden="true" />}
    </DropdownMenuItem>
  ))
}

function SpellIconPicker({ spell, language, onChange }: IconPickerProps) {
  const automatic = React.useMemo(() => matchSpellIcon(spell.name, spell.prompt), [spell.name, spell.prompt])
  const selected = findSpellIcon(spell.icon)
  const { Icon } = selected ?? automatic
  const autoLabel = language === 'zh' ? '自动匹配' : 'Automatic'
  const label = language === 'zh' ? '选择图标' : 'Choose icon'
  const current = selected?.[language] ?? autoLabel
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" title={label} aria-label={`${label} · ${current}`}
          className="mr-auto flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-xs text-foreground/80 hover:bg-foreground/5 focus-visible:ring-1 focus-visible:ring-ring">
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{current}</span>
          <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="z-floating-menu w-40">
        <DropdownMenuItem role="menuitemradio" aria-checked={!selected} onSelect={() => onChange(undefined)}>
          <automatic.Icon aria-hidden="true" />{autoLabel}
          {!selected && <Check className="ml-auto size-3.5" aria-hidden="true" />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <SpellIconOptions spell={spell} language={language} onChange={onChange} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface SpellActionsProps {
  activeSlots: readonly number[]
  onToggle: (slot: number, prompt: string) => void
}

// Radix mounts the list only while the menu is visible. Keep prompt matching off the typing path.
function SpellMenuItems({ spells, activeSlots, onToggle }: SpellActionsProps & { spells: ChatSpell[] }) {
  const { t } = useTranslation()
  return spells.map((spell, index) => {
    const { slot, prompt, pinned } = spell
    const name = spell.name.trim() || t('chatSpells.slot', { number: index + 1 })
    const active = activeSlots.includes(slot)
    const unavailable = !active && !prompt.trim()
    const { Icon } = findSpellIcon(spell.icon) ?? matchSpellIcon(spell.name, prompt)
    return (
      <DropdownMenuItem key={slot} role="menuitemcheckbox" aria-checked={active} disabled={unavailable}
        title={unavailable ? `${name} · ${t('chatSpells.emptyPrompt')}` : name}
        className={cn(active && 'text-accent')} onSelect={() => onToggle(slot, prompt)}>
        <Icon className="size-4 text-current" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {pinned && <Pin className="size-3 text-foreground/40" aria-hidden="true" />}
        {active && <Check className="size-3.5 text-current" aria-hidden="true" />}
      </DropdownMenuItem>
    )
  })
}

export function ChatSpellActions({ activeSlots, onToggle }: SpellActionsProps) {
  const { t, i18n } = useTranslation()
  const zh = i18n.language?.startsWith('zh')
  const [spells, saveSpells] = useAtom(chatSpellsAtom)
  const [draft, setDraft] = React.useState<ChatSpell[] | null>(null)
  const [saveFailed, setSaveFailed] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const listRef = React.useRef<HTMLDivElement>(null)
  const wandRef = React.useRef<HTMLButtonElement>(null)
  const skipMenuFocus = React.useRef(false)
  const hasMenu = spells.length > 0
  const full = (draft?.filter(spell => spell.pinned).length ?? 0) >= PIN_LIMIT

  function addSpell() {
    if (!draft) return
    // Never reuse a deleted index that could still identify a block in another session.
    const slot = Date.now() * 1024 + Math.floor(Math.random() * 1024)
    setDraft([...draft, { slot, name: '', prompt: '', pinned: false }])
    requestAnimationFrame(() => {
      const list = listRef.current
      if (!list) return
      list.scrollTop = list.scrollHeight
      list.querySelectorAll('input')[draft.length]?.focus()
    })
  }

  React.useEffect(() => {
    if (!hasMenu) setMenuOpen(false)
  }, [hasMenu])

  function openEditor() {
    setSaveFailed(false)
    setDraft(spells)
  }

  function changeSpell(slot: number, patch: Partial<Omit<ChatSpell, 'slot'>>) {
    setDraft(current => {
      if (!current) return null
      const next = current.map(spell => spell.slot === slot ? { ...spell, ...patch } : spell)
      return patch.pinned === undefined ? next : pinnedFirst(next)
    })
  }

  function followSpell(button: HTMLButtonElement) {
    requestAnimationFrame(() => {
      const fieldset = button.closest('fieldset')
      fieldset?.scrollIntoView({ block: 'nearest' })
      const target = button.disabled ? fieldset?.querySelector<HTMLButtonElement>('[data-move]:enabled') : button
      target?.focus({ preventScroll: true })
    })
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!draft) return
    try {
      saveSpells(draft.map(spell => ({ ...spell, name: spell.name.trim() })))
      setDraft(null)
    } catch {
      setSaveFailed(true)
    }
  }

  const wand = (
    <button
      ref={wandRef}
      type="button"
      data-chat-spell-wand
      data-active={activeSlots.length > 0}
      aria-label={t(hasMenu ? 'chatSpells.menu' : 'chatSpells.edit')}
      title={t(hasMenu ? 'chatSpells.menu' : 'chatSpells.edit')}
      onClick={hasMenu ? undefined : openEditor}
      className={cn(badgeClass, activeSlots.length ? activeBadge : idleBadge, 'flex shrink-0 w-[30px] items-center justify-center px-0')}
    >
      <WandSparkles className="size-3.5" aria-hidden="true" />
    </button>
  )

  return (
    <div className="flex h-[30px] shrink-0 items-center">
      {hasMenu ? (
        <DropdownMenu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>{wand}</DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" className="flex w-60 max-w-[90vw] flex-col overflow-hidden"
            onKeyDownCapture={event => {
              if (event.key === 'Escape') setMenuOpen(false)
            }}
            onCloseAutoFocus={event => {
              if (skipMenuFocus.current) event.preventDefault()
              skipMenuFocus.current = false
            }}>
            <div className="min-h-0 max-h-72 overflow-y-auto">
              <SpellMenuItems spells={spells} activeSlots={activeSlots} onToggle={(slot, prompt) => {
                skipMenuFocus.current = true
                onToggle(slot, prompt)
              }} />
            </div>
            <DropdownMenuSeparator className="shrink-0" />
            <DropdownMenuItem className="shrink-0" aria-label={t('chatSpells.manage')} onSelect={() => {
              skipMenuFocus.current = true
              openEditor()
            }}>
              <Settings className="size-4" aria-hidden="true" />{t('chatSpells.manage')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : wand}
      <Dialog open={draft !== null} onOpenChange={open => { if (!open) setDraft(null) }}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[560px]" aria-describedby={undefined} onCloseAutoFocus={event => {
          event.preventDefault()
          wandRef.current?.focus()
        }}>
          <DialogHeader className="border-b border-border/50 px-5 py-4 pr-12">
            <DialogTitle className="flex items-center gap-2 text-base">
              <WandSparkles aria-hidden="true" className="size-4 text-accent" />
              {t('chatSpells.edit')}
            </DialogTitle>
          </DialogHeader>
          <form className="flex min-h-0 flex-col" onSubmit={save}>
            <div ref={listRef} className="grid max-h-[62dvh] gap-3 overflow-y-auto bg-muted/20 px-5 py-4">
              {draft?.map((spell, index) => (
                <SettingsCard key={spell.slot} className="overflow-visible">
                  <SettingsCardContent>
                    <fieldset className="min-w-0 space-y-3">
                      <legend className="sr-only">{t('chatSpells.slot', { number: index + 1 })}</legend>
                      <div className="flex items-center justify-end gap-1">
                        <SpellIconPicker spell={spell} language={zh ? 'zh' : 'en'} onChange={icon => changeSpell(spell.slot, { icon })} />
                        {([-1, 1] as const).map(direction => {
                          const Arrow = direction === -1 ? ArrowUp : ArrowDown
                          const label = direction === -1 ? (zh ? '上移' : 'Move up') : (zh ? '下移' : 'Move down')
                          return (
                            <button key={direction} type="button" data-move={direction} title={label} aria-label={label} className={toolButton}
                              disabled={draft[index + direction]?.pinned !== spell.pinned}
                              onClick={event => {
                                setDraft(moveSpell(draft, index, direction))
                                followSpell(event.currentTarget)
                              }}>
                              <Arrow className="size-3.5" aria-hidden="true" />
                            </button>
                          )
                        })}
                        <span title={t(!spell.pinned && full ? 'chatSpells.limit' : spell.pinned ? 'chatSpells.unpin' : 'chatSpells.pin')}>
                          <button type="button" aria-label={t(spell.pinned ? 'chatSpells.unpin' : 'chatSpells.pin')} aria-pressed={spell.pinned}
                            disabled={!spell.pinned && full} onClick={event => {
                              changeSpell(spell.slot, { pinned: !spell.pinned })
                              followSpell(event.currentTarget)
                            }} className={cn(toolButton, 'aria-pressed:text-accent')}>
                            <Pin className="size-3.5" aria-hidden="true" />
                          </button>
                        </span>
                        <button type="button" title={t('chatSpells.remove')} aria-label={t('chatSpells.remove')}
                          className={cn(toolButton, 'hover:text-destructive')}
                          onClick={() => setDraft(draft.filter(item => item.slot !== spell.slot))}>
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <SettingsInput label={t('chatSpells.name')} value={spell.name} onChange={name => changeSpell(spell.slot, { name })} />
                      <SettingsTextarea label={t('chatSpells.prompt')} rows={3} className="[&_textarea]:min-h-[76px]" value={spell.prompt} onChange={prompt => changeSpell(spell.slot, { prompt })} />
                    </fieldset>
                  </SettingsCardContent>
                </SettingsCard>
              ))}
            </div>
            <DialogFooter className="border-t border-border/50 bg-background px-5 py-3">
              <Button type="button" variant="ghost" className="mr-auto" onClick={addSpell}><Plus className="size-4" />{t('chatSpells.add')}</Button>
              {saveFailed && <p role="alert" className="mr-auto self-center text-sm text-destructive">{t('chatSpells.saveFailed')}</p>}
              <Button type="button" variant="outline" onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
              <Button type="submit">{t('common.save')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
