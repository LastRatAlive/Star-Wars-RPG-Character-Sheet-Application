import type { Encounter } from './encounter'

// Cover and guarded stance, kept with whoever took them. Each belongs to one fight, so it is
// over when the fight is.
export interface Stance { fight: string; cover?: number; guard?: number; aim?: number } // guard: the round it was taken. aim: maneuvers in a row
type Fight = Pick<Encounter, 'id' | 'round' | 'turns' | 'foeTurns'>

// Whether someone has finished their turn this round. An enemy goes by id, everyone else by name.
export const hasGone = (e: Fight, name: string, foe?: string) => (foe !== undefined && !!e.foeTurns[foe]) || Object.values(e.turns).some((t) => t.done && t.who === name)

export const coverNow = (s: Stance | undefined, e: Fight | null) => (e && s?.fight === e.id ? s.cover ?? 0 : 0)
export const aimNow = (s: Stance | undefined, e: Pick<Fight, 'id'> | null) => (e && s?.fight === e.id ? s.aim ?? 0 : 0)
// It lasts until the end of the next turn after the one it was taken on.
export function guardedNow(s: Stance | undefined, e: Fight | null, name: string, foe?: string) {
  if (!e || s?.fight !== e.id || s.guard === undefined) return false
  return s.guard === e.round || (s.guard === e.round - 1 && !hasGone(e, name, foe))
}

// Defense from different places doesn't add up: the best counts, so cover replaces a lower
// ranged defense. Guarded stance is the exception, as it raises melee defense by one.
export function defenseNow(base: { melee: number; ranged: number }, s: Stance | undefined, e: Fight | null, name: string, foe?: string) {
  return { melee: base.melee + (guardedNow(s, e, name, foe) ? 1 : 0), ranged: Math.max(base.ranged, coverNow(s, e)) }
}

// Aiming before an attack: extra dice, for one maneuver or two in a row. Aiming at something in
// particular, such as a hand or a held item, makes the shot harder instead.
export function aimDice(maneuvers: number, spot: boolean): ('b' | 's')[] {
  if (!maneuvers) return []
  return spot ? Array<'s'>(maneuvers === 1 ? 2 : 1).fill('s') : Array<'b'>(maneuvers).fill('b')
}
