import type * as care from './careActions'
import { useEncounter } from './Encounter'
import { isDroid, npcIsDroid } from './rules/medicine'
import { isHidden } from './rules/npc'
import type { TreatAs } from './Treat'

// Everyone someone could treat, or heal with the Force.
export interface Patient { key: string; who: care.Who; name: string; droid: boolean; hidden: boolean }
export function usePatients(as: Pick<TreatAs, 'who' | 'name' | 'droid'>): [string, Patient[]][] {
  const { enc, people: { isGM, npcs, bios, cards } } = useEncounter()
  const pick = (kind: 'pc' | 'npc', id: string, name: string, droid: boolean, hidden = false): Patient => ({ key: `${kind}:${id}`, who: { kind, id }, name, droid, hidden })
  const byName = (l: Patient[]) => l.filter((p) => p.key !== `${as.who.kind}:${as.who.id}`).sort((a, b) => a.name.localeCompare(b.name))
  const foes = { ...enc?.foes, ...enc?.allies }
  // Someone revealed under another name is listed only by that name, as everywhere else.
  const others = Object.entries(isGM ? npcs : { ...cards, ...npcs }).filter(([id]) => !foes[id])
  return ([
    ['Themself', [pick(as.who.kind, as.who.id, as.name, as.droid)]],
    ['The party', byName(Object.entries(bios).map(([id, b]) => pick('pc', id, b.name, isDroid(b.species))))],
    ['In this fight', byName(Object.entries(foes).map(([id, f]) => pick('npc', id, f.name, npcs[id] ? npcIsDroid(npcs[id]) : isDroid(f.name))))],
    ['Others', byName(others.map(([id, n]) => pick('npc', id, n.name, npcs[id] ? npcIsDroid(npcs[id]) : isDroid(`${n.name} ${n.role}`), !!npcs[id] && isHidden(npcs[id]))))],
  ] as [string, Patient[]][]).filter(([, l]) => l.length > 0)
}

