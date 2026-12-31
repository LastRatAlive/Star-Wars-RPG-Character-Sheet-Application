import { describe, expect, it } from 'vitest'
import type { Ship, Zone } from '../model'
import type { CritRow } from './crits'
import { aimDice, blankShip, canCrit, type EnemyShip, flying, gunLines, gunQualities, hitEnemy, hitUs, isDown, ourDefense, parseGuns, reloading, type Shot, shown, sizeDifficulty, spend, teamWeapons, unhitEnemy, unhitUs } from './shipFire'
import type { Effect } from './shipRound'

const rows: CritRow[] = [
  { from: 1, to: 50, name: 'Shaken', text: '', severity: 1, strain: 2 },
  { from: 51, to: 140, name: 'Engine hit', text: '', severity: 2, system: 'engines' },
  { from: 141, to: 999, name: 'Vaporized', text: '', severity: 0 },
]
const shot = (over: Partial<Shot> = {}): Shot => ({ damage: 10, breach: 2, ion: false, arc: 'aft', crit: null, ...over })
const eff = (over: Partial<Effect>): Effect => ({ id: 'e', order: '', name: '', boost: 0, setback: 0, upgrade: 0, calm: 0, next: false, note: '', ...over })
const enemy = (over: Partial<EnemyShip> = {}) => ({ ...blankShip('Raider'), ...over })
const zone = (name: string, systems: string[] = []): Zone => ({ name, integrity: 10, maxIntegrity: 10, systems: Object.fromEntries(systems.map((s) => [s, { name: s, online: true, offlineEffect: '' }])) })
const ship = { armor: 5, hullTrauma: 0, hullThreshold: 45, systemStrain: 0, strainThreshold: 25, baseDefense: { fore: 2, port: 2, starboard: 2, aft: 1 }, power: { pool: 0, spent: [] }, crits: [],
  zones: { bridge: zone('Bridge'), fore: zone('Fore'), port: zone('Port'), starboard: zone('Starboard'), aft: zone('Aft', ['engines', 'hyperdrive']), core: zone('Core', ['shieldGenerator']) } } as unknown as Ship

describe('aiming', () => {
  it('is harder against smaller ships', () => {
    expect([sizeDifficulty(5, 5), sizeDifficulty(5, 8), sizeDifficulty(5, 4), sizeDifficulty(5, 3), sizeDifficulty(5, 1)]).toEqual([2, 2, 3, 4, 5])
  })
  it('adds defense, weapon qualities and hindering effects', () => {
    expect(aimDice(5, 5, 1, 'Accurate 1, Linked 3').join('')).toBe('bpps')
    expect(aimDice(5, 5, 1, 'Inaccurate 1', [eff({ setback: 2 }), eff({ upgrade: 1 })]).join('')).toBe('prssss')
  })
  it('reads qualities, and does not take Inaccurate for Accurate', () => {
    expect(gunQualities('Breach 4, Linked 1, Slow-Firing 2')).toMatchObject({ breach: 4, linked: 1, slow: 2, ion: false, accurate: 0 })
    expect(gunQualities('Inaccurate 1, Ion')).toMatchObject({ accurate: 0, inaccurate: 1, ion: true })
  })
  it('spends each advantage once', () => {
    const start = { advantage: 7, triumph: 1 }
    expect(canCrit(start, 3)).toBe(3)
    const one = spend(start, 2, 3, false)
    expect(one).toEqual({ advantage: 4, triumph: 0 })
    const two = spend(one, 0, 3, true)
    expect([two.advantage, canCrit(two, 3), canCrit(two, null)]).toEqual([2, 0, 0])
  })
  it('makes slow weapons wait', () => {
    expect([1, 2, 3].map((r) => reloading({ a: 1 }, 'a', r, 'Slow-Firing 1'))).toEqual([2, 1, 0])
    expect([reloading({ a: 1 }, 'a', 1, 'Linked 1'), reloading(undefined, 'a', 1, 'Slow-Firing 1')]).toEqual([0, 0])
  })
  it('counts overclocked shields, unless the generator is down', () => {
    const boost = [eff({ defense: 1, zone: 'aft' })]
    expect([ourDefense(ship, 'aft', boost), ourDefense(ship, 'port', boost)]).toEqual([2, 2])
    const dead = { ...ship, zones: { ...ship.zones, core: { ...ship.zones.core, systems: { shieldGenerator: { name: '', online: false, offlineEffect: '' } } } } }
    expect(ourDefense(dead, 'aft', boost)).toBe(0)
  })
})

