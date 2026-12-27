import { describe, expect, it } from 'vitest'
import type { CrewMember, Ship, Zone, ZoneId } from '../model'
import { suggestCasualties } from './casualties'
import { crewSetback, teamStatus, teamStrength } from './crew'
import { dicePool, oldroll, teamRoll } from './dice'
import { jump } from './fuel'
import { canSpend, tokensSpent } from './power'
import { applyHit, netDefense } from './zones'

const people = (statuses: string[]) => statuses.map((dutyStatus) => ({ dutyStatus }))
const repeat = (s: string, n: number) => Array(n).fill(s)

describe('crew strength', () => {
  it('leaves KIA and SWAPPED out of max, and counts only ACTIVE / ON DUTY as active', () => {
    const r = teamStrength(people(['ACTIVE / ON DUTY', 'WOUNDED', 'KIA', 'SWAPPED', 'ACTIVE / ON DUTY']))
    expect(r).toEqual({ max: 3, active: 2, efficiency: 2 / 3 })
  })

  it('matches the marines on the sheet: 17 of 19 is REDUCED with 1 setback', () => {
    const r = teamStrength(people([...repeat('ACTIVE / ON DUTY', 17), 'WOUNDED', 'WOUNDED']))
    expect(r.efficiency).toBeCloseTo(0.895, 3)
    expect(crewSetback(r.efficiency)).toBe(1)
    expect(teamStatus(r.active, r.efficiency)).toBe('REDUCED')
  })

  it('uses the 90 and 70 percent cut-offs', () => {
    expect(crewSetback(0.9)).toBe(0)
    expect(crewSetback(0.75)).toBe(1)
    expect(crewSetback(0.7)).toBe(1)
    expect(crewSetback(0.69)).toBe(2)
    expect(teamStatus(9, 0.9)).toBe('FULL STRENGTH')
    expect(teamStatus(2, 0.5)).toBe('CRITICAL LOSSES')
    expect(teamStatus(0, 0)).toBe('WIPED OUT')
  })

  it('gives Point Defense a setback die after losing 1 of its 4 gunners', () => {
    const r = teamStrength(people([...repeat('ACTIVE / ON DUTY', 3), 'WOUNDED']))
    expect(crewSetback(r.efficiency)).toBe(1)
  })
})

describe('dice', () => {
  it('upgrades the lower of characteristic and rank to yellow', () => {
    expect(dicePool(3, 1)).toEqual({ yellow: 1, green: 2 })
    expect(dicePool(2, 4)).toEqual({ yellow: 2, green: 2 })
    expect(dicePool(2, 0)).toEqual({ yellow: 0, green: 2 })
  })

  it('builds the same /oldroll text as the sheets', () => {
    expect(oldroll('Cearig Mod', 'Perception', 2, 1)).toBe('/oldroll input: yg text: Cearig Mod rolls Perception')
    expect(oldroll('Marines', 'Ranged (Heavy)', 3, 0, { setback: 1 })).toBe('/oldroll input: gggs text: Marines rolls Ranged (Heavy)')
  })

  it('applies upgrades to green dice first, then adds a green', () => {
    expect(oldroll('X', 'Y', 2, 1, { upgrades: 1 })).toBe('/oldroll input: yy text: X rolls Y')
    expect(oldroll('X', 'Y', 1, 1, { upgrades: 1 })).toBe('/oldroll input: yg text: X rolls Y')
  })
})

function testShip(): Ship {
  const zone = (name: string): Zone => ({
    name,
    integrity: 10,
    maxIntegrity: 10,
    systems: { turbolasers: { name: 'Turbolasers', online: true, offlineEffect: 'Battery cannot fire' } },
  })
  const ids: ZoneId[] = ['bridge', 'fore', 'aft', 'port', 'starboard', 'core']
  return {
    name: 'Iron Aegis', hullTrauma: 0, hullThreshold: 45, systemStrain: 0, strainThreshold: 25,
    armor: 4, speed: 4, handling: -2, silhouette: 5,
    baseDefense: { fore: 2, aft: 1, port: 1, starboard: 1 },
    zones: Object.fromEntries(ids.map((id) => [id, zone(id)])) as Ship['zones'],
    weapons: {},
    crits: [],
    power: { pool: 3, spent: [] },
    combat: { active: false, round: 0 },
  }
}

describe('team rolls', () => {
  it('matches the master sheet for the marines and a full-strength team', () => {
    expect(teamRoll('Stormtrooper Marine Detachment', 3, 1)).toBe('/oldroll input:gggs text:Stormtrooper Marine Detachment')
    expect(teamRoll('Helm & Navigation Watch', 2, 0)).toBe('/oldroll input:gg text:Helm & Navigation Watch')
  })
})

