import * as React from 'react'
import { WandSparkles } from 'lucide-react'
import { useAtom } from 'jotai'
import { useTranslation } from 'react-i18next'
import { chatSpellsAtom, type ChatSpell } from '@/atoms/chat-spells'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

const badgeClass = 'h-[30px] shrink-0 rounded-[8px] px-2.5 text-xs font-medium text-foreground/80 shadow-minimal bg-[color-mix(in_srgb,var(--background)_97%,var(--foreground)_3%)] transition-colors hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

export function ChatSpellActions({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()
  const [spells, saveSpells] = useAtom(chatSpellsAtom)
  const [draft, setDraft] = React.useState<ChatSpell[] | null>(null)
  const [saveFailed, setSaveFailed] = React.useState(false)
  const [showNames, setShowNames] = React.useState(false)
  const regionRef = React.useRef<HTMLDivElement>(null)
  const namesRef = React.useRef<HTMLDivElement>(null)
  const wandRef = React.useRef<HTMLButtonElement>(null)
  const skipMenuFocus = React.useRef(false)
  const namedSpells = spells.filter(spell => spell.name.trim())

  React.useLayoutEffect(() => {
    const region = regionRef.current
    const names = namesRef.current
    const wand = wandRef.current
    if (!region || !names || !wand) return

    const update = () => {
      const availableWidth = region.getBoundingClientRect().width - wand.getBoundingClientRect().width - 8
      setShowNames(names.getBoundingClientRect().width <= availableWidth)
    }
    const observer = new ResizeObserver(update)
    observer.observe(region)
    observer.observe(names)
    update()
    return () => observer.disconnect()
  }, [])

  function insertSpell(prompt: string) {
    if (!prompt.trim()) return
    window.dispatchEvent(new CustomEvent('craft:insert-text', {
      detail: { text: prompt, sessionId, appendSpell: true },
    }))
  }

  function openEditor() {
    skipMenuFocus.current = true
    setSaveFailed(false)
    setDraft(spells)
  }

  function changeSpell(index: number, field: keyof ChatSpell, value: string) {
    setDraft(current => current?.map((spell, i) => i === index ? { ...spell, [field]: value } : spell) ?? null)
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

  return (
    <div ref={regionRef} className="relative flex h-[30px] min-w-[30px] flex-1 justify-end">
      {/* Keep the shortcut widths measurable even when only the menu fits. */}
      <div
        ref={namesRef}
        aria-hidden={!showNames}
        className={cn('absolute right-[38px] flex w-max items-center gap-2', !showNames && 'invisible pointer-events-none')}
      >
        {namedSpells.map((spell, index) => (
          <button
            key={index}
            type="button"
            title={spell.prompt.trim() ? spell.name : t('chatSpells.emptyPrompt')}
            aria-disabled={!spell.prompt.trim()}
            className={cn(badgeClass, 'whitespace-nowrap aria-disabled:opacity-50')}
            onClick={() => insertSpell(spell.prompt)}
          >
            {spell.name}
          </button>
        ))}
      </div>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button ref={wandRef} type="button" aria-label={t('chatSpells.menu')} title={t('chatSpells.menu')} className={cn(badgeClass, 'flex w-[30px] items-center justify-center px-0')}>
            <WandSparkles className="size-3.5" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" onCloseAutoFocus={event => {
          if (skipMenuFocus.current) event.preventDefault()
          skipMenuFocus.current = false
        }}>
          {!showNames && namedSpells.map((spell, index) => (
            <DropdownMenuItem key={index} disabled={!spell.prompt.trim()} className="max-w-64 [overflow-wrap:anywhere]" onSelect={() => {
              skipMenuFocus.current = true
              insertSpell(spell.prompt)
            }}>
              {spell.name}
            </DropdownMenuItem>
          ))}
          {!showNames && namedSpells.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={openEditor}>{t('chatSpells.edit')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={draft !== null} onOpenChange={open => { if (!open) setDraft(null) }}>
        <DialogContent aria-describedby={undefined} onCloseAutoFocus={event => {
          event.preventDefault()
          wandRef.current?.focus()
        }}>
          <DialogHeader><DialogTitle>{t('chatSpells.edit')}</DialogTitle></DialogHeader>
          <form className="flex min-h-0 flex-col gap-4" onSubmit={save}>
            <div className="grid max-h-[60vh] gap-4 overflow-y-auto p-1">
              {draft?.map((spell, index) => (
                <fieldset key={index} className="grid min-w-0 gap-2">
                  <legend className="sr-only">{t('chatSpells.slot', { number: index + 1 })}</legend>
                  <label className="grid gap-1 text-sm">
                    {t('chatSpells.name')}
                    <Input value={spell.name} onChange={event => changeSpell(index, 'name', event.target.value)} />
                  </label>
                  <label className="grid gap-1 text-sm">
                    {t('chatSpells.prompt')}
                    <Textarea className="min-h-16 max-h-40 resize-y [field-sizing:fixed]" value={spell.prompt} onChange={event => changeSpell(index, 'prompt', event.target.value)} />
                  </label>
                </fieldset>
              ))}
            </div>
            {saveFailed && <p role="alert" className="text-sm text-destructive">{t('chatSpells.saveFailed')}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDraft(null)}>{t('common.cancel')}</Button>
              <Button type="submit">{t('common.save')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
