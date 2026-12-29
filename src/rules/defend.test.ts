import { describe, expect, it } from 'vitest'
import { skilledIn, stopHit, upgradesFrom, wardsNow } from './defend'
import { against, foeFrom, spareStrain } from './encounter'
import { facing } from './forceFight'
import { newNpc } from './npc'

const named = (...names: string[]) => skilledIn(names.map((name) => ({ name })))
const fight = (round = 1, done: string[] = []) => ({ id: 'f', round, turns: {}, foeTurns: Object.fromEntries(done.map((d) => [d, true])), init: {}, foes: {} })
const hit = (damage: number, close?: boolean, pierce = 0) => ({ damage, pierce, ...(close !== undefined && { close }) })

describe('reading defensive talents', () => {
  it('reads statblock names', () => {
    expect(named('Dodge 2', 'Side Step 1', 'Parry (Improved) 5', 'Improved Reflect 3')).toMatchObject({ dodge: 2, side: 1, stand: 0, parry: 5, reflect: 3, hitsBack: ['parry', 'reflect'] })
    expect(named('<LINK>Parry<LINK> 1', 'Adversary 2', 'Unarmed Parry')).toMatchObject({ parry: 1, parryCosts: [3, 2], hitsBack: [] })
    expect(named('Dodge')).toMatchObject({ dodge: 1 })
  })
  it('reads a character sheet, where improvements are separate talents', () => {
    expect(skilledIn([{ name: 'Parry', ranks: 3 }, { name: 'Parry (Improved)', ranks: 1 }, { name: 'Parry (Supreme)', ranks: 1 }, { name: 'Defensive Stance', ranks: 2 }])).toMatchObject({ parry: 3, stand: 2, parryCosts: [3, 1], hitsBack: ['parry'] })
  })
})

describe('making attacks harder', () => {
  it('dodges only while there is strain for it', () => {
    const s = { fight: 'f', dodge: 2 }
    expect([wardsNow(s, fight(), 2, 'Ada'), wardsNow(s, fight(), 1, 'Ada'), wardsNow({ ...s, fight: 'old' }, fight(), 9, 'Ada'), wardsNow(s, null, 9, 'Ada')]).toEqual([{ dodge: 2 }, {}, {}, {}])
  })
  it('keeps Side Step until their next turn is over', () => {
    const s = { fight: 'f', side: { n: 2, round: 1 } }
    expect([fight(1), fight(1, ['x']), fight(2), fight(2, ['x']), fight(3)].map((e) => wardsNow(s, e, 0, 'Guard', 'x').side)).toEqual([2, 2, 2, undefined, undefined])
  })
  it('counts each against the right attacks', () => {
    const w = { dodge: 1, side: 2, stand: 1 }
    expect([upgradesFrom(w, true), upgradesFrom(w, false)]).toEqual([2, 3])
    const to = { melee: 0, ranged: 0, adversary: 1, side: 1 }, gun = { skill: 'RANGLT', qualities: '' }
    expect([against(gun, 'Medium', to).join(''), against({ skill: 'MELEE', qualities: '' }, 'Engaged', to).join('')]).toEqual(['rr', 'pr'])
    expect(facing('unleash', { targets: 1, band: 'Short', boosts: 0, size: 0, extras: 0 }, [to]).join('')).toBe('rr')
  })
  it('shows on what everyone sees of an enemy, until they are down', () => {
    const n = { ...newNpc(), name: 'Vader', kind: 'nemesis' as const, wounds: 10, strain: 10, stance: { fight: 'f', dodge: 2 } }
    expect([foeFrom(n, undefined, fight(), 'x').dodge, foeFrom({ ...n, strainTaken: 9 }, undefined, fight(), 'x').dodge, foeFrom({ ...n, taken: 11 }, undefined, fight(), 'x').dodge]).toEqual([2, undefined, undefined])
    expect([spareStrain(n), spareStrain({ ...n, kind: 'rival', taken: 4 })]).toEqual([10, 6])
  })
})

describe('parrying and reflecting', () => {
  const k = named('Parry 3', 'Reflect (Improved) 2'), on = { fight: 'f', parry: 3, reflect: 3 }
  it('takes 2 plus their ranks off the right kind of hit', () => {
    expect(stopHit(hit(12, true), 4, k, on, 'f', 9, false)).toEqual({ way: 'parry', cost: 3, saved: 5, damage: 7, hitsBack: false })
    expect(stopHit(hit(12, false), 4, k, on, 'f', 9, false)).toMatchObject({ way: 'reflect', saved: 4, damage: 8, hitsBack: true })
    expect(stopHit(hit(6, true, 2), 4, k, on, 'f', 9, false)).toMatchObject({ saved: 4 })
  })
  it('is saved for hits it can help with', () => {
    expect(stopHit(hit(12), 4, k, on, 'f', 9, false)).toBeNull() // fire, blasts and Force powers
    expect(stopHit(hit(4, true), 4, k, on, 'f', 9, false)).toBeNull()
    expect(stopHit(hit(12, true), 4, k, on, 'f', 2, false)).toBeNull()
    expect(stopHit(hit(12, true), 4, k, on, 'next', 9, false)).toBeNull()
    expect(stopHit(hit(12, true), 4, k, { fight: 'f', reflect: 3 }, 'f', 9, false)).toBeNull()
    expect(stopHit(hit(12, true), 4, named('Dodge 1'), on, 'f', 9, false)).toBeNull()
  })
  it('never costs a rival more wounds than it saves', () => {
    expect([5, 7, 8].map((d) => !!stopHit(hit(d, true), 4, k, on, 'f', 9, true))).toEqual([false, false, true])
  })
})
