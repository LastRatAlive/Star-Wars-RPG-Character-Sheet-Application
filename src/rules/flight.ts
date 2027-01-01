import type { Arc } from '../model'
import type { Die } from './roller'

// How ships move in a battle: speed, distance, and the maneuvers only a pilot can make. Distances
// are kept between each of our ships and each enemy. One of ours with no distance of its own, such
// as a fighter just launched, is wherever our main ship is.
export const BANDS = ['close', 'short', 'medium', 'long', 'extreme'] as const
export type Band = (typeof BANDS)[number]
export const START: Band = 'medium'
export const US = 'us' // our main ship; wings go by their slot, and enemies by their id

export interface Flight {
  speed?: number // now; its top speed until someone changes it
  free?: number // the round an extra maneuver can be made in, outside the usual limit
  moved?: { round: number; n: number } // pilot maneuvers made this round
  evasive?: number; onTarget?: number // the round each was begun
  angled?: Partial<Record<Arc, number>> // shields moved between sides
  edge?: Record<string, number> // the round it last gained the advantage over each opponent
}
export interface Gap { band: Band; half?: Band } // half: partway to that band
export interface Sky { flight?: Record<string, Flight>; gaps?: Record<string, Gap>; gains?: Record<string, number> } // gains: times either has had the advantage over the other

const pair = (ours: string, foe: string) => `${ours}|${foe}`
export const gapTo = (s: Sky, ours: string, foe: string): Gap => s.gaps?.[pair(ours, foe)] ?? s.gaps?.[pair(US, foe)] ?? { band: START }
export const withGap = (s: Sky, ours: string, foe: string, gap: Gap) => ({ ...s.gaps, [pair(ours, foe)]: gap })

export const speedIn = (f: Flight | undefined, top: number) => Math.min(top, Math.max(0, f?.speed ?? top))

// A weapon's range as written in its stats. Anything unreadable is left to the table.
export const bandOf = (range: string) => BANDS.find((b) => b === range.trim().toLowerCase())
export const reaches = (range: string, band: Band) => { const r = bandOf(range); return !r || BANDS.indexOf(band) <= BANDS.indexOf(r) }

// Where one maneuver gets a ship. Slow ships, and anyone beyond medium range, take two for each
// band. Speed 5 covers two bands at once up close.
export interface Course { to: Band; whole: boolean }
export function courses(speed: number, from: Band): Course[] {
  if (speed < 1) return []
  const at = BANDS.indexOf(from), far = speed >= 5 ? 3 : speed >= 2 ? 2 : 0
  const step = (to: number): Course[] => (to < 0 || to >= BANDS.length ? [] : [{ to: BANDS[to], whole: Math.max(at, to) <= far }])
  const leap = (to: number): Course[] => (speed >= 5 && to >= 0 && Math.max(at, to) <= 2 ? [{ to: BANDS[to], whole: true }] : [])
  return [...leap(at - 2), ...step(at - 1), ...step(at + 1), ...leap(at + 2)]
}
export const flyTo = (gap: Gap, c: Course): Gap => (c.whole || gap.half === c.to ? { band: c.to } : { band: gap.band, half: c.to })

// Only small, quick ships can throw themselves about.
export type Move = 'faster' | 'slower' | 'fly' | 'evasive' | 'onTarget' | 'punch'
export const isSmall = (sil: number) => sil <= 4
export function canMove(move: Move, sil: number, speed: number, top: number): boolean {
  if (move === 'faster') return speed < top
  if (move === 'slower') return speed > 0
  if (move === 'fly') return speed > 0
  if (!isSmall(sil) || sil < 1) return false
  return move === 'punch' ? speed < top : speed >= 3
}
// One pilot maneuver a round. A small ship can make a second for 2 system strain.
export const SECOND = 2
export const movesMade = (f: Flight | undefined, round: number) => (f?.moved?.round === round ? f.moved.n : 0)
export const movesLeft = (f: Flight | undefined, round: number, sil: number) => Math.max(0, (isSmall(sil) ? 2 : 1) - movesMade(f, round))
export function afterMove(f: Flight | undefined, move: Move, round: number, top: number): { flight: Flight; strain: number } {
  const n = movesMade(f, round), speed = speedIn(f, top)
  const to = move === 'faster' ? Math.min(top, speed + 1) : move === 'slower' ? Math.max(0, speed - 1) : move === 'punch' ? top : speed
  return {
    strain: (n ? SECOND : 0) + (move === 'punch' ? top - speed : 0),
    flight: { ...f, speed: to, moved: { round, n: n + 1 }, ...(move === 'evasive' && { evasive: round }), ...(move === 'onTarget' && { onTarget: round }) },
  }
}

