import { describe, expect, it } from 'vitest'
import type { CrewMember, Ship, Zone, ZoneId } from '../model'
import { suggestCasualties } from './casualties'
import { endCombat, hitCraft, nextRound, repairZone, startCombat, weaponReady } from './combat'
import { crewSetback, teamStatus, teamStrength } from './crew'
import { commandDice, dicePool } from './dice'
import { jump } from './fuel'
import { actionSound, newFeedId, readySound, SOUNDS, teamSound, weaponSound } from './sounds'
import { FACES, parsePool, roll, tally, describe as describeRoll } from './roller'
import { cargoUsed, fillBoxes, jumpsLeft, uncounted } from './logistics'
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
    expect(commandDice(3, 0, 1).join('')).toBe('gggs')
    expect(commandDice(2, 0, 0).join('')).toBe('gg')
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

describe('combat rounds', () => {
  it('starts at round 1, counts up, and clears power spent each round', () => {
    const ship = { ...testShip(), power: { pool: 3, spent: [{ action: 'angleDeflectors' as const, zone: 'fore' as const }] } }
    const r1 = startCombat(ship)
    expect(r1.combat).toEqual({ active: true, round: 1 })
    expect(r1.power.spent).toEqual([])
    const r2 = nextRound({ ...r1, power: ship.power })
    expect(r2.combat.round).toBe(2)
    expect(r2.power.spent).toEqual([])
    expect(endCombat(r2).combat).toEqual({ active: false, round: 0 })
  })
})

describe('weapons', () => {
  const armed = () => {
    const ship = testShip()
    ship.zones.port.systems.portTurbolasers = { name: 'Port Turbolasers', online: true, offlineEffect: '' }
    ship.weapons = {
      portTurbolasers: { name: 'Port', team: 'gunneryAlpha', zone: 'port', arc: 'Port', damage: 9, crit: 3, range: 'Medium', qualities: '', maxAmmo: null, ammo: null, online: true },
      missiles1: { name: 'Missiles', team: 'gunneryAlpha', zone: 'fore', arc: 'Forward', damage: 6, crit: 3, range: 'Short', qualities: '', maxAmmo: 10, ammo: 0, online: true },
    }
    return ship
  }
  it('is ready only with its system online, its zone intact and ammo left', () => {
    const ship = armed()
    expect(weaponReady(ship, 'portTurbolasers')).toBe(true)
    expect(weaponReady(ship, 'missiles1')).toBe(false)
    ship.zones.port.systems.portTurbolasers.online = false
    expect(weaponReady(ship, 'portTurbolasers')).toBe(false)
    expect(weaponReady(applyHit(armed(), 'port', 10).ship, 'portTurbolasers')).toBe(false)
  })
})

describe('repairs and small craft', () => {
  it('repairs a zone up to its maximum only', () => {
    const hit = applyHit(testShip(), 'aft', 6).ship
    expect(repairZone(hit, 'aft', 3).zones.aft.integrity).toBe(7)
    expect(repairZone(hit, 'aft', 99).zones.aft.integrity).toBe(10)
  })
  it('destroys a craft only past its hull threshold, without touching the cruiser', () => {
    const tie = { name: 'TIE', type: '', pilot: '', silhouette: 3, armor: 2, notes: '', hullTrauma: 0, hullThreshold: 6, systemStrain: 0, strainThreshold: 7,
      speed: 5, handling: 3, defense: { fore: 0, aft: 0 }, weapons: '', launched: true, destroyed: false }
    expect(hitCraft(tie, 6).destroyed).toBe(false)
    expect(hitCraft(tie, 7).destroyed).toBe(true)
    expect(hitCraft(tie, 0, 3).systemStrain).toBe(3)
  })
})

describe('logistics', () => {
  const item = (encumbrance: number | null) => ({ name: '', category: '', bay: '', quantity: 1, encumbrance, origin: '', note: '' })
  it('matches the sheet: 430 used, with TBD cargo left out and counted separately', () => {
    const hold = [item(150), item(80), item(50), item(100), item(50), item(null), item(null)]
    expect(cargoUsed(hold)).toBe(430)
    expect(uncounted(hold)).toBe(2)
  })
  it('matches the sheet: 95% fuel is 19 jumps', () => {
    expect(jumpsLeft(95, 5)).toBe(19)
  })
  it('fills thread boxes within their limits', () => {
    expect(fillBoxes(1, 3, 1)).toEqual({ filled: 2, complete: false })
    expect(fillBoxes(2, 3, 5)).toEqual({ filled: 3, complete: true })
    expect(fillBoxes(0, 3, -1)).toEqual({ filled: 0, complete: false })
  })
})

