import type { Encounter } from './encounter'
import type { Stance } from './stance'

// What someone has used of their turn: one action, one maneuver, and a second maneuver at a
// price. It reminds and never blocks, since talents and the GM can bend these rules.
export type Cost = 'strain' | 'action' | 'free' // how the second maneuver was paid for
export interface Spent { fight: string; round: number; actions: number; moves: number; cost?: Cost }
export interface Use { actions?: number; moves?: number; cost?: Cost } // changes, except for cost
export const MOVE_STRAIN = 2
export const COSTS: Record<Cost, string> = { strain: '2 strain', action: 'the action', free: 'nothing (a talent or advantage)' }

export function spentNow(s: Spent | undefined, e: Pick<Encounter, 'id' | 'round'>): Spent {
  return s && s.fight === e.id && s.round === e.round ? s : { fight: e.id, round: e.round, actions: 0, moves: 0 }
}
// Actions gone, counting one traded for a maneuver.
export const actionsUsed = (s: Spent) => s.actions + (s.cost === 'action' ? 1 : 0)
export const overspent = (s: Spent) => actionsUsed(s) > 1 || s.moves > 2

// `usual` is how this person pays unless told otherwise. `strain` is what to add, or give back.
export function useTurn(was: Spent, u: Use, usual: Cost): { spent: Spent; strain: number } {
  const moves = Math.max(0, was.moves + (u.moves ?? 0)), actions = Math.max(0, was.actions + (u.actions ?? 0))
  const cost = moves < 2 ? undefined : u.cost ?? was.cost ?? usual
  const paid = (c?: Cost) => (c === 'strain' ? MOVE_STRAIN : 0)
  return { spent: { fight: was.fight, round: was.round, actions, moves, ...(cost && { cost }) }, strain: paid(cost) - paid(was.cost) }
}

// Aiming is lost by doing anything else before the shot. `aim` is maneuvers added to it.
export function afterUse(s: Stance, u: Use, aim = 0): Stance {
  const { aim: held = 0, ...rest } = s
  const next = aim ? Math.min(2, held + aim) : (u.actions ?? 0) > 0 || (u.moves ?? 0) > 0 ? 0 : held
  return next ? { ...rest, aim: next } : rest
}
export const loseAim = (s: Stance | undefined): Stance | undefined => { if (!s) return s; const { aim: _, ...rest } = s; return rest }
