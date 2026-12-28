import type { Encounter } from './encounter'
import type { Die } from './roller'
import { hasGone } from './stance'

// Lasting effects of a hit, kept with whoever suffers them. Each belongs to one fight and runs
// out by itself after their last affected turn. Being prone lasts until they stand up.
export const EFFECTS = ['burning', 'disoriented', 'immobilized', 'prone', 'staggered'] as const
export type EffectKind = (typeof EFFECTS)[number]
export interface On { last?: number; damage?: number; pierce?: number; burnt?: number } // last: the final round it covers. burnt: the last round its damage was dealt
export type Active = Partial<Record<EffectKind, On>>
export interface Effects { fight: string; on: Active }
type Fight = Pick<Encounter, 'id' | 'round' | 'turns' | 'foeTurns'>

const next = (e: Fight, name: string, foe?: string) => e.round + (hasGone(e, name, foe) ? 1 : 0) // the round of their next turn, or the one they're on
export const turnsLeft = (on: On, e: Fight, name: string, foe?: string) => (on.last === undefined ? Infinity : on.last - next(e, name, foe) + 1)

export function effectsNow(x: Effects | undefined, e: Fight | null, name: string, foe?: string): Active {
  if (!e || x?.fight !== e.id) return {}
  return Object.fromEntries(EFFECTS.filter((k) => x.on[k] && turnsLeft(x.on[k], e, name, foe) > 0).map((k) => [k, x.on[k]]))
}

// The same effect again adds its rounds to what is left.
export function addEffect(x: Effects | undefined, e: Fight, name: string, foe: string | undefined, kind: EffectKind, rounds: number, burn?: { damage: number; pierce: number }): Effects {
  const on = effectsNow(x, e, name, foe), was = on[kind]
  if (kind === 'prone') return { fight: e.id, on: { ...on, prone: {} } }
  const last = (was?.last ?? next(e, name, foe) - 1) + rounds
  const worse = kind === 'burning' && burn ? (was && (was.damage ?? 0) > burn.damage ? { damage: was.damage, pierce: was.pierce ?? 0 } : burn) : {}
  return { fight: e.id, on: { ...on, [kind]: { ...was, ...worse, last } } }
}
// Puts one effect back to how it was, and leaves the rest.
export function setEffect(x: Effects, kind: EffectKind, was: On | null): Effects {
  const { [kind]: _, ...rest } = x.on
  return { fight: x.fight, on: was ? { ...rest, [kind]: was } : rest }
}

// Setbacks on their own checks. Being prone only gets in the way of close combat.
export const hinder = (on: Active, close = false): Die[] => [...(on.disoriented ? ['s' as const] : []), ...(close && on.prone ? ['s' as const] : [])]
