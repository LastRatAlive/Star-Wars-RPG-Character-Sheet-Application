import { describe, expect, it } from 'vitest'
import { foeFrom } from './encounter'
import { newNpc } from './npc'
import { canGive, diceIn, GIFTS, joins, sidesFrom, usedText, type Waiting, waitingFor } from './passed'

const die = (to: string, d: 'b' | 's'): Waiting => ({ id: to + d, player: 'P', from: 'A', to, die: d })

describe('dice passed on', () => {
  it('wait for the person they were given to', () => {
    const list = [die('B', 'b'), die('C', 's'), die('B', 's')]
    expect(diceIn(waitingFor(list, 'B'))).toEqual(['b', 's'])
    expect(waitingFor(list, 'A')).toEqual([])
    expect([usedText(waitingFor(list, 'B')), usedText([die('B', 's'), die('B', 's')]), usedText([])]).toEqual(['1 boost, 1 setback passed on', '2 setback passed on', ''])
  })
  it('join checks, but not scores or Force dice alone', () => {
    expect([joins('Cool', ['g', 'p']), joins('Initiative (Cool)', ['g']), joins('Catches their breath (Cool)', ['y']), joins('Move', ['w', 'w']), joins('Move with Discipline', ['w', 'y'])]).toEqual([true, false, false, false, true])
  })
  it('cost less for the next ally, who is never the one who rolled', () => {
    expect(GIFTS.map((g) => [g.kind, g.die, g.cost])).toEqual([['next', 'b', 1], ['boost', 'b', 2], ['setback', 's', 2]])
    expect(GIFTS.map((g) => canGive(g, 'A', 'A'))).toEqual([false, true, true])
    expect(GIFTS.map((g) => canGive(g, 'A', ''))).toEqual([false, false, false])
  })
  it('can go to anyone in the fight still up, by the name players see', () => {
    const n = { ...newNpc(), name: 'Real name' }, foe = { ...foeFrom(n), name: 'Stranger' }
    const enc = { foes: { a: foe, b: { ...foe, name: 'Fallen', down: true } }, allies: { c: { ...foe, name: 'Friend' } } }
    expect(sidesFrom(['Zed', 'Ann'], ['Contact'], enc, null, ['Guns'])).toEqual({ party: ['Ann', 'Friend', 'Zed'], foes: ['Stranger'], others: [] })
    expect(sidesFrom(['Ann'], ['Contact', 'Ann'], null, null, ['Guns'])).toEqual({ party: ['Ann'], foes: [], others: ['Contact'] })
  })
})
