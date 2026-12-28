import { useEffect, useState } from 'react'
import { type Target, useEncounter } from './Encounter'
import { pcStatsById } from './encounterActions'
import { effectsNow } from './rules/effects'
import { type Defender, foeFrom } from './rules/encounter'
import { defenseNow } from './rules/stance'

type Facing = Defender & { resist?: string }

// What each target brings to the roll. Only the GM's app can look up a player character.
export function useFacing(targets: Target[]): Facing[] | null {
  const { enc, people: { npcs } } = useEncounter()
  const [pcs, setPcs] = useState<Record<string, Facing>>({})
  const need = targets.filter((t) => t.kind === 'pc').map((t) => t.id).join(' ')
  useEffect(() => {
    if (!enc || !need) return
    let live = true
    for (const t of targets.filter((x) => x.kind === 'pc')) pcStatsById(t.id).then((s) => live && setPcs((l) => ({ ...l, [t.id]: { ...defenseNow(s, s.stance, enc, t.name), adversary: 0, resist: s.resist, prone: !!effectsNow(s.effects, enc, t.name).prone } }))).catch(() => {})
    return () => { live = false }
  }, [need, enc?.round, enc?.turns]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!enc) return []
  const all = targets.map((t): Facing | undefined => (t.kind === 'pc' ? pcs[t.id] : t.kind === 'ally' && npcs[t.id] ? foeFrom(npcs[t.id], undefined, enc, t.id) : enc.foes[t.id] ?? { melee: 0, ranged: 0, adversary: 0 }))
  return all.every(Boolean) ? all as Facing[] : null
}

