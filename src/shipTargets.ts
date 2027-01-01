import { angledNow } from './flightNow'
import type { Arc } from './model'
import type { ShipRound } from './rules/shipRound'
import type { Target } from './ShipFire'

// What a battery or an officer can shoot at, and with.
export const shipTargets = (round: ShipRound): Target[] => Object.entries(round.foes).filter(([, f]) => !f.down && f.defense).map(([id, f]) => ({ id, name: f.name, state: f.state, sil: f.sil ?? 5, defense: weakened(round, id, angledNow(round, id, f.defense!)) }))
// Comms slicing takes a point off one side.
const weakened = (round: ShipRound, id: string, d: Record<Arc, number>) => round.effects.reduce((x, e) => (e.foe === id && e.lower ? { ...x, [e.lower]: Math.max(0, x[e.lower] - 1) } : x), d)
