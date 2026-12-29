import { atom } from 'jotai'
import { findSpellIcon, type SpellIconId } from '@/lib/chat-spell-icons'
import { get, getKeyString, KEYS, setRaw } from '@/lib/local-storage'

export const PIN_LIMIT = 3

export interface ChatSpell {
  slot: number
  pinned: boolean
  name: string
  prompt: string
  icon?: SpellIconId
}

export function pinnedFirst(spells: ChatSpell[]): ChatSpell[] {
  return [...spells.filter(spell => spell.pinned), ...spells.filter(spell => !spell.pinned)]
}

export function moveSpell(spells: ChatSpell[], index: number, direction: -1 | 1): ChatSpell[] {
  const to = index + direction
  if (!spells[index] || spells[to]?.pinned !== spells[index].pinned) return spells
  const next = spells.slice()
  next[index] = spells[to]
  next[to] = spells[index]
  return next
}

const defaults = [
  { name: 'grill me', prompt: '' },
  { name: '电梯时刻', prompt: '' },
  { name: 'MECE', prompt: '' },
]

export function parseSpells(value: unknown): ChatSpell[] {
  const entries = Array.isArray(value) ? value : defaults
  const legacy = entries.every(item => item?.pinned === undefined)
  const slots = new Set<number>()
  let pins = 0
  // Legacy drafts identify blocks by their original index, before grouping by pin.
  const spells = entries.flatMap((item, index) => {
    const spell = typeof item?.name === 'string' && typeof item.prompt === 'string' ? item : defaults[index]
    if (!spell) return []
    let slot = Number.isSafeInteger(item?.slot) && item.slot >= 0 ? item.slot : index
    while (slots.has(slot)) slot = slot === Number.MAX_SAFE_INTEGER ? 0 : slot + 1
    slots.add(slot)
    const pinned = pins < PIN_LIMIT && (legacy || item?.pinned === true)
    if (pinned) pins++
    const icon = findSpellIcon(spell.icon)?.id
    return [{ slot, pinned, name: spell.name, prompt: spell.prompt, ...(icon && { icon }) }]
  })
  return pinnedFirst(spells)
}

function readSpells(): ChatSpell[] {
  return parseSpells(get<unknown>(KEYS.chatSpells, defaults))
}

const storedSpellsAtom = atom(readSpells())
const storageKey = getKeyString(KEYS.chatSpells)

storedSpellsAtom.onMount = (setSpells) => {
  const sync = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) setSpells(readSpells())
  }
  window.addEventListener('storage', sync)
  setSpells(readSpells())
  return () => window.removeEventListener('storage', sync)
}

export const chatSpellsAtom = atom(
  (get) => get(storedSpellsAtom),
  (_get, set, spells: ChatSpell[]) => {
    setRaw(KEYS.chatSpells, JSON.stringify(spells))
    set(storedSpellsAtom, spells)
  },
)
