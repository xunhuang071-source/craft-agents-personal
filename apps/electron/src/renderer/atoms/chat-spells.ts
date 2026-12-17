import { atom } from 'jotai'
import { get, getKeyString, KEYS, setRaw } from '@/lib/local-storage'

export const PIN_LIMIT = 3

export interface ChatSpell {
  slot: number
  pinned: boolean
  name: string
  prompt: string
}

const defaults = [
  { name: 'grill me', prompt: '' },
  { name: '电梯时刻', prompt: '' },
  { name: 'MECE', prompt: '' },
]

function readSpells(): ChatSpell[] {
  const value = get<unknown>(KEYS.chatSpells, defaults)
  const entries = Array.isArray(value) ? value : defaults
  const legacy = entries.every(item => item?.pinned === undefined)
  const slots = new Set<number>()
  let pins = 0
  return entries.flatMap((item, index) => {
    const spell = typeof item?.name === 'string' && typeof item.prompt === 'string' ? item : defaults[index]
    if (!spell) return []
    let slot = Number.isSafeInteger(item?.slot) && item.slot >= 0 ? item.slot : index
    while (slots.has(slot)) slot = slot === Number.MAX_SAFE_INTEGER ? 0 : slot + 1
    slots.add(slot)
    const pinned = pins < PIN_LIMIT && (legacy || item?.pinned === true)
    if (pinned) pins++
    return [{ slot, pinned, name: spell.name, prompt: spell.prompt }]
  })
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
