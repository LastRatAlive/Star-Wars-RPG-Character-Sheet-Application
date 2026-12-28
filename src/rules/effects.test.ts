import { describe, expect, it } from 'vitest'
import { addEffect, effectsNow, hinder, setEffect, turnsLeft } from './effects'
import { against, type Encounter, foeFrom, newEncounter } from './encounter'
import { newNpc } from './npc'
import { triggers } from './qualities'

const at = (round: number, gone = false): Encounter => ({ ...newEncounter('f', {}), round, foeTurns: gone ? { x: true } : {} })
const kinds = (x: Parameters<typeof effectsNow>[0], e: ReturnType<typeof at>) => Object.keys(effectsNow(x, e, 'X', 'x'))

describe('lasting effects', () => {
  it('cover as many of their turns as rounds, whether or not they have gone', () => {
    const early = addEffect(undefined, at(1), 'X', 'x', 'disoriented', 2), late = addEffect(undefined, at(1, true), 'X', 'x', 'disoriented', 2)
    expect([at(1), at(1, true), at(2), at(2, true), at(3)].map((e) => kinds(early, e).length)).toEqual([1, 1, 1, 0, 0])
    expect([at(1, true), at(2, true), at(3), at(3, true)].map((e) => kinds(late, e).length)).toEqual([1, 1, 1, 0])
    expect(turnsLeft(late.on.disoriented!, at(1, true), 'X', 'x')).toBe(2)
  })
  it('add up when repeated, and end with the fight', () => {
    const one = addEffect(undefined, at(1), 'X', 'x', 'staggered', 1), two = addEffect(one, at(1), 'X', 'x', 'staggered', 2)
    expect(two.on.staggered).toEqual({ last: 3 })
    expect(effectsNow(two, { ...at(1), id: 'g' }, 'X', 'x')).toEqual({})
  })
  it('keep the worse fire, and stay prone until cleared', () => {
    const hot = addEffect(addEffect(undefined, at(1), 'X', 'x', 'burning', 1, { damage: 8, pierce: 0 }), at(1), 'X', 'x', 'burning', 1, { damage: 5, pierce: 2 })
    expect(hot.on.burning).toEqual({ damage: 8, pierce: 0, last: 2 })
    const down = addEffect(hot, at(1), 'X', 'x', 'prone', 1)
    expect(kinds(down, at(9))).toEqual(['prone'])
    expect(setEffect(down, 'prone', null).on).toEqual(hot.on)
    expect(setEffect(down, 'burning', { last: 1 }).on.burning).toEqual({ last: 1 })
  })
  it('count the turns of a lent group by who took them, not by name', () => {
    const x = addEffect(undefined, at(1), 'X', 'x', 'disoriented', 1), took = (key: string) => ({ ...at(1), turns: { a: { who: 'X', done: true, key } } })
    expect([kinds(x, took('npc:y')), kinds(x, took('npc:x'))]).toEqual([['disoriented'], []])
  })
  it('change the dice', () => {
    expect([hinder({ disoriented: {}, prone: {} }), hinder({ disoriented: {}, prone: {} }, true), hinder({ staggered: {} }, true)]).toEqual([['s'], ['s', 's'], []])
    const t = { melee: 0, ranged: 0, adversary: 0, prone: true }
    expect([against({ skill: 'MELEE', qualities: '' }, 'Engaged', t), against({ skill: 'RANGLT', qualities: '' }, 'Short', t)].map((d) => d.join(''))).toEqual(['ppb', 'ps'])
  })
  it('show on an enemy still standing', () => {
    const n = { ...newNpc(), effects: { fight: 'f', on: { prone: {}, staggered: { last: 1 } } } }
    expect(foeFrom(n, undefined, at(1), 'x')).toMatchObject({ state: 'unhurt, prone, staggered', prone: true })
    expect(foeFrom({ ...n, taken: 99 }, undefined, at(1), 'x')).toMatchObject({ state: 'down', down: true })
  })
})
describe('triggered qualities', () => {
  it('are read from the weapon, and tell the kinds of stun apart', () => {
    const list = (q: string) => triggers(q).map((t) => `${t.label}/${t.n}/${t.cost}`)
    expect(list('Burn 3, Concussive 1, Disorient 2, Ensnare, Knockdown, Sunder')).toEqual(['Burn 3/3/2', 'Concussive 1/1/2', 'Disorient 2/2/2', 'Ensnare 1/1/2', 'Knockdown/1/2', 'Sunder/1/1'])
    expect([list('Stun setting'), list('Stun Damage, Pierce 2'), list('Stun 4, Stun Setting')]).toEqual([[], [], ['Stun 4/4/2']])
  })
})