// An extra maneuver doesn't count against the round's own.
export const canFree = (f: Flight | undefined, round: number) => f?.free === round
export function afterFree(f: Flight, move: Move, round: number, top: number) {
  const { free: _, ...rest } = f, { moved, ...still } = rest, { flight, strain } = afterMove(still, move, round, top)
  const { moved: __, ...out } = flight
  return { strain, flight: { ...out, ...(moved && { moved }) } }
}

// Evasive Maneuvers and Stay on Target last until the end of the pilot's next turn.
export const lasting = (since: number | undefined, round: number, done: boolean) => since === round || (since === round - 1 && !done)
export interface Flying { evasive: boolean; onTarget: boolean }
export const flying = (f: Flight | undefined, round: number, done: boolean): Flying => ({ evasive: lasting(f?.evasive, round, done), onTarget: lasting(f?.onTarget, round, done) })
// The advantage lasts until the end of the following round, unless the other takes it back.
export const hasEdge = (s: Sky, who: string, over: string, round: number) => { const since = s.flight?.[who]?.edge?.[over]; return since !== undefined && round - since <= 1 && round >= since }

// What both pilots' flying does to a shot.
export const shotChanges = (shooter: Flying, target: Flying, edge: boolean) => ({
  harder: edge ? 0 : +shooter.evasive + +target.evasive,
  better: +shooter.onTarget + +target.onTarget,
})

const rivals = (a: string, b: string) => [a, b].sort().join('|')
export function gainDifficulty(s: Sky, who: string, over: string, mine: number, theirs: number): number {
  const d = mine - theirs
  return Math.min(5, (d >= 1 ? 1 : d === 0 ? 2 : d === -1 ? 3 : 4) + (s.gains?.[rivals(who, over)] ?? 0))
}
export function gained(s: Sky, who: string, over: string, round: number): Pick<Sky, 'flight' | 'gains'> {
  const theirs = { ...s.flight?.[over]?.edge }
  delete theirs[who]
  const k = rivals(who, over)
  return { gains: { ...s.gains, [k]: (s.gains?.[k] ?? 0) + 1 }, flight: { ...s.flight, [over]: { ...s.flight?.[over], edge: theirs }, [who]: { ...s.flight?.[who], edge: { ...s.flight?.[who]?.edge, [over]: round } } } }
}

// Handling helps or hinders every piloting check.
export const handlingDice = (n: number): Die[] => Array<Die>(Math.abs(n)).fill(n > 0 ? 'b' : 's')
// Flying through something dangerous: the higher of speed and half the size is the difficulty, the
// lower is how many dice are upgraded, and the danger itself adds setback.
export function hazardDice(speed: number, sil: number, danger: number): Die[] {
  const size = Math.ceil(sil / 2), high = Math.max(speed, size), low = Math.min(speed, size)
  return [...Array<Die>(high - low).fill('p'), ...Array<Die>(low).fill('r'), ...Array<Die>(danger).fill('s')]
}

// Shields: a point moves from one side to another, to at most 4. Ships of size 4 or less have only
// fore and aft.
export const sidesOf = (sil: number): Arc[] => (isSmall(sil) ? ['fore', 'aft'] : ['fore', 'port', 'starboard', 'aft'])
export const angledBy = (f: Flight | undefined, arc: Arc, defense: number) => Math.min(4, Math.max(0, defense + (f?.angled?.[arc] ?? 0)))
export function angle(f: Flight | undefined, from: Arc, to: Arc): Flight {
  const a = f?.angled ?? {}
  return { ...f, angled: { ...a, [from]: (a[from] ?? 0) - 1, [to]: (a[to] ?? 0) + 1 } }
}
// A small ship keeps turning its strongest side to whoever is shooting, unless they have the advantage.
export const strongest = (defense: Record<Arc, number>): Arc => (defense.aft > defense.fore ? 'aft' : 'fore')
