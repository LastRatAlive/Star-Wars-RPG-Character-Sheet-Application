import type { Encounter, Hit } from './encounter'
import { hasGone, type Stance } from './stance'

// Talents for whoever is being attacked. Each is a switch that stays on until it's turned off, so
// nobody has to be asked in the middle of someone else's roll. They stop by themselves when the
// strain would take the person out.
export interface Skilled { dodge: number; side: number; stand: number; parry: number; reflect: number; parryCosts: number[]; reflectCosts: number[]; hitsBack: ('parry' | 'reflect')[] }
export interface Wards { dodge?: number; side?: number; stand?: number } // upgrades to attacks: any, ranged only, close only
type Fight = Pick<Encounter, 'id' | 'round' | 'turns' | 'foeTurns'>

export const DEFENSIVE_KEYS = ['DODGE', 'SIDESTEP', 'DEFSTA', 'PARRY', 'REFLECT'] // the same talents in the trees
export const STRAIN_COST = 3
export const isSkilled = (s: Skilled) => s.dodge + s.side + s.stand + s.parry + s.reflect > 0

// Reads names such as "Dodge 2" or "Parry (Improved) 5", as statblocks write them. A character
// sheet passes its ranks alongside.
export function skilledIn(talents: { name: string; ranks?: number }[]): Skilled {
  const names = talents.map((t) => ({ name: t.name.replace(/<[^>]*>/g, '').trim(), ranks: t.ranks })), any = (r: RegExp) => names.some((t) => r.test(t.name))
  const rank = (what: string) => Math.max(0, ...names.filter((t) => new RegExp(`^(?:improved |supreme )?${what}\\b(?! of)`, 'i').test(t.name)).map((t) => t.ranks ?? +(/(\d+)\s*$/.exec(t.name)?.[1] ?? 1)))
  const has = (what: string, how: string) => any(new RegExp(`^${how} ${what}\\b|^${what} \\(${how}\\)`, 'i'))
  const costs = (what: string) => [STRAIN_COST, ...(what === 'parry' && any(/^unarmed parry/i) ? [2] : []), ...(has(what, 'supreme') ? [1] : [])]
  return { dodge: rank('dodge'), side: rank('side ?step'), stand: rank('defensive stance'), parry: rank('parry'), reflect: rank('reflect'), parryCosts: costs('parry'), reflectCosts: costs('reflect'), hitsBack: (['parry', 'reflect'] as const).filter((w) => has(w, 'improved')) }
}

// Side Step and Defensive Stance last until their next turn is over, like guarded stance.
const lasting = (x: { n: number; round: number } | undefined, e: Fight, name: string, foe?: string) => (x && (x.round === e.round || (x.round === e.round - 1 && !hasGone(e, name, foe))) ? x.n : 0)
// What an attacker faces now. `spare` is how much strain they can take before going down.
export function wardsNow(s: Stance | undefined, e: Fight | null, spare: number, name: string, foe?: string): Wards {
  if (!e || s?.fight !== e.id) return {}
  const side = lasting(s.side, e, name, foe), stand = lasting(s.stand, e, name, foe)
  return { ...(s.dodge && s.dodge <= spare && { dodge: s.dodge }), ...(side && { side }), ...(stand && { stand }) }
}
export const upgradesFrom = (w: Wards, close: boolean) => (w.dodge ?? 0) + ((close ? w.stand : w.side) ?? 0)

// A hit they parry or reflect, or null when it isn't worth it: it was no blow from a weapon,
// soak stops it anyway, or it would cost more than it saves. `asWounds` is for those whose strain
// counts as wounds.
export interface Stopped { way: 'parry' | 'reflect'; cost: number; saved: number; damage: number; hitsBack: boolean }
export function stopHit(h: Pick<Hit, 'damage' | 'pierce' | 'close'>, soak: number, k: Skilled, s: Stance | undefined, fight: string, spare: number, asWounds: boolean): Stopped | null {
  if (h.close === undefined || s?.fight !== fight) return null
  const way = h.close ? 'parry' as const : 'reflect' as const, cost = s[way], rank = k[way]
  if (!cost || !rank || cost > spare) return null
  const through = (d: number) => Math.max(0, d - Math.max(0, soak - h.pierce)), damage = Math.max(0, h.damage - 2 - rank), saved = through(h.damage) - through(damage)
  return saved <= (asWounds ? cost : 0) ? null : { way, cost, saved, damage, hitsBack: k.hitsBack.includes(way) }
}
export const stopText = (x: Stopped) => ` They ${x.way} it, stopping ${x.saved} damage for ${x.cost} strain.${x.hitsBack ? ' If the attack rolled a despair or 3 threat, they can hit back.' : ''}`
