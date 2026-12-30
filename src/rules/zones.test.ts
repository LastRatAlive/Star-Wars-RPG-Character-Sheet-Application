import { describe, expect, it } from 'vitest'
import type { Ship, ZoneId } from '../model'
import { doneText } from './shipRound'
import { repairAdvice, wakeable, worstZone, zoneState } from './zones'

const zone = (name: string, integrity: number, online = true) => ({ name, integrity, maxIntegrity: 10, systems: { a: { name: `${name} system`, online } } })
const ship = (fore: number, core = 10, online = true) => ({ zones: { fore: zone('Fore', fore, online), core: zone('Core', core), aft: zone('Aft', 10) }, crits: [] }) as unknown as Ship

describe('repairs', () => {
  it('are pointed at the worst section', () => {
    expect([worstZone(ship(10)), worstZone(ship(0, 4)), worstZone(ship(6, 4))]).toEqual([null, 'fore', 'core'])
    expect([zoneState(ship(0).zones.fore), zoneState(ship(3).zones.fore)]).toEqual(['0 of 10, knocked out', '3 of 10'])
  })
  it('come with a warning when the team is needed more elsewhere', () => {
    expect(repairAdvice(ship(0), 'core')).toMatchObject({ send: 'fore', text: expect.stringContaining("isn't damaged") })
    expect(repairAdvice(ship(0, 4), 'core')?.text).toBe("They'd repair Core, at 4 of 10. Fore is at 0 of 10, knocked out.")
    expect([repairAdvice(ship(0), 'fore'), repairAdvice(ship(10), 'core'), repairAdvice(ship(4, 4), 'core')]).toEqual([null, null, null])
  })
  it('say when the section had nothing to mend', () => {
    const none = { strain: 0, integrity: 0 }
    expect(doneText({ ...none, hull: 3, zone: 'core' })).toBe('3 hull repaired, core had no damage to repair')
    expect(doneText({ ...none, hull: 3, zone: 'fore', integrity: 3 })).toBe('3 hull repaired, fore integrity +3')
    expect(doneText({ ...none, hull: 0, zone: '' })).toBe('nothing left to repair')
  })
  it('leave systems off until the section works and nothing else broke them', () => {
    const off = ship(3, 10, false)
    expect(wakeable(off)).toEqual([{ zone: 'fore', id: 'a', name: 'Fore system' }])
    expect([wakeable(ship(0, 10, false)), wakeable(ship(3))]).toEqual([[], []])
    expect(wakeable({ ...off, crits: [{ broke: { zone: 'fore' as ZoneId, id: 'a' } }] } as unknown as Ship)).toEqual([])
  })
})
