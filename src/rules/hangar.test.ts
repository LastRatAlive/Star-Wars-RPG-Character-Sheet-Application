import { describe, expect, it } from 'vitest'
import type { Craft } from '../model'
import { at, berthsOf, berthsUsed, movedTo, noDock, placeOf } from './hangar'

const ship = (over: Partial<Craft> = {}): Craft => ({
  name: 'Fighter', type: '', pilot: '', silhouette: 3, armor: 2, notes: '', hullTrauma: 0, hullThreshold: 6, systemStrain: 0, strainThreshold: 7,
  speed: 5, handling: 3, defense: null, weapons: '', launched: false, destroyed: false, ...over,
})
const shuttle = ship({ name: 'Shuttle', silhouette: 4 }), prize = ship({ name: 'Prize', hullThreshold: 0, silhouette: 0 })
const fleet = { a: ship(), b: ship(), c: ship(), shuttle, prize }

describe('hangar', () => {
  it('works out where ships from before the hangar are', () => {
    expect([placeOf(ship()), placeOf(ship({ launched: true })), placeOf(prize)]).toEqual(['hangar', 'formation', 'away'])
    expect(placeOf(ship({ place: 'away', launched: true }))).toBe('away')
  })
  it('counts berths by size, unless one is set', () => {
    expect([ship(), shuttle, prize, ship({ silhouette: 5 }), ship({ type: 'Captured Shuttle', hullThreshold: 0 }), ship({ berths: 3 })].map(berthsOf)).toEqual([1, 2, 0, 0, 2, 3])
    expect(berthsUsed(fleet)).toBe(5)
  })
  it('docks only what fits', () => {
    const more = { ...fleet, d: ship({ place: 'formation' }), e: { ...shuttle, place: 'formation' as const } }
    expect(noDock(more, 'd', 6)).toBe('')
    expect(noDock(more, 'e', 6)).toBe('Needs 2 berths, and 1 is free')
    expect(noDock(more, 'd', 5)).toBe('Needs 1 berth, and none are free')
    expect(noDock(more, 'prize', 6)).toBe('Too big for the hangar')
    expect(noDock(fleet, 'a', 5)).toBe('') // its own berth doesn't count against it
  })
  it('frees a berth when a ship launches or is lost', () => {
    expect(berthsUsed({ ...fleet, a: movedTo(fleet.a, 'formation') })).toBe(4)
    expect(berthsUsed({ ...fleet, shuttle: { ...shuttle, destroyed: true } })).toBe(3)
    expect(movedTo(fleet.a, 'formation').launched).toBe(true)
    expect(at(fleet, 'hangar').at(-1)![0]).toBe('shuttle')
  })
})
