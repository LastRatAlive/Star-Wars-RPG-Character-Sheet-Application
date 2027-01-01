import { describe, expect, it } from 'vitest'
import { type Encounter, foeFrom, newEncounter } from './encounter'
import { newNpc } from './npc'
import { newShipRound, type ShipRound } from './shipRound'
import { diceIn, forWhom, GIFTS, joins, momentOf, sideOf, sidesFrom, rollsIn, usedText, type Waiting, waitingFor } from './passed'

const die = (to: string, d: 'b' | 's'): Waiting => ({ id: to + d, player: 'P', from: 'A', to, die: d })

describe('dice passed on', () => {
  it('wait for the person they were given to', () => {
    const list = [die('B', 'b'), die('C', 's'), die('B', 's')]
    const waiting = (who: string) => waitingFor(list, who, 'party', null)
    expect(diceIn(waiting('B'))).toEqual(['b', 's'])
    expect(waiting('A')).toEqual([])
    expect([usedText(waiting('B')), usedText([die('B', 's'), die('B', 's')]), usedText([])]).toEqual(['1 boost, 1 setback passed on', '2 setback passed on', ''])
  })
  it('stay in the scene they came from when nobody is fighting', () => {
    const next: Waiting = { ...die('', 'b'), side: 'party', turn: '', scene: 'cell' }, gets = (place: string) => waitingFor([next], 'B', 'party', null, place).length
    expect([gets('cell'), gets('dinner'), gets('ship'), gets('')]).toEqual([1, 0, 0, 0])
  })
  it('belong to a ship battle only for those taking part', () => {
    const round = { ...newShipRound('s'), init: { Pat: { who: 'Ann', s: 2, a: 0 } }, turns: { Pat: { who: 'Ann', by: 'Pat', station: '', done: false, orders: [] } } } as unknown as ShipRound
    // Ann is giving orders, Bo is questioning a prisoner, Cy isn't in a scene and Di is in a fight.
    expect([rollsIn('Ann', 'bridge', false, round), rollsIn('Bo', 'cell', false, round), rollsIn('Cy', '', false, round), rollsIn('Di', 'dock', true, round)]).toEqual(['ship', 'cell', 'ship', 'dock'])
    expect([rollsIn('Ann', 'bridge', false, null), rollsIn('Cy', '', false, null)]).toEqual(['bridge', ''])
  })
  it('join checks, but not scores or Force dice alone', () => {
    expect([joins('Cool', ['g', 'p']), joins('Initiative (Cool)', ['g']), joins('Catches their breath (Cool)', ['y']), joins('Move', ['w', 'w']), joins('Move with Discipline', ['w', 'y'])]).toEqual([true, false, false, false, true])
  })
  it('cost less when whoever acts next gets it', () => {
    expect(GIFTS.map((g) => [g.kind, g.die, g.cost])).toEqual([['next', 'b', 1], ['boost', 'b', 2], ['setback', 's', 2]])
  })
  describe('with no name', () => {
    const score = { s: 0, a: 0 }, foe = { name: 'X', state: '', down: false, melee: 0, ranged: 0, adversary: 0, init: { s: 1, a: 0 } }
    // A goes first, then the enemy, then B.
    const fight = (turns: Encounter['turns'], foeDone = false): Encounter => ({ ...newEncounter('f', { x: foe }), init: { a: { who: 'A', s: 2, a: 0 }, b: { who: 'B', ...score } }, turns, foeTurns: { x: foeDone } })
    const a = { who: 'A', done: false, key: 'a' }, done = { ...a, done: true }
    const given = momentOf(fight({ a }), null)!
    const next: Waiting = { id: 'n', player: 'P', from: 'A', to: '', die: 'b', side: 'party', turn: given.turn }
    const gets = (e: Encounter | null, who: string, side: 'party' | 'foes' | null = 'party') => waitingFor([next], who, side, momentOf(e, null)).length === 1
    it('wait for the turn to pass, and skip the enemy', () => {
      expect([gets(fight({ a }), 'A'), gets(fight({ a }), 'B')]).toEqual([false, false])
      expect([gets(fight({ a: done }), 'X', 'foes'), gets(fight({ a: done }), 'B')]).toEqual([false, false])
    })
    it('go to the ally whose turn it is, and nobody else', () => {
      const b = fight({ a: done, b: { who: 'B', done: false, key: 'b' } }, true), open = fight({ a: done }, true)
      expect([gets(b, 'B'), gets(b, 'C'), gets(b, 'A')]).toEqual([true, false, false])
      expect([gets(open, 'B'), gets(open, 'C'), gets(open, 'A')]).toEqual([true, true, false]) // nobody has claimed the turn yet
    })
    it('go to the next ally to roll when nobody is taking turns', () => {
      const free = { ...next, turn: '' }, now = (who: string, side: 'party' | 'foes' | null = 'party') => waitingFor([free], who, side, null).length === 1
      expect([now('B'), now('A'), now('X', 'foes'), now('Y', null)]).toEqual([true, false, false, false])
      expect(momentOf(newEncounter('f', {}), null)).toBeNull()
    })
    it('never go to someone in another fight, or in none', () => {
      const other = { ...fight({ a: done }, true), id: 'g' }
      expect([gets(other, 'B'), gets(null, 'B')]).toEqual([false, false])
    })
    it('say who they are for', () => {
      expect([forWhom(next), forWhom({ ...next, side: 'foes' }), forWhom({ ...next, to: 'B' })]).toEqual(['Next ally to act', 'Next enemy to act', 'B'])
      const sides = { party: ['A'], foes: ['X'], here: [], others: [] }
      expect([sideOf(sides, 'X', true), sideOf(sides, 'A', true), sideOf(sides, 'Q', true), sideOf(sides, 'Q', false)]).toEqual(['foes', 'party', null, 'party'])
    })
  })
  it('can go to anyone in the fight still up, by the name players see', () => {
    const n = { ...newNpc(), name: 'Real name' }, foe = { ...foeFrom(n), name: 'Stranger' }
    const enc = { foes: { a: foe, b: { ...foe, name: 'Fallen', down: true } }, allies: { c: { ...foe, name: 'Friend' } } }
    expect(sidesFrom(['Zed', 'Ann'], ['Contact'], null, enc, null, ['Guns'])).toEqual({ party: ['Ann', 'Friend', 'Zed'], foes: ['Stranger'], here: [], others: [] })
    expect(sidesFrom(['Zed', 'Ann'], ['Contact'], { characters: ['Ann'], npcs: ['Stranger', 'Friend', 'Clerk'] }, enc, null, [])).toEqual({ party: ['Ann', 'Friend'], foes: ['Stranger'], here: ['Clerk'], others: ['Zed'] })
    expect(sidesFrom(['Ann'], ['Contact', 'Ann'], null, null, null, ['Guns'])).toEqual({ party: ['Ann'], foes: [], here: [], others: ['Contact'] })
  })
})
