import type { Arc } from './model'
import { angledBy, flying, gapTo } from './rules/flight'
import type { ShipRound } from './rules/shipRound'

// Where ships are and how they're flying, in the battle that's on.
const turnDone = (r: ShipRound, key: string) => (key in r.foes ? !!r.foeTurns[key] : !!r.turns[key]?.done)
export const flyingNow = (r: ShipRound, key: string) => flying(r.flight?.[key], r.round, turnDone(r, key))
export const gapBetween = (r: ShipRound, a: string, b: string) => (a in r.foes ? gapTo(r, b, a) : gapTo(r, a, b))
// Shields as they're angled now. A ship whose shields are all down has nothing to move.
export const angledNow = (r: ShipRound, key: string, defense: Record<Arc, number>) => Object.values(defense).every((d) => d <= 0) ? defense
  : Object.fromEntries((Object.keys(defense) as Arc[]).map((a) => [a, angledBy(r.flight?.[key], a, defense[a])])) as Record<Arc, number>