describe('narrative dice', () => {
  const count = (die: keyof typeof FACES, sym: string) => FACES[die].reduce((n, f) => n + [...f].filter((c) => c === sym).length, 0)
  it('has the right number of faces on each die', () => {
    expect(Object.fromEntries(Object.entries(FACES).map(([d, f]) => [d, f.length]))).toEqual({ b: 6, s: 6, g: 8, p: 8, y: 12, r: 12, w: 12 })
  })
  it('has the standard symbol counts', () => {
    expect([count('g', 'S'), count('g', 'A')]).toEqual([5, 5])
    expect([count('y', 'S'), count('y', 'A'), count('y', 'R')]).toEqual([9, 8, 1])
    expect([count('p', 'F'), count('p', 'T')]).toEqual([4, 6])
    expect([count('r', 'F'), count('r', 'T'), count('r', 'D')]).toEqual([8, 8, 1])
    expect([count('b', 'S'), count('b', 'A'), count('s', 'F'), count('s', 'T')]).toEqual([2, 4, 2, 2])
    expect([count('w', 'L'), count('w', 'N')]).toEqual([8, 8])
  })
  it('reads the same letters as the Discord bot', () => {
    expect(parsePool('yyggbs')).toEqual(['y', 'y', 'g', 'g', 'b', 's'])
    expect(parsePool('ppr w')).toEqual(['p', 'p', 'r', 'w'])
  })
  it('cancels successes against failures and advantage against threat', () => {
    const r = tally([{ die: 'g', face: 'SS' }, { die: 'p', face: 'FT' }, { die: 'b', face: 'AA' }])
    expect([r.success, r.advantage, r.succeeded]).toEqual([1, 1, true])
  })
  it('counts triumph as a success and despair as a failure, and keeps both', () => {
    const r = tally([{ die: 'y', face: 'R' }, { die: 'r', face: 'D' }])
    expect([r.success, r.triumph, r.despair, r.succeeded]).toEqual([0, 1, 1, false])
    expect(describeRoll(r)).toBe('no net successes, 1 triumph, 1 despair')
  })
  it('rolls a face from each die', () => {
    const always = (x: number) => () => x
    expect(roll(['g', 'g'], always(0.99)).faces.map((f) => f.face)).toEqual(['AA', 'AA'])
    expect(roll(['y'], always(0.99)).triumph).toBe(1)
  })
})

describe('sounds', () => {
  it('picks a known sound for every kind of weapon', () => {
    const pick = (name: string, skill: string) => weaponSound({ name, skill })
    expect([pick('E-11', 'RANGHVY'), pick('Pistol', 'RANGLT'), pick('E-web', 'GUNN'), pick('Truncheon', 'MELEE'), pick('Fists', 'BRAWL'), pick('Saber', 'LTSABER'), pick('Frag grenade', 'RANGLT')])
      .toEqual(['blaster', 'blaster', 'heavy-weapon', 'melee', 'brawl', 'lightsaber', 'explosion'])
    expect(['GUNN', 'Gunnery', 'COMP', 'Computers', 'MECH', ''].map(teamSound)).toEqual(['ship-guns', 'ship-guns', 'scan', 'scan', undefined, undefined])
    expect(actionSound({ name: 'Long Look', effect: 'Scans a ship for weak points.' })).toBe('scan')
    expect(actionSound({ name: 'Wide Sensor Sweep', effect: '' })).toBe('scan')
    expect(actionSound({ name: 'Jam Them', effect: 'Blinds enemy sensor arrays.' })).toBeUndefined()
    expect(Object.keys(SOUNDS).every((s) => /^[a-z0-9-]{1,40}$/.test(s))).toBe(true)
  })
  it('arms only what is thrown by hand', () => {
    const names = ['Frag Grenade', 'Thermal Detonator', 'Grenade Launcher', 'E-11', 'Shaped Charge']
    expect(names.map((name) => readySound({ name }))).toEqual(['grenade-primed', 'grenade-primed', undefined, undefined, undefined])
  })
  it('makes long feed IDs that differ', () => {
    expect(newFeedId()).toMatch(/^[0-9a-f]{32}$/)
    expect(newFeedId()).not.toBe(newFeedId())
  })
})
