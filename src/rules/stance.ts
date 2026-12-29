import type { Encounter } from './encounter'

// Cover and guarded stance, kept with whoever took them. Each belongs to one fight, so it is
// over when the fight is.
export interface Stance { fight: string; cover?: number; guard?: number; aim?: number // guard: the round it was taken. aim: maneuvers in a row
  dodge?: number; parry?: number; reflect?: number // on until turned off, with the strain each use costs
  side?: { n: number; round: number }; stand?: { n: number; round: number } } // Side Step and Defensive Stance
type Fight = Pick<Encounter, 'id' | 'round' | 'turns' | 'foeTurns'>

// Whether someone has finished their turn this round. An enemy goes by id, everyone else by name.
export const hasGone = (e: Fight, name: string, foe?: string) => (foe !== undefined && !!e.foeTurns[foe]) || Object.values(e.turns).some((t) => t.done && (t.key && foe !== undefined ? t.key === `npc:${foe}` : t.who === name))

export const coverNow = (s: Stance | undefined, e: Fight | null) => (e && s?.fight === e.id ? s.cover ?? 0 : 0)
export const aimNow = (s: Stance | undefined, e: Pick<Fight, 'id'> | null) => (e && s?.fight === e.id ? s.aim ?? 0 : 0)
// It lasts until the end of the next turn after the one it was taken on.
export function guardedNow(s: Stance | undefined, e: Fight | null, name: string, foe?: string) {
  if (!e || s?.fight !== e.id || s.guard === undefined) return false
  return s.guard === e.round || (s.guard === e.round - 1 && !hasGone(e, name, foe))
}

// Defense from different places doesn't add up: the best counts, so cover replaces a lower
// ranged defense. Guarded stance and a shield in hand are exceptions, as they add to it.
// `held` is the part of ranged defense that comes from a shield.
export function defenseNow(base: { melee: number; ranged: number; held?: number }, s: Stance | undefined, e: Fight | null, name: string, foe?: string) {
  return { melee: base.melee + (guardedNow(s, e, name, foe) ? 1 : 0), ranged: Math.max(base.ranged - (base.held ?? 0), coverNow(s, e)) + (base.held ?? 0) }
}

// Aiming before an attack: extra dice, for one maneuver or two in a row. Aiming at something in
// particular, such as a hand or a held item, makes the shot harder instead.
export function aimDice(maneuvers: number, spot: boolean): ('b' | 's')[] {
  if (!maneuvers) return []
  return spot ? Array<'s'>(maneuvers === 1 ? 2 : 1).fill('s') : Array<'b'>(maneuvers).fill('b')
}
