import { type Craft, hasStats } from '../model'

// Where the party's other ships are. The hangar has only so many berths; anything too big for it
// flies in formation with the cruiser, or is away.
export type Place = 'hangar' | 'formation' | 'away'
export const PLACES: Record<Place, string> = { hangar: 'In the hangar', formation: 'In formation', away: 'Away' }
export const HANGAR_SIZE = 6

type Fleet = Record<string, Craft>
// Ships from before there was a hangar have neither a place nor a size, so go by what is known.
export const placeOf = (c: Craft): Place => c.place ?? (c.launched ? 'formation' : hasStats(c) ? 'hangar' : 'away')
// Berths it takes up in a hangar. 0: too big to dock.
export function berthsOf(c: Craft): number {
  if (c.berths !== undefined) return c.berths
  if (/shuttle/i.test(`${c.type} ${c.name}`)) return 2
  return hasStats(c) ? berthsForSize(c.silhouette) : 0
}
export const berthsForSize = (silhouette: number) => (silhouette > 4 ? 0 : silhouette === 4 ? 2 : 1)
export const at = (fleet: Fleet, place: Place) => Object.entries(fleet).filter(([, c]) => !c.destroyed && placeOf(c) === place).sort(([, a], [, b]) => berthsOf(a) - berthsOf(b) || a.name.localeCompare(b.name))
export const lost = (fleet: Fleet) => Object.entries(fleet).filter(([, c]) => c.destroyed).sort(([, a], [, b]) => a.name.localeCompare(b.name))
export const berthsUsed = (fleet: Fleet) => at(fleet, 'hangar').reduce((n, [, c]) => n + berthsOf(c), 0)

// Why it can't dock, or nothing if it can.
export function noDock(fleet: Fleet, id: string, size: number): string {
  const c = fleet[id], needs = berthsOf(c), { [id]: _, ...rest } = fleet, free = Math.max(0, size - berthsUsed(rest))
  if (!needs) return 'Too big for the hangar'
  return needs > free ? `Needs ${needs} ${needs === 1 ? 'berth' : 'berths'}, and ${free || 'none'} ${free === 1 ? 'is' : 'are'} free` : ''
}
// `launched` is kept in step for the notes and older copies of the app.
export const movedTo = (c: Craft, place: Place): Craft => ({ ...c, place, launched: place === 'formation' })
