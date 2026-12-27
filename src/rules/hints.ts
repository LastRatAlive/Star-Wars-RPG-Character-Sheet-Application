import { type RollResult, usesDice } from './roller'

// Reminders of how to spend a roll's side effects. The list itself is campaign data.
export type Setting = 'any' | 'fight' | 'ship' // a normal check, a personal attack, a ship's attack
export interface Hint { on: 'A' | 'T' | 'R' | 'D'; cost: number; text: string; where: Setting[] } // cost 0: it varies
export interface Group { on: Hint['on']; have: number; hints: Hint[] }

// What this roll can afford, dearest first. Triumph and despair come before the smaller ones.
export function hintsFor(list: Hint[], r: RollResult, where: Setting[]): Group[] {
  const have: Record<Hint['on'], number> = { R: r.triumph, D: r.despair, A: Math.max(0, r.advantage), T: Math.max(0, -r.advantage) }
  return (['R', 'D', 'A', 'T'] as const).map((on) => ({
    on, have: have[on],
    hints: list.filter((h) => h.on === on && have[on] > 0 && h.cost <= have[on] && h.where.some((w) => where.includes(w))).sort((a, b) => b.cost - a.cost),
  })).filter((g) => g.hints.length > 0)
}

// Initiative and other rolls with nothing against them have no side effects to spend.
export const canSpend = (r: RollResult) => usesDice(r.faces, 'pr') && (r.advantage !== 0 || r.triumph > 0 || r.despair > 0)

// The net result, one entry for each kind of symbol: what it is, how many, and in words.
export function netSymbols(r: RollResult): { sym: string; n: number; word: string }[] {
  const one = (sym: string, n: number, word: string, many = word) => (n > 0 ? [{ sym, n, word: n === 1 ? word : many }] : [])
  return [...one('S', r.success, 'success', 'successes'), ...one('F', -r.success, 'failure', 'failures'), ...one('R', r.triumph, 'triumph'), ...one('D', r.despair, 'despair'),
    ...one('A', r.advantage, 'advantage'), ...one('T', -r.advantage, 'threat'), ...one('L', r.light, 'light'), ...one('N', r.dark, 'dark')]
}
