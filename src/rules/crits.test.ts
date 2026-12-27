import { describe, expect, it } from 'vitest'
import type { Craft, Ship } from '../model'
import { breakSystem, charsNow, critCraft, critRow, type CritRow, critShip, critTotal, d100, healInjury, hullLimit, repairCrit, shieldsNow, speedNow, strainLimit, toInjury, untreated } from './crits'
import { dropMinion, newNpc, type NpcTemplate, standing } from './npc'
import { netDefense } from './zones'

const row = (from: number, to: number, x: Partial<CritRow> = {}): CritRow => ({ from, to, name: `R${from}`, text: '', severity: 1, ...x })
const rows = [row(1, 50), row(51, 100), row(101, 999, { severity: 0 })]
const sys = (online = true) => ({ name: '', online, offlineEffect: '' })
const zone = (systems = {}) => ({ name: '', integrity: 10, maxIntegrity: 10, systems })
const ship = { speed: 3, hullThreshold: 45, strainThreshold: 25, hullTrauma: 0, systemStrain: 0, baseDefense: { fore: 2, aft: 1, port: 1, starboard: 1 }, crits: [], power: { pool: 0, spent: [] },
  zones: { bridge: zone({ nav: sys() }), core: zone({ shieldGenerator: sys() }), fore: zone(), aft: zone(), port: zone(), starboard: zone() } } as unknown as Ship

describe('rolling', () => {
  it('rolls 1 to 100', () => expect([d100(() => 0), d100(() => 0.9999)]).toEqual([1, 100]))
  it('finds the row, however high the total', () => expect([1, 50, 51, 100, 101, 2000].map((n) => critRow(rows, n).from)).toEqual([1, 1, 51, 51, 101, 101]))
  it('never drops below 1', () => expect([critTotal(5, -20), critTotal(60, 20)]).toEqual([1, 80]))
})

describe('injuries', () => {
  it('lowers a random characteristic until healed, to a minimum of 1', () => {
    const hurt = toInjury(row(1, 5, { char: true }), 3, () => 0.95)
    expect(hurt.char).toBe('WIL')
    const chars = { BR: 3, AG: 2, INT: 2, CUN: 2, WIL: 2, PR: 1 }
    expect(charsNow(chars, [hurt]).WIL).toBe(1)
    expect(charsNow(chars, [hurt, hurt, hurt]).WIL).toBe(1)
    expect(charsNow(chars, undefined)).toEqual(chars)
  })
  it('keeps a permanent effect after healing, but stops counting it', () => {
    const list = [toInjury(row(1, 5), 2), toInjury(row(6, 9, { lasting: true }), 7)]
    expect(untreated(list)).toBe(2)
    expect(healInjury(list, 0)).toEqual([list[1]])
    const healed = healInjury(list, 1)
    expect([healed.length, untreated(healed), healInjury(healed, 1).length]).toEqual([2, 1, 1])
  })
})

describe('minion groups', () => {
  it('lose one minion to each critical injury', () => {
    let n = newNpc({ kind: 'minion', name: '', wounds: 5, chars: {}, skills: {} } as unknown as NpcTemplate, { count: 3 })
    const left = [1, 2, 3].map(() => { n = dropMinion(n); return standing(n) })
    expect(left).toEqual([2, 1, 0])
    expect(standing(dropMinion({ ...n, taken: 3 }))).toBe(2)
  })
})

describe('ship critical hits', () => {
  it('lowers shields in the arc hit and the others', () => {
    const s = critShip(ship, row(1, 9, { shields: [-99, -1] }), 5, 'fore', 'fore')
    expect((['fore', 'aft'] as const).map((a) => netDefense(s, a))).toEqual([0, 0])
    const one = critShip(ship, row(1, 9, { shields: [-1, 0] }), 5, 'fore', 'fore')
    expect((['fore', 'aft'] as const).map((a) => netDefense(one, a))).toEqual([1, 1])
    const angled = { ...s, power: { pool: 1, spent: [{ action: 'angleDeflectors' as const, zone: 'fore' as const }] } }
    expect(netDefense(angled, 'fore')).toBeGreaterThan(0)
    expect(netDefense({ ...angled, crits: critShip(ship, row(1, 9, { shieldsOut: true }), 5, 'fore', 'fore').crits }, 'fore')).toBe(0)
  })
  it('turns shield loss into strain on a ship without shields', () => {
    const r = row(1, 9, { shields: [-1, 0], bareStrain: 2, strain: 1 })
    expect(critShip(ship, r, 5, 'fore', 'fore').systemStrain).toBe(1)
    expect(critShip({ ...ship, baseDefense: { fore: 0, aft: 0, port: 0, starboard: 0 } }, r, 5, 'fore', 'fore').systemStrain).toBe(3)
  })
  it('slows the ship to no less than 1, or stops it', () => {
    const slow = { name: '', zone: 'aft', effect: '', repair: '', speed: 'slower' } as const
    expect([speedNow({ speed: 3, crits: [slow] }), speedNow({ speed: 1, crits: [slow] }), speedNow({ speed: 0, crits: [slow] }), speedNow({ speed: 3, crits: [slow, { ...slow, speed: 'stopped' }] }), speedNow({ speed: 3 })]).toEqual([2, 1, 0, 0, 3])
  })
  it('halves both thresholds, once', () => {
    const s = critShip(critShip(ship, row(1, 9, { halved: true }), 5, 'core', 'fore'), row(1, 9, { halved: true }), 5, 'core', 'fore')
    expect([hullLimit(s), strainLimit(s), hullLimit(ship)]).toEqual([23, 13, 45])
  })
  it('knocks a system offline and brings it back when repaired', () => {
    const s = critShip(ship, row(1, 9, { system: 'nav' }), 5, 'fore', 'fore')
    expect(s.zones.bridge.systems.nav.online).toBe(false)
    expect(repairCrit(s, 0).zones.bridge.systems.nav.online).toBe(true)
    const twice = breakSystem(critShip(s, row(1, 9, { pick: true }), 5, 'fore', 'fore'), 1, 'bridge', 'nav')
    expect(repairCrit(twice, 0).zones.bridge.systems.nav.online).toBe(false)
    const gone = { ...s, zones: { ...s.zones, bridge: { ...s.zones.bridge, integrity: 0 } } }
    expect(repairCrit(gone, 0).zones.bridge.systems.nav.online).toBe(false)
  })
  it('works on small craft saved before critical hits existed', () => {
    const tie = { hullTrauma: 0, systemStrain: 0, speed: 5, defense: null, destroyed: false } as unknown as Craft
    const hit = critCraft(tie, row(1, 9, { bareStrain: 2, speed: 'slower' }), 5, 'fore')
    expect([hit.systemStrain, speedNow(hit), hit.destroyed, shieldsNow(hit, 1, 'fore')]).toEqual([2, 4, false, 1])
    expect(critCraft(tie, rows[2], 200, 'fore').destroyed).toBe(true)
  })
})
