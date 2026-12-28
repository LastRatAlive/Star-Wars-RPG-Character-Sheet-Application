import type { Sheet } from './character'

// Morality runs from 1 to 100. Below 30 a Force user falls to the dark side, and stays there
// until it climbs above 70. Characters without one ignore Conflict and can't fall.
export interface MoralityChange { at: number; from: number; to: number; conflict: number; roll: number; doubled: boolean; wasDark: boolean; dark: boolean }
export interface Morality { value: number; triggered?: boolean; log: MoralityChange[] }
export interface MoralityStory { strength: string; weakness: string; note: string } // the player writes this
export const NO_STORY: MoralityStory = { strength: '', weakness: '', note: '' }
export const START = 50, DARK = 30, LIGHT = 70

export const limit = (n: number) => Math.min(100, Math.max(1, Math.round(n)))
export const sideAt = (value: number, wasDark: boolean) => value < DARK || (wasDark && value <= LIGHT)

// The end of a session: a d10 against the Conflict earned. Above it Morality rises by the
// difference, below it it falls, and an engaged trigger doubles either.
export function settle(s: Pick<Sheet, 'morality' | 'conflict' | 'darkSide'>, roll: number, engaged: boolean, at: number) {
  if (!s.morality) throw new Error("This character doesn't use Morality")
  const conflict = s.conflict ?? 0, doubled = engaged && !!s.morality.triggered, wasDark = !!s.darkSide
  const to = limit(s.morality.value + (roll - conflict) * (doubled ? 2 : 1)), dark = sideAt(to, wasDark)
  const change: MoralityChange = { at, from: s.morality.value, to, conflict, roll, doubled, wasDark, dark }
  return { change, fields: { morality: { value: to, triggered: false, log: [...s.morality.log, change].slice(-50) }, conflict: 0, darkSide: dark } }
}
// Takes back the last session's roll. Conflict earned since then is kept.
export function unsettle(s: Pick<Sheet, 'morality' | 'conflict'>) {
  const last = s.morality?.log.at(-1)
  if (!s.morality || !last) throw new Error('There is nothing to undo')
  return { morality: { value: last.from, triggered: last.doubled, log: s.morality.log.slice(0, -1) }, conflict: (s.conflict ?? 0) + last.conflict, darkSide: last.wasDark }
}

// Far along either side, thresholds change.
export function thresholds(s: Pick<Sheet, 'morality' | 'darkSide'>) {
  const v = s.morality?.value
  if (v === undefined) return { wounds: 0, strain: 0 }
  if (s.darkSide) { const n = v < 10 ? 2 : v < 20 ? 1 : 0; return { wounds: n, strain: -n || 0 } }
  return { wounds: 0, strain: v > 90 ? 2 : v > 80 ? 1 : 0 }
}

// What the party's Force users do to the session's destiny pool: paragons add a light point
// before anyone rolls, and each dark side user turns one light point dark afterwards.
export function destinyShift(sheets: Pick<Sheet, 'morality' | 'darkSide'>[]) {
  const using = sheets.filter((s) => s.morality)
  return { light: using.filter((s) => !s.darkSide && s.morality!.value > LIGHT).length, dark: using.filter((s) => s.darkSide).length }
}

// Whose Morality is closest to a d100, for the optional rule that puts one character's
// choices at the center of a session. Ties all come back.
export function closest(list: [string, Pick<Sheet, 'morality'>][], roll: number) {
  const far = list.filter(([, s]) => s.morality).map(([id, s]) => [id, Math.abs(s.morality!.value - roll)] as const)
  const least = Math.min(...far.map(([, n]) => n))
  return far.filter(([, n]) => n === least).map(([id]) => id)
}

export const summary = (c: MoralityChange) => `${c.conflict} Conflict, rolled ${c.roll}${c.doubled ? ', doubled' : ''}: ${c.from === c.to ? `stays at ${c.to}` : `${c.from} to ${c.to}`}${c.dark && !c.wasDark ? '. Fell to the dark side' : !c.dark && c.wasDark ? '. Returned to the light' : ''}`