describe('hitting an enemy ship', () => {
  it('takes armor off, less what the weapon breaches', () => {
    expect(hitEnemy(enemy(), shot(), rows).did).toEqual({ hull: 8, strain: 0, crit: null })
    expect(hitEnemy(enemy({ armor: 7 }), shot({ damage: 4, breach: 0, crit: { roll: 9, bonus: 0 } }), rows).text).toContain('no critical')
    expect(hitEnemy(enemy({ armor: 1 }), shot({ breach: 4 }), rows).did.hull).toBe(10)
  })
  it('puts ion damage on strain', () => expect(hitEnemy(enemy(), shot({ ion: true }), rows).did).toMatchObject({ hull: 0, strain: 8 }))
  it('adds 10 to a critical for each one before it, and undoes cleanly', () => {
    const first = hitEnemy(enemy(), shot({ crit: { roll: 45, bonus: 0 } }), rows)
    expect(first.did).toMatchObject({ strain: 2, crit: { name: 'Shaken' } })
    const second = hitEnemy(first.ship, shot({ crit: { roll: 45, bonus: 0 } }), rows)
    expect(second.did.crit?.name).toBe('Engine hit')
    expect(unhitEnemy(unhitEnemy(second.ship, first.did), second.did)).toEqual(enemy())
  })
  it('disables a ship past its threshold, or on the worst critical', () => {
    expect(isDown(enemy({ hullTrauma: 30 }))).toBe(false)
    expect(isDown(hitEnemy(enemy({ hullTrauma: 25 }), shot(), rows).ship)).toBe(true)
    expect(isDown(hitEnemy(enemy(), shot({ crit: { roll: 100, bonus: 60 } }), rows).ship)).toBe(true)
  })
  it('takes squadron craft out one at a time', () => {
    const wing = enemy({ count: 4, hullThreshold: 6, armor: 2 })
    expect([6, 7, 12, 13, 24, 25].map((hullTrauma) => flying({ ...wing, hullTrauma }))).toEqual([4, 3, 3, 2, 1, 0])
    const r = hitEnemy(wing, shot({ damage: 3, breach: 0, crit: { roll: 5, bonus: 0 } }), rows)
    expect([flying(r.ship), unhitEnemy(r.ship, r.did).hullTrauma]).toEqual([3, 0])
  })
  it('never shows players its hull or armor', () => {
    expect(Object.keys(shown(enemy({ hullTrauma: 20 }))).sort()).toEqual(['adversary', 'defense', 'down', 'melee', 'name', 'ranged', 'sil', 'state'])
    expect(shown(enemy({ hullTrauma: 20 })).state).toBe('badly damaged')
  })
})

describe('being hit', () => {
  it('hurts the hull and the zone', () => {
    expect(hitUs(ship, 'aft', shot(), rows).did).toEqual({ hull: 7, strain: 0, zone: 'aft', integrity: 7, offline: [], crit: null })
  })
  it('knocks a zone out, and undoing brings everything back', () => {
    const r = hitUs(ship, 'aft', shot({ damage: 15, crit: { roll: 60, bonus: 0 } }), rows)
    expect(r.did).toMatchObject({ hull: 12, integrity: 10, offline: ['engines', 'hyperdrive'], crit: { name: 'Engine hit' } })
    expect(r.ship.zones.aft.systems.engines.online).toBe(false)
    expect(unhitUs(r.ship, r.did)).toEqual(ship)
  })
  it('brings back a system a critical alone knocked out', () => {
    const r = hitUs(ship, 'aft', shot({ damage: 6, crit: { roll: 60, bonus: 0 } }), rows)
    expect(r.did.offline).toEqual([])
    expect(unhitUs(r.ship, r.did)).toEqual(ship)
  })
  it('leaves other hits alone when one is undone', () => {
    const a = hitUs(ship, 'aft', shot(), rows), b = hitUs(a.ship, 'port', shot(), rows)
    expect(unhitUs(b.ship, a.did)).toEqual(hitUs(ship, 'port', shot(), rows).ship)
  })
})

it('reads weapons typed one to a line', () => {
  const g = parseGuns('Turbolaser; 9; 3; Port or Starboard; Medium; Breach 2, Slow-Firing 1\nIon cannon; 7; -; Fore; Long; Ion; 4\n\n')
  expect(g).toEqual([{ name: 'Turbolaser', damage: 9, crit: 3, arc: 'Port or Starboard', range: 'Medium', qualities: 'Breach 2, Slow-Firing 1' }, { name: 'Ion cannon', damage: 7, crit: null, arc: 'Fore', range: 'Long', qualities: 'Ion', ammo: 4 }])
  expect(parseGuns(gunLines(g))).toEqual(g)
})

describe('enemy ship pictures', () => {
  it('shows players the picture, unless the ship goes by another name', () => {
    const e = { ...blankShip('Raider'), art: 'data:image/webp;base64,AAAA' }
    expect(shown(e).art).toBe(e.art)
    expect(shown({ ...e, listed: { id: 'r', name: 'Raider' } }).art).toBe(e.art)
    expect('art' in shown({ ...e, listed: { id: 'r', name: 'The Real Name' } })).toBe(false)
    expect('art' in shown(blankShip('Raider'))).toBe(false)
  })
})

describe('a team\'s weapons', () => {
  const gun = (name: string, team: string, over = {}) => ({ name, team, zone: 'fore', arc: 'Forward', damage: 6, crit: 3, range: 'Short', qualities: 'Slow-Firing 1', maxAmmo: null, ammo: null, online: true, ...over })
  const ship = { zones: { fore: { integrity: 5, systems: {} } }, weapons: { t: gun('Turbolaser', 'alpha'), m: gun('Missiles', 'alpha', { maxAmmo: 10, ammo: 9 }), q: gun('Quad laser', 'beta') } } as unknown as Ship
  const list = (s: Ship, round = 1, fired = {}) => teamWeapons(s, 'alpha', { round, fired }).map((w) => w.text)
  it('lists only its own, with shots left', () => expect(list(ship)).toEqual(['Missiles: 9 left', 'Turbolaser']))
  it('says what is keeping one from firing', () => {
    expect(list(ship, 2, { m: 1 })).toEqual(['Missiles: 9 left, reloading', 'Turbolaser'])
    expect(list(ship, 3, { m: 1 })).toEqual(['Missiles: 9 left', 'Turbolaser'])
    expect(list({ ...ship, weapons: { m: { ...ship.weapons.m, ammo: 0 }, t: { ...ship.weapons.t, online: false } } })).toEqual(['Missiles: out of ammunition', 'Turbolaser: out of action'])
  })
})