describe('hits and zones', () => {
  it('takes damage off hull trauma and the zone together', () => {
    const r = applyHit(testShip(), 'port', 4)
    expect(r.ship.hullTrauma).toBe(4)
    expect(r.ship.zones.port.integrity).toBe(6)
    expect(r.ship.zones.fore.integrity).toBe(10)
    expect(r.zoneDisabled).toBe(false)
  })

  it('knocks a zone offline at 0 integrity, without going below 0', () => {
    const r = applyHit(testShip(), 'port', 12)
    expect(r.ship.zones.port.integrity).toBe(0)
    expect(r.ship.zones.port.systems.turbolasers.online).toBe(false)
    expect(r.ship.hullTrauma).toBe(12)
    expect(r.zoneDisabled).toBe(true)
  })

  it('loses the ship only past 45 hull trauma', () => {
    const at45 = applyHit({ ...testShip(), hullTrauma: 40 }, 'core', 5)
    expect(at45.shipLost).toBe(false)
    expect(applyHit(at45.ship, 'aft', 1).shipLost).toBe(true)
  })

  it('adds Angle Deflectors to one arc only', () => {
    const ship = testShip()
    ship.power.spent = [{ action: 'angleDeflectors', zone: 'port' }]
    expect(netDefense(ship, 'port')).toBe(2)
    expect(netDefense(ship, 'starboard')).toBe(1)
  })
})

describe('defense with systems offline', () => {
  it('drops an arc to 0 when its deflector grid is offline', () => {
    const ship = testShip()
    ship.zones.port.systems.portDeflectors = { name: 'Port Deflector Grid', online: false, offlineEffect: '' }
    ship.power.spent = [{ action: 'angleDeflectors', zone: 'port' }]
    expect(netDefense(ship, 'port')).toBe(0)
    expect(netDefense(ship, 'starboard')).toBe(1)
  })

  it('drops every arc to 0 when the Shield Generator is offline', () => {
    const ship = testShip()
    ship.zones.core.systems.shieldGenerator = { name: 'Shield Generator', online: false, offlineEffect: '' }
    expect(netDefense(ship, 'fore')).toBe(0)
    expect(netDefense(ship, 'aft')).toBe(0)
  })
})

describe('power tokens', () => {
  it('uses the Ship_Status costs and refuses overspending', () => {
    const spent = [{ action: 'concentrateForwardFirepower' as const }]
    expect(tokensSpent(spent)).toBe(2)
    expect(canSpend(3, spent, { action: 'angleDeflectors', zone: 'fore' })).toBe(true)
    expect(canSpend(3, spent, { action: 'emergencyLifeSupport' })).toBe(false)
  })

  it('needs a zone for zone actions', () => {
    expect(canSpend(3, [], { action: 'emergencyContainment' })).toBe(false)
  })
})

describe('casualties', () => {
  const crew: CrewMember[] = [
    { serviceId: 'IMP-321', name: 'A', role: '', station: 'Fore', team: 'pointDefense', zone: 'fore', dutyStatus: 'ACTIVE / ON DUTY' },
    { serviceId: 'IMP-322', name: 'B', role: '', station: 'Fore', team: 'pointDefense', zone: 'fore', dutyStatus: 'WOUNDED' },
    { serviceId: 'IMP-323', name: 'C', role: '', station: 'Aft', team: 'pointDefense', zone: 'aft', dutyStatus: 'ACTIVE / ON DUTY' },
    { serviceId: 'TK-601', name: 'D', role: '', station: 'Mobile', team: 'marines', zone: 'core', dutyStatus: 'ACTIVE / ON DUTY' },
  ]

  it('suggests only on-duty crew in the zone hit', () => {
    expect(suggestCasualties(crew, 'fore', 5).map((c) => c.serviceId)).toEqual(['IMP-321'])
  })

  it('uses a mobile team member\'s current zone', () => {
    const where = (c: CrewMember) => (c.serviceId === 'TK-601' ? 'aft' : c.zone)
    const ids = suggestCasualties(crew, 'aft', 5, where).map((c) => c.serviceId).sort()
    expect(ids).toEqual(['IMP-323', 'TK-601'])
  })
})

describe('fuel', () => {
  it('uses 5% per jump and refuses a jump without enough fuel', () => {
    expect(jump(80)).toEqual({ fuel: 75, ok: true })
    expect(jump(4)).toEqual({ fuel: 4, ok: false })
  })
})
