import type * as care from './careActions'
import { useEncounter } from './Encounter'
import { useScenes } from './scenesContext'
import { isDroid, npcIsDroid } from './rules/medicine'
import { isHidden } from './rules/npc'
import type { TreatAs } from './Treat'

// Everyone someone could treat, or heal with the Force.
export interface Patient { key: string; who: care.Who; name: string; droid: boolean; hidden: boolean }
export function usePatients(as: Pick<TreatAs, 'who' | 'name' | 'droid'>): [string, Patient[]][] {
  const { people: { isGM, npcs, bios, cards } } = useEncounter()
  const pick = (kind: 'pc' | 'npc', id: string, name: string, droid: boolean, hidden = false): Patient => ({ key: `${kind}:${id}`, who: { kind, id }, name, droid, hidden })
  const byName = (l: Patient[]) => l.filter((p) => p.key !== `${as.who.kind}:${as.who.id}`).sort((a, b) => a.name.localeCompare(b.name))
  // Someone in view under another name is listed only by that name, as everywhere else.
  const { live, lurking, sceneOf } = useScenes(), scene = sceneOf(`${as.who.kind === 'pc' ? 'character' : 'npc'}:${as.who.id}`)
  const cast = Object.keys((scene && live.list[scene]?.cast) || {}), here = cast.filter((k) => k.startsWith('npc:')).map((k) => k.slice(4))
  const others = Object.entries(isGM ? npcs : { ...cards, ...npcs }).filter(([id]) => !here.includes(id))
  const unseen = (id: string) => !!npcs[id] && (lurking.includes(id) || (isHidden(npcs[id]) && !(id in live.seen)))
  return ([
    ['Themself', [pick(as.who.kind, as.who.id, as.name, as.droid)]],
    ['The party', byName(Object.entries(bios).map(([id, b]) => pick('pc', id, b.name, isDroid(b.species))))],
    ['In this scene', byName(here.map((id) => pick('npc', id, live.seen[id], npcs[id] ? npcIsDroid(npcs[id]) : isDroid(live.seen[id]))))],
    ['Others', byName(others.map(([id, n]) => pick('npc', id, live.seen[id] ?? n.name, npcs[id] ? npcIsDroid(npcs[id]) : isDroid(`${n.name} ${n.role}`), unseen(id))))],
  ] as [string, Patient[]][]).filter(([, l]) => l.length > 0)
}

