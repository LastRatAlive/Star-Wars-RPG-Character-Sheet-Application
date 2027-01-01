import { currentSlot, type Encounter, slots, turnKey } from './encounter'
import { type Die, isScore, usesDice } from './roller'
import type { ShipRound } from './shipRound'

// Dice bought with one roll's advantage for someone's next check. They wait under the name that
// person rolls by, join their next check by themselves, and are then gone. One for whoever acts
// next has no name: it says whose side it helps, and the turn it was given on, which has to pass.
export type PassedDie = 'b' | 's'
export type Side = 'party' | 'foes'
export interface Passed { player: string; from: string; to: string; die: PassedDie; side?: Side; turn?: string; scene?: string } // `scene` is the scene it came from, or 'ship'
export type Waiting = Passed & { id: string }

// What advantage buys. A boost costs less when whoever acts next gets it, instead of someone chosen.
export type GiftKind = 'next' | 'boost' | 'setback'
export interface Gift { kind: GiftKind; die: PassedDie; cost: number; label: string; hint: string }
export const GIFTS: Gift[] = [
  { kind: 'next', die: 'b', cost: 1, label: 'Boost whoever acts next', hint: 'Goes to the next ally to take a turn and roll' },
  { kind: 'boost', die: 'b', cost: 2, label: 'Boost', hint: 'Any ally, or yourself' },
  { kind: 'setback', die: 's', cost: 2, label: 'Setback', hint: 'For whoever you rolled against' },
]
export const CHEAPEST = Math.min(...GIFTS.map((g) => g.cost))

// Whose turn it is. Null when nobody is taking turns.
export interface Moment { turn: string; side: Side | null; who: string } // who: '' if any ally may be rolling
export function momentOf(enc: Encounter | null, round: ShipRound | null): Moment | null {
  const e = (enc ?? round) as Encounter | null
  if (!e || !slots(e).length) return null
  const s = currentSlot(e)
  // In a ship fight an officer's team rolls under its own name, so the turn doesn't name the roller.
  return { turn: turnKey(e), side: !s ? null : s.side === 'pc' ? 'party' : 'foes', who: enc && s ? s.who : '' }
}

// Which scene a roll belongs to, or 'ship'. Someone in a scene without a fight, such as an
// interrogation, isn't part of a ship battle going on meanwhile, except on their turn to give orders.
export function rollsIn(who: string, scene: string, fighting: boolean, round: ShipRound | null): string {
  if (scene && fighting) return scene
  const s = round && currentSlot(round as unknown as Encounter), acting = s ? round.turns[s.id]?.who ?? s.who : ''
  return round && (!scene || acting === who) ? 'ship' : scene
}

// Initiative and catching your breath aren't helped, and neither is a roll of only Force dice.
export const joins = (what: string, dice: Die[]) => !isScore(what) && usesDice(dice.map((die) => ({ die })), 'gy')
// An unnamed die goes to the first ally of the giver to roll on a later turn of their own. Outside
// a fight, that's the next ally to roll.
export const waitingFor = (list: Waiting[], who: string, side: Side | null, now: Moment | null, place = '') => list.filter((p) => {
  if (p.to) return p.to === who
  if (!side || p.side !== side || p.from === who) return false
  // Never someone in a different scene or fight.
  if (p.scene && p.scene !== place) return false
  if (p.turn && p.turn.split(' ')[0] !== now?.turn.split(' ')[0]) return false
  return !now || (now.turn !== p.turn && now.side === side && (!now.who || now.who === who))
})
export const forWhom = (p: Passed) => p.to || (p.side === 'foes' ? 'Next enemy to act' : 'Next ally to act')
export const diceIn = (list: Passed[]) => list.map((p) => p.die)

const count = (list: Passed[], die: PassedDie, word: string) => { const n = list.filter((p) => p.die === die).length; return n ? `${n} ${word}` : '' }
// "1 boost, 2 setback passed on", for a roll's title.
export const usedText = (list: Passed[]) => (list.length ? `${[count(list, 'b', 'boost'), count(list, 's', 'setback')].filter(Boolean).join(', ')} passed on` : '')

// Everyone who can be given a die, by the names all players see. NPCs still hidden aren't listed.
// `here` are those in the same scene who aren't on either side.
export interface Sides { party: string[]; foes: string[]; here: string[]; others: string[] }
export function sidesFrom(characters: string[], cards: string[], scene: { characters: string[]; npcs: string[] } | null, enc: Pick<Encounter, 'foes' | 'allies'> | null, round: Pick<ShipRound, 'foes' | 'wings'> | null, teams: string[]): Sides {
  const up = (list: Record<string, { name: string; down?: boolean }> | undefined) => Object.values(list ?? {}).filter((f) => !f.down).map((f) => f.name)
  const tidy = (names: string[], not: string[] = []) => [...new Set(names)].filter((n) => n && !not.includes(n)).sort((a, b) => a.localeCompare(b))
  const party = tidy([...(scene?.characters ?? characters), ...up(enc?.allies), ...up(round?.wings), ...(round ? teams : [])])
  const foes = tidy([...up(enc?.foes), ...up(round?.foes)], party)
  const here = tidy(scene?.npcs ?? [], [...party, ...foes])
  // Outside a fight, a check can be against anyone the players have met.
  return { party, foes, here, others: tidy([...characters, ...(enc || round ? [] : cards)], [...party, ...here]) }
}
// A player always rolls for the party. The GM rolls for either side.
export const sideOf = (s: Sides, who: string, isGM: boolean): Side | null => (s.foes.includes(who) ? 'foes' : s.party.includes(who) || !isGM ? 'party' : null)
