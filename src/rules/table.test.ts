import { describe, expect, it } from 'vitest'
import type { Encounter } from './encounter'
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
  it('sends nothing about a fight when there is none', () => expect(tableView('Test', null, []).fight).toBeNull())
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
