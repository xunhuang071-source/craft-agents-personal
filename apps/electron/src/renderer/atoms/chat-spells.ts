import { atom } from 'jotai'
import { get, getKeyString, KEYS, setRaw } from '@/lib/local-storage'

export interface ChatSpell {
  name: string
  prompt: string
}

const defaults: ChatSpell[] = [
  { name: 'grill me', prompt: '' },
  { name: '电梯时刻', prompt: '' },
  { name: 'MECE', prompt: '' },
]

function readSpells(): ChatSpell[] {
  const value = get<unknown>(KEYS.chatSpells, defaults)
  if (!Array.isArray(value) || value.length !== defaults.length) return defaults
  return defaults.map((fallback, index) => {
    const spell = value[index]
    return typeof spell?.name === 'string' && typeof spell?.prompt === 'string'
      ? { name: spell.name, prompt: spell.prompt }
      : fallback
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
