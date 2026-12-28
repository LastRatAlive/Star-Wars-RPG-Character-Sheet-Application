import { describe, expect, it } from 'vitest'
import { derive, type Sheet } from './character'
import { closest, destinyShift, settle, sideAt, summary, thresholds, unsettle } from './morality'

const at = (value: number, more = {}) => ({ morality: { value, log: [] }, conflict: 0, ...more })

describe('Morality', () => {
  it('moves by the difference between a d10 and Conflict', () => {
    expect(settle(at(50, { conflict: 3 }), 1, false, 1).fields).toMatchObject({ morality: { value: 48 }, conflict: 0, darkSide: false })
    expect(settle(at(50, { conflict: 3 }), 6, false, 1).fields.morality.value).toBe(53)
    expect(settle(at(50, { conflict: 4 }), 4, false, 1).fields.morality.value).toBe(50)
    expect(settle(at(98), 10, false, 1).fields.morality.value).toBe(100)
    expect(settle(at(5, { conflict: 20, darkSide: true }), 1, false, 1).fields.morality.value).toBe(1)
    expect(() => settle({ conflict: 3 }, 1, false, 1)).toThrow()
  })
  it('doubles only a triggered Morality that was engaged', () => {
    const hit = { morality: { value: 50, triggered: true, log: [] }, conflict: 2 }
    expect(settle(hit, 8, true, 1).fields.morality).toMatchObject({ value: 62, triggered: false })
    expect(settle(hit, 8, false, 1).fields.morality.value).toBe(56)
    expect(settle(at(50, { conflict: 2 }), 8, true, 1).fields.morality.value).toBe(56)
  })
  it('falls below 30 and returns only above 70', () => {
    expect([sideAt(30, false), sideAt(29, false), sideAt(30, true), sideAt(70, true), sideAt(71, true)]).toEqual([false, true, true, true, false])
    const fell = settle(at(31, { conflict: 9 }), 1, false, 1)
    expect(fell.fields.darkSide).toBe(true)
    expect(summary(fell.change)).toBe('9 Conflict, rolled 1: 31 to 23. Fell to the dark side')
    expect(summary(settle(at(68, { darkSide: true }), 5, false, 1).change)).toMatch(/68 to 73\. Returned to the light/)
  })
  it('undoes the last session and keeps newer Conflict', () => {
    const after = settle({ morality: { value: 31, triggered: true, log: [] }, conflict: 9 }, 1, true, 1).fields
    expect(unsettle({ ...after, conflict: 2 })).toEqual({ morality: { value: 31, triggered: true, log: [] }, conflict: 11, darkSide: false })
    expect(() => unsettle(at(50))).toThrow('nothing to undo')
  })
  it('shifts thresholds at the far ends', () => {
    const t = (v: number, darkSide = false) => { const x = thresholds({ morality: { value: v, log: [] }, darkSide }); return [x.wounds, x.strain] }
    expect([t(80), t(81), t(91), t(20, true), t(19, true), t(9, true), t(95, true)]).toEqual([[0, 0], [0, 1], [0, 2], [0, 0], [1, -1], [2, -2], [0, 0]])
    expect(thresholds({ darkSide: true })).toEqual({ wounds: 0, strain: 0 })
    const sheet = { chars: { BR: 2, AG: 2, INT: 2, CUN: 2, WIL: 2, PR: 2 }, species: { wounds: 10, strain: 10 }, startBrawn: 2, startWillpower: 2, forceRating: 1, specs: [], crits: [], weapons: [], gear: [], adjustments: [], ...at(9, { darkSide: true }) } as unknown as Sheet
    const d = derive(sheet, {})
    expect([d.wounds.value, d.strain.value]).toEqual([14, 10])
  })
  it('works out the destiny pool and whose Morality triggers', () => {
    expect(destinyShift([at(71), at(70), at(90, { darkSide: true }), at(10, { darkSide: true }), { darkSide: true }])).toEqual({ light: 1, dark: 2 })
    expect(closest([['a', at(50)], ['b', at(75)], ['c', {}]], 73)).toEqual(['b'])
    expect(closest([['a', at(50)], ['b', at(60)]], 55)).toEqual(['a', 'b'])
    expect(closest([['c', {}]], 55)).toEqual([])
  })
})
