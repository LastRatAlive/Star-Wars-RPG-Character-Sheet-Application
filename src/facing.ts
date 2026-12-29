import { useEffect, useState } from 'react'
import { type Target, useEncounter } from './Encounter'
import { pcDefends, type PcStats, watchPc } from './encounterActions'
import { type Defender, foeFrom } from './rules/encounter'

type Facing = Defender & { resist?: string }

// What each target brings to the roll. Only the GM's app can look up a player character.
export function useFacing(targets: Target[]): Facing[] | null {
  const { enc, people: { npcs } } = useEncounter()
  const [pcs, setPcs] = useState<Record<string, PcStats>>({})
  const need = targets.filter((t) => t.kind === 'pc').map((t) => t.id).join(' '), on = !!enc
  useEffect(() => {
    if (!on || !need) return
    const stop = need.split(' ').map((id) => watchPc(id, (s) => setPcs((l) => ({ ...l, [id]: s })), () => {}))
    return () => stop.forEach((f) => f())
  }, [need, on])
  if (!enc) return []
  const all = targets.map((t): Facing | undefined => (t.kind === 'pc' ? pcs[t.id] && pcDefends(pcs[t.id], enc, t.name) : t.kind === 'ally' && npcs[t.id] ? foeFrom(npcs[t.id], undefined, enc, t.id) : enc.foes[t.id] ?? { melee: 0, ranged: 0, adversary: 0 }))
  return all.every(Boolean) ? all as Facing[] : null
}
