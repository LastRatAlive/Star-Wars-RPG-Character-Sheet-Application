import { describe, expect, it } from 'vitest'
import { type Encounter, pcLooks } from './encounter'
import { newShipRound } from './shipRound'
import { withWings } from './wings'
import { readCode, tableCode, tableView, type SharedRoll } from './table'

const foe = (name: string, state: string, down = false) => ({ name, state, down, melee: 2, ranged: 1, adversary: 3, resist: 'rrp' })
const enc: Encounter = {
  id: 'e', round: 2, init: { 'character:zara': { who: 'Zara', s: 3, a: 0 } }, turns: {}, foeTurns: { thug: true },
  foes: { thug: { ...foe('Masked thug', 'hurt'), init: { s: 4, a: 0 } }, boss: { ...foe('Boss', 'down', true), init: { s: 1, a: 0 } } },
}
const roll = (over: Partial<SharedRoll> = {}): SharedRoll => ({ id: 'r', player: 'Pat', who: 'Zara', what: 'Pistol', faces: [{ die: 'g', face: 'S' }], damage: 6, ...over })

describe('what the tabletop panel is sent', () => {
  it('shows the turn order, whose turn it is, and how everyone looks', () => {
    const v = tableView('Test', enc, [])
    expect(v.fight?.order).toEqual([
      { name: 'Masked thug', roll: '', side: 'foe', now: false, done: true, down: false },
      { name: 'Any player', roll: 'Zara', side: 'pc', now: true, done: false, down: false },
      { name: 'Boss', roll: '', side: 'foe', now: false, done: false, down: true },
    ])
    expect(v.fight?.foes).toEqual([{ name: 'Boss', state: 'down', down: true }, { name: 'Masked thug', state: 'hurt', down: false }])
  })
  it('lists the party before those fighting beside them, in words only', () => {
    const health = { wounds: 7, mostWounds: 12, strain: 3, mostStrain: 13 }
    const party = [{ name: 'Zara', ...pcLooks(health, enc, 'Zara') }, { name: 'Ash', ...pcLooks({ ...health, strain: 14 }, enc, 'Ash') }]
    const v = tableView('Test', { ...enc, allies: { squad: foe('Deck crew', '2 of 4 standing') } }, [], null, {}, party)
    expect(v.fight?.allies).toEqual([{ name: 'Ash', state: 'down', down: true }, { name: 'Zara', state: 'badly hurt', down: false }, { name: 'Deck crew', state: '2 of 4 standing', down: false }])
    for (const secret of ['wounds', 'most', '12', '13']) expect(JSON.stringify(v)).not.toContain(secret)
  })
  it('says how a character looks', () => {
    const looks = (wounds: number, crits: object[] = []) => pcLooks({ wounds, mostWounds: 12, strain: 0, mostStrain: 10, crits: crits as never }, enc, 'Zara').state
    expect([looks(0), looks(6), looks(7), looks(12), looks(13)]).toEqual(['unhurt', 'hurt', 'badly hurt', 'badly hurt', 'down'])
    expect([looks(0, [{ name: 'Winded' }]), looks(3, [{ name: 'Winded', healed: true }])]).toEqual(['unhurt, critically injured', 'hurt'])
  })
  it('names the scene on the table, if there is one', () => expect([tableView('Test', null, [], null, {}, [], 'Dock').scene, 'scene' in tableView('Test', null, [])]).toEqual(['Dock', false]))
  it("lists who's in the scene, less anyone the fight already shows", () => {
    const cast = ['Zara', 'Clerk', 'Boss', 'Ash']
    expect(tableView('Test', null, [], null, {}, [], 'Dock', cast).here).toEqual(['Ash', 'Boss', 'Clerk', 'Zara'])
    expect(tableView('Test', enc, [], null, {}, [{ name: 'Zara', state: 'unhurt', down: false }], 'Dock', cast).here).toEqual(['Ash', 'Clerk'])
  })
  it('sends nothing about a fight when there is none', () => expect(tableView('Test', null, []).fight).toBeNull())
  it('shows a ship fight, with our wings and how enemy ships look', () => {
    const fighter = { name: 'F', type: '', pilot: '', silhouette: 3, armor: 2, notes: 'x', hullTrauma: 0, hullThreshold: 6, systemStrain: 0, strainThreshold: 7, speed: 5, handling: 3, defense: null, weapons: '', launched: true, destroyed: false }
    const wing = { name: 'Alpha', craft: ['a', 'b'], by: 'Pat', agility: 3, gunners: '', from: 1 }
    const craft = { a: fighter, b: { ...fighter, destroyed: true } }
    const ship = withWings({ ...newShipRound('s'), init: { Pat: { who: 'Zara', s: 1, a: 0 }, 'wing:w': { who: 'Alpha', s: 5, a: 0 }, 'wing:l': { who: 'Late', s: 6, a: 0 } }, wings: { w: wing, l: { ...wing, name: 'Late', from: 2 } },
      foes: { r: { ...foe('Raider', 'damaged'), init: { s: 2, a: 0 }, sil: 5, defense: { fore: 1, port: 1, starboard: 1, aft: 0 } } } }, craft)
    const v = tableView('Test', null, [], ship, craft)
    expect(v.ships?.order.map((s) => [s.name, s.roll, s.now])).toEqual([['Alpha', '', true], ['Raider', '', false], ['Any officer', 'Zara', false]])
    expect(v.ships?.allies[0]).toEqual({ name: 'Alpha', state: '1 of 2 flying', down: false })
    expect(v.ships?.foes).toEqual([{ name: 'Raider', state: 'damaged', down: false }])
    for (const secret of ['Pat', 'resist', 'adversary']) expect(JSON.stringify(v)).not.toContain(secret)
  })
  it('sends the character and the result, never the player or enemy stats', () => {
    const v = tableView('Test', enc, [roll(), roll({ id: 'd', who: 'Pat', what: 'Destiny', faces: [{ die: 'w', face: 'L' }], damage: null }), roll({ id: 'n', what: 'Rests', faces: [], damage: null })])
    expect(v.rolls.map((r) => [r.title, r.faces, r.good])).toEqual([['Zara: Pistol', 'g', true], ['Destiny', 'w', null], ['Zara: Rests', '', null]])
    expect(v.rolls[2].line).toBe('')
    for (const secret of ['Pat', 'resist', 'adversary', 'melee']) expect(JSON.stringify(v)).not.toContain(secret)
  })
  it('reads back its own code and refuses anything else', () => {
    const id = '0123456789abcdef0123456789abcdef'
    expect(readCode(` ${tableCode('my-game', id)} `)).toEqual({ campaign: 'my-game', feed: id })
    for (const bad of ['', id, 'my-game', `a/b.${id}`, `my-game.${id}0`, 'my-game.XYZ']) expect(readCode(bad)).toBeNull()
  })
})
