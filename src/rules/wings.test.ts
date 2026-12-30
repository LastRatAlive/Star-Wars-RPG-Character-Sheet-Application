import { describe, expect, it } from 'vitest'
import type { Craft } from '../model'
import { currentSlot } from './encounter'
import { blankShip, copyShip } from './shipFire'
import { newShipRound } from './shipRound'
import { alike, asAllies, craftGuns, flyingIn, hitCraft, unhitCraft, type Wing, wingDice, wingOf, withWings } from './wings'

const craft = (over: Partial<Craft> = {}): Craft => ({ name: 'Fighter', type: 'Fighter', pilot: '', silhouette: 3, armor: 2, notes: '', hullTrauma: 0, hullThreshold: 6, systemStrain: 0, strainThreshold: 7, speed: 5, handling: 3, defense: null, weapons: '', launched: true, place: 'formation', destroyed: false, ...over })
const wing = (over: Partial<Wing> = {}): Wing => ({ name: 'Wing', craft: ['a', 'b', 'c'], by: '', agility: 3, gunners: 'yyg', from: 1, ...over })
const rows = [{ from: 1, to: 100, name: 'Shaken', text: '', severity: 1, strain: 2 }, { from: 101, to: 999, name: 'Vaporized', text: '', severity: 0 }]
const shot = { damage: 6, breach: 0, ion: false, arc: 'fore' as const, crit: null }

describe('wings', () => {
  it('fight worse as they lose ships', () => {
    expect([3, 2, 1].map((n) => wingDice(wing(), n).join(''))).toEqual(['yyg', 'ygg', 'ggg'])
    expect(wingDice(wing({ craft: ['a'], gunners: 'yygb' }), 1).join('')).toBe('yygb')
  })
  it('count only ships still in the fight', () => {
    const fleet = { a: craft(), b: craft({ hullTrauma: 7 }), c: craft({ place: 'hangar' }) }
    expect(flyingIn(wing(), fleet)).toEqual(['a'])
    expect(flyingIn(wing(), { a: craft({ destroyed: true }) })).toEqual([])
  })
  it('take their own turn, once they have launched and while any are left', () => {
    const r = { ...newShipRound('x'), init: { 'wing:w': { who: 'Wing', s: 3, a: 0 }, Player: { who: 'Officer', s: 1, a: 0 } }, wings: { w: wing({ from: 2 }) } }
    expect(currentSlot(withWings(r, { a: craft() }))?.id).toBe('Player')
    expect(currentSlot(withWings({ ...r, round: 2 }, { a: craft() }))?.id).toBe('wing:w')
    expect(currentSlot(withWings({ ...r, round: 2 }, {}))?.id).toBe('Player')
    expect([wingOf(r, 'wing:w')?.name, wingOf(r, 'Player')]).toEqual(['Wing', undefined])
  })
  it('take in ships from the GM’s list, without the GM’s notes', () => {
    const e = { ...blankShip('Hauler'), hullTrauma: 7, systemStrain: 2, notes: 'secret', art: 'pic', weapons: [{ name: 'Lasers', damage: 5, crit: 3, arc: 'All', range: 'Close', qualities: '' }] }
    const [c] = asAllies(e)
    expect(c).toMatchObject({ name: 'Hauler', hullTrauma: 7, systemStrain: 2, notes: '', art: 'pic', place: 'formation', visiting: true })
    expect(craftGuns(c.weapons)).toEqual(e.weapons)
    expect(asAllies({ ...e, name: 'Stranger', listed: { id: 'h', name: 'Hauler' } })[0].art).toBeUndefined()
    expect(copyShip(e)).toMatchObject({ name: 'Hauler (copy)', hullTrauma: 0, systemStrain: 0, notes: 'secret' })
  })
  it('split a squadron into the craft still flying', () => {
    const squad = { ...blankShip('Fighter'), silhouette: 3, count: 4, hullThreshold: 6, hullTrauma: 9 }
    const all = asAllies(squad)
    expect(all.map((c) => [c.name, c.hullTrauma])).toEqual([['Fighter 1', 0], ['Fighter 2', 0], ['Fighter 3', 3]])
    expect(all.every((c) => flyingIn(wing({ craft: ['x'] }), { x: c }).length === 1)).toBe(true)
    expect(asAllies({ ...squad, hullTrauma: 99 })).toEqual([])
  })
  it('group alike ships', () => {
    expect(alike([['a', craft()], ['s', craft({ type: 'Shuttle' })], ['b', craft({ name: 'Other' })]]).map((g) => g.map(([id]) => id))).toEqual([['a', 'b'], ['s']])
  })
  it('read weapons typed either way', () => {
    const want = { name: 'Lasers', damage: 5, crit: 3, range: 'Close', qualities: 'Linked 1' }
    expect(craftGuns('Lasers: Forward, Dmg 5, Crit 3, Close, Linked 1\nTBD (check stats)')).toEqual([{ ...want, arc: 'Forward' }])
    expect(craftGuns('Lasers; 5; 3; Fore; Close; Linked 1')).toEqual([{ ...want, arc: 'Fore' }])
  })
  it('take hits, and take them back', () => {
    const c = craft({ crits: [] }), hit = hitCraft(c, { ...shot, crit: { roll: 40, bonus: 0 } }, rows)
    expect([hit.craft.hullTrauma, hit.craft.systemStrain, hit.craft.crits?.length, hit.craft.destroyed]).toEqual([4, 2, 1, false])
    expect(unhitCraft(hit.craft, hit.did)).toEqual(c)
    const gone = hitCraft(c, { ...shot, crit: { roll: 100, bonus: 10 } }, rows)
    expect(gone.craft.destroyed).toBe(true)
    expect(unhitCraft(gone.craft, gone.did)).toEqual(c)
    expect(hitCraft(c, { ...shot, damage: 2 }, rows).craft).toEqual(c)
  })
})
