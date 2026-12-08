import * as React from 'react'
import { WandSparkles } from 'lucide-react'
import { useAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { chatSpellsAtom, type ChatSpell } from '@/atoms/chat-spells'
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
  const [showNames, setShowNames] = React.useState(false)
  const regionRef = React.useRef<HTMLDivElement>(null)
  const namesRef = React.useRef<HTMLDivElement>(null)
  const wandRef = React.useRef<HTMLButtonElement>(null)
  const skipMenuFocus = React.useRef(false)
  const namedSpells = spells.map((spell, slot) => ({ ...spell, slot, active: activeSlots.includes(slot) }))
    .filter(spell => spell.name.trim() || spell.active)
  const hasMenu = !showNames && namedSpells.some(spell => spell.active || spell.prompt.trim())

  React.useLayoutEffect(() => {
    const region = regionRef.current
    const names = namesRef.current
    if (!region || !names) return

    // Reserve 30 pixels for the wand and 8 pixels for the gap.
    const update = () => setShowNames(names.getBoundingClientRect().width + 38 <= region.getBoundingClientRect().width)
    const observer = new ResizeObserver(update)
    observer.observe(region)
    observer.observe(names)
    update()
    return () => observer.disconnect()
  }, [])

  function openEditor() {
    setSaveFailed(false)
    setDraft(spells)
  }

  function changeSpell(slot: number, field: keyof ChatSpell, value: string) {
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
      className={cn(badgeClass, activeSlots.length ? activeBadge : idleBadge, 'flex w-[30px] items-center justify-center px-0')}
    >
      <WandSparkles className="size-3.5" aria-hidden="true" />
    </button>
  )

  return (
    <div ref={regionRef} className="relative flex h-[30px] min-w-[30px] flex-1 justify-end">
      {/* Measure the equal-width buttons even when the available space only fits the menu. */}
      <div
        ref={namesRef}
        aria-hidden={!showNames}
        className={cn('absolute right-[38px] grid w-max grid-flow-col auto-cols-fr items-center gap-2', !showNames && 'invisible pointer-events-none')}
      >
        {namedSpells.map(({ name, prompt, slot, active }) => {
          const label = name.trim() || t('chatSpells.slot', { number: slot + 1 })
          const unavailable = !active && !prompt.trim()
          return (
            <button
              key={slot}
              type="button"
              title={unavailable ? t('chatSpells.emptyPrompt') : label}
              aria-disabled={unavailable}
              aria-pressed={active}
              tabIndex={showNames ? undefined : -1}
              className={cn(badgeClass, active ? activeBadge : idleBadge, 'whitespace-nowrap text-center aria-disabled:opacity-50')}
              onClick={() => { if (!unavailable) onToggle(slot, prompt) }}
            >
              {label}
            </button>
          )
        })}
      </div>
      {hasMenu ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>{wand}</DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" onCloseAutoFocus={event => {
            if (skipMenuFocus.current) event.preventDefault()
            skipMenuFocus.current = false
          }}>
            {namedSpells.map(({ name, prompt, slot, active }) => (
              <DropdownMenuCheckboxItem
                key={slot}
                checked={active}
                disabled={!active && !prompt.trim()}
                className={cn('max-w-64 [overflow-wrap:anywhere]', active && 'text-accent')}
                onSelect={() => {
                  skipMenuFocus.current = true
                  onToggle(slot, prompt)
                }}
              >
                {name.trim() || t('chatSpells.slot', { number: slot + 1 })}
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => {
              skipMenuFocus.current = true
              openEditor()
            }}>{t('chatSpells.edit')}</DropdownMenuItem>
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
            <div className="grid max-h-[62dvh] gap-3 overflow-y-auto bg-muted/20 px-5 py-4">
              {draft?.map((spell, slot) => (
                <SettingsCard key={slot} className="overflow-visible">
                  <SettingsCardContent>
                    <fieldset className="min-w-0 space-y-3">
                      <legend className="sr-only">{t('chatSpells.slot', { number: slot + 1 })}</legend>
                      <SettingsInput label={t('chatSpells.name')} value={spell.name} onChange={value => changeSpell(slot, 'name', value)} />
                      <SettingsTextarea label={t('chatSpells.prompt')} rows={3} className="[&_textarea]:min-h-[76px]" value={spell.prompt} onChange={value => changeSpell(slot, 'prompt', value)} />
                    </fieldset>
                  </SettingsCardContent>
                </SettingsCard>
              ))}
            </div>
            <DialogFooter className="border-t border-border/50 bg-background px-5 py-3">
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
