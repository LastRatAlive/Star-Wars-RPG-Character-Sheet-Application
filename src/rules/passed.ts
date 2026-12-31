import type { Encounter } from './encounter'
import { type Die, isScore, usesDice } from './roller'
import type { ShipRound } from './shipRound'

// Dice bought with one roll's advantage for someone's next check. They wait under the name that
// person rolls by, join their next check by themselves, and are then gone.
export type PassedDie = 'b' | 's'
export interface Passed { player: string; from: string; to: string; die: PassedDie }
export type Waiting = Passed & { id: string }

// What advantage buys. A boost costs less when it can only go to whichever ally acts next.
export type GiftKind = 'next' | 'boost' | 'setback'
export interface Gift { kind: GiftKind; die: PassedDie; cost: number; label: string; hint: string }
export const GIFTS: Gift[] = [
  { kind: 'next', die: 'b', cost: 1, label: 'Boost, acting next', hint: 'Only for the next ally to act' },
  { kind: 'boost', die: 'b', cost: 2, label: 'Boost, anyone', hint: 'Any ally, or yourself' },
  { kind: 'setback', die: 's', cost: 2, label: 'Setback', hint: 'For whoever you rolled against' },
]
export const CHEAPEST = Math.min(...GIFTS.map((g) => g.cost))
// The next ally to act is never the one who just did.
export const canGive = (g: Gift, from: string, to: string) => !!to && !(g.kind === 'next' && from === to)

// Initiative and catching your breath aren't helped, and neither is a roll of only Force dice.
export const joins = (what: string, dice: Die[]) => !isScore(what) && usesDice(dice.map((die) => ({ die })), 'gy')
export const waitingFor = (list: Waiting[], who: string) => list.filter((p) => p.to === who)
export const diceIn = (list: Passed[]) => list.map((p) => p.die)

const count = (list: Passed[], die: PassedDie, word: string) => { const n = list.filter((p) => p.die === die).length; return n ? `${n} ${word}` : '' }
// "1 boost, 2 setback passed on", for a roll's title.
export const usedText = (list: Passed[]) => (list.length ? `${[count(list, 'b', 'boost'), count(list, 's', 'setback')].filter(Boolean).join(', ')} passed on` : '')

// Everyone who can be given a die, by the names all players see. NPCs still hidden aren't listed.
export interface Sides { party: string[]; foes: string[]; others: string[] }
export function sidesFrom(characters: string[], cards: string[], enc: Pick<Encounter, 'foes' | 'allies'> | null, round: Pick<ShipRound, 'foes' | 'wings'> | null, teams: string[]): Sides {
  const up = (list: Record<string, { name: string; down?: boolean }> | undefined) => Object.values(list ?? {}).filter((f) => !f.down).map((f) => f.name)
  const tidy = (names: string[], not: string[] = []) => [...new Set(names)].filter((n) => n && !not.includes(n)).sort((a, b) => a.localeCompare(b))
  const party = tidy([...characters, ...up(enc?.allies), ...(round ? teams : [])])
  const foes = tidy([...up(enc?.foes), ...up(round?.foes)], party)
  // Outside a fight, a check can be against anyone the players have met.
  return { party, foes, others: enc || round ? [] : tidy(cards, party) }
}
