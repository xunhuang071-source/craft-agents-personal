import * as React from 'react'
import { WandSparkles, Settings, Pin, Trash2, Plus } from 'lucide-react'
import { useAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { chatSpellsAtom, PIN_LIMIT, type ChatSpell } from '@/atoms/chat-spells'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { SettingsCard, SettingsCardContent, SettingsInput, SettingsTextarea } from '@/components/settings'
import { cn } from '@/lib/utils'

const badgeClass = 'h-[30px] rounded-[8px] px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
const idleBadge = 'text-foreground/80 shadow-minimal bg-[color-mix(in_srgb,var(--background)_97%,var(--foreground)_3%)] hover:bg-foreground/5'
const activeBadge = 'bg-accent/5 text-accent shadow-tinted [--shadow-color:var(--accent-rgb)] hover:bg-accent/10'

export function ChatSpellActions({ activeSlots, onToggle }: {
  activeSlots: readonly number[]
  onToggle: (slot: number, prompt: string) => void
}) {
  const { t } = useTranslation()
  const [spells, saveSpells] = useAtom(chatSpellsAtom)
  const [draft, setDraft] = React.useState<ChatSpell[] | null>(null)
  const [saveFailed, setSaveFailed] = React.useState(false)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const listRef = React.useRef<HTMLDivElement>(null)
  const wandRef = React.useRef<HTMLButtonElement>(null)
  const skipMenuFocus = React.useRef(false)
  const namedSpells = spells.map((spell, index) => ({
    ...spell, active: activeSlots.includes(spell.slot),
    name: spell.name.trim() || t('chatSpells.slot', { number: index + 1 }),
  }))
  const pinned = namedSpells.filter(spell => spell.pinned)
  const more = namedSpells.filter(spell => !spell.pinned)
  const hasMenu = more.length > 0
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

  function changeSpell(slot: number, field: 'name' | 'prompt' | 'pinned', value: string | boolean) {
    setDraft(current => current?.map((spell, index) => index === slot ? { ...spell, [field]: value } : spell) ?? null)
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
    <div className="flex h-[30px] min-w-[30px] flex-1 items-center justify-end gap-2">
      {pinned.length > 0 && <div className="grid min-w-0 grid-flow-col auto-cols-fr gap-2 overflow-hidden p-0.5">
        {pinned.map(({ name, prompt, slot, active }) => {
          const label = name
          const unavailable = !active && !prompt.trim()
          return (
            <button
              key={slot}
              type="button"
              title={unavailable ? `${label} · ${t('chatSpells.emptyPrompt')}` : label}
              aria-disabled={unavailable}
              aria-pressed={active}
              className={cn(badgeClass, active ? activeBadge : idleBadge, 'min-w-0 max-w-36 truncate text-center aria-disabled:opacity-50')}
              onClick={() => { if (!unavailable) onToggle(slot, prompt) }}
            >
              {label}
            </button>
          )
        })}
      </div>}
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
              {more.map(({ name, prompt, slot, active }) => (
                <DropdownMenuCheckboxItem
                  key={slot}
                  checked={active}
                  disabled={!active && !prompt.trim()}
                  title={name} className={cn(active && 'text-accent')}
                  onSelect={() => {
                    skipMenuFocus.current = true
                    onToggle(slot, prompt)
                  }}
                >
                  <span className="truncate">{name}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </div>
            <DropdownMenuSeparator className="shrink-0" />
            <DropdownMenuItem className="size-7 shrink-0 self-end justify-center p-0" title={t('chatSpells.manage')} aria-label={t('chatSpells.manage')} onSelect={() => {
              skipMenuFocus.current = true
              openEditor()
            }}><Settings className="size-3.5" /></DropdownMenuItem>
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
              {draft?.map((spell, slot) => (
                <SettingsCard key={spell.slot} className="overflow-visible">
                  <SettingsCardContent>
                    <fieldset className="min-w-0 space-y-3">
                      <legend className="sr-only">{t('chatSpells.slot', { number: slot + 1 })}</legend>
                      <div className="flex items-center justify-end gap-1">
                        <span title={t(!spell.pinned && full ? 'chatSpells.limit' : spell.pinned ? 'chatSpells.unpin' : 'chatSpells.pin')}>
                          <button type="button" aria-label={t(spell.pinned ? 'chatSpells.unpin' : 'chatSpells.pin')} aria-pressed={spell.pinned}
                            disabled={!spell.pinned && full} onClick={() => changeSpell(slot, 'pinned', !spell.pinned)}
                            className="grid size-7 place-items-center rounded-md hover:bg-foreground/5 aria-pressed:text-accent disabled:pointer-events-none disabled:opacity-30">
                            <Pin className={cn('size-3.5', spell.pinned && 'fill-current')} />
                          </button>
                        </span>
                        <button type="button" title={t('chatSpells.remove')} aria-label={t('chatSpells.remove')}
                          className="grid size-7 place-items-center rounded-md hover:bg-foreground/5 hover:text-destructive"
                          onClick={() => setDraft(draft.filter(item => item.slot !== spell.slot))}>
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                      <SettingsInput label={t('chatSpells.name')} value={spell.name} onChange={value => changeSpell(slot, 'name', value)} />
                      <SettingsTextarea label={t('chatSpells.prompt')} rows={3} className="[&_textarea]:min-h-[76px]" value={spell.prompt} onChange={value => changeSpell(slot, 'prompt', value)} />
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
