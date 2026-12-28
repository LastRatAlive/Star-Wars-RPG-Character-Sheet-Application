import { describe, expect, it } from 'vitest'
import { hitPc } from './encounter'
import { amount, blows, cost, facing, findPower, type Gift, gift, type Plan, resistance, THROUGH, usedDark } from './forceFight'
import type { PowerInfo } from './forcePower'

const info = (...keys: string[]): PowerInfo => ({ name: 'Heal/Harm', text: '', rating: 1, books: [], cells: keys.map((key, i) => ({ key, name: key, text: '', cost: 5, row: i, col: 0, span: 1, joins: [] })) })
const g = (over: Partial<Gift> = {}): Gift => ({ modes: ['bind'], range: 0, magnitude: 0, strength: 0, has: () => false, ...over })
const plan = (over: Partial<Plan> = {}): Plan => ({ targets: 1, band: 'Engaged', boosts: 0, size: 0, extras: 0, ...over })
const me = { will: 4, intellect: 3, medicine: 2 }

describe('Force powers on a target', () => {
  it('knows what each power can do', () => {
    const heal = info('HEALHARMBASIC', 'HEALHARMRANGE', 'HEALHARMRANGE', 'HEALHARMCONTROL1')
    expect(gift('HEALHARM', heal, [0, 1, 2, 3], false)).toMatchObject({ modes: ['heal', 'harm'], range: 2, strength: 0 })
    expect(gift('HEALHARM', heal, [0], true)?.modes).toEqual(['harm'])
    expect(gift('MOVE', info('MOVEBASIC', 'MOVECONTROL1'), [0], false)).toBeNull()
    expect(gift('MOVE', info('MOVEBASIC', 'MOVECONTROL1'), [0, 1], false)?.modes).toEqual(['hurl'])
    expect(gift('SEEK', info('SEEKBASIC'), [0], false)).toBeNull()
    expect(findPower({ HEALHARM: heal }, 'Harm')).toBe('HEALHARM')
    expect(findPower({ HEALHARM: heal }, 'Sense')).toBeNull()
  })
  it('counts the points a plan takes', () => {
    expect(cost('bind', g(), plan({ band: 'Short' }))).toBe(1)
    expect(cost('bind', g(), plan({ band: 'Medium' }))).toMatch(/Range/)
    expect(cost('bind', g({ range: 1, magnitude: 2, strength: 1 }), plan({ band: 'Long', targets: 3, boosts: 2 }))).toBe(1 + 2 + 2 + 2)
    expect(cost('harm', g({ range: 2 }), plan({ band: 'Medium' }))).toBe(2)
    expect(cost('unleash', g({ range: 1 }), plan({ band: 'Medium', extras: 1 }))).toBe(5)
    expect(cost('hurl', g({ strength: 2 }), plan({ band: 'Short', size: 3 }))).toBe(3)
    expect(cost('hurl', g(), plan({ size: 1 }))).toMatch(/Strength/)
    expect(cost('hurl', g({ magnitude: 1 }), plan({ targets: 2 }))).toMatch(/Magnitude/)
  })
  it('works out the damage', () => {
    const r = { success: 2 }, medic = g({ strength: 2, has: (k) => k === 'CONTROL1' })
    expect(amount('harm', medic, me, plan({ boosts: 1 }), r, 2)).toBe(3 + 2 + 2)
    expect(amount('heal', g(), me, plan(), r, 1)).toBe(3)
    expect(amount('unleash', g({ strength: 2 }), me, plan({ boosts: 2 }), r, 4)).toBe(4 + 2 + 4)
    expect([0, 1, 2].map((size) => amount('hurl', g(), me, plan({ size }), r, 1))).toEqual([7, 12, 22])
    expect([amount('stress', g(), me, plan(), r, 1), amount('stress', g({ strength: 1 }), me, plan(), r, 1)]).toEqual([1, 2])
  })
  it('sets the dice against them', () => {
    const t = { melee: 2, ranged: 1, adversary: 1 }
    expect(resistance(3, 2)).toBe('rrp')
    expect(facing('bind', plan(), [t])).toEqual([])
    expect(facing('bind', plan(), [{ ...t, resist: 'pp' }, { ...t, resist: 'rp' }])).toEqual(['r', 'p'])
    expect(facing('unleash', plan(), [{ ...t, resist: 'rrr', prone: true }])).toEqual(['p', 'r', 's', 's'])
    expect(facing('hurl', plan({ size: 3 }), [{ ...t, adversary: 0 }])).toEqual(['p', 'p', 'p', 's'])
    expect(facing('heal', plan(), [{ ...t, resist: 'rrr' }])).toEqual([])
  })
  it('lands the right effects', () => {
    const bind = (dark: boolean, master = false, first = true) => blows('bind', g({ strength: 2 }), plan({ boosts: 1 }), 3, 3, dark, null, master, first)
    expect(bind(false).map((b) => b.effect)).toEqual([{ kind: 'immobilized', n: 1 }, { kind: 'disoriented', n: 2 }])
    expect(bind(false, true).at(-1)?.effect).toEqual({ kind: 'staggered', n: 1 })
    expect(bind(true, true).at(-1)).toEqual({ damage: 3, pierce: THROUGH, crit: 30 })
    expect(bind(true, true, false).at(-1)?.crit).toBeNull()
    expect(blows('heal', g(), plan(), 3, 1, false, null, false, true)).toEqual([])
    expect([usedDark(true, 1, 0), usedDark(true, 0, 1), usedDark(false, 2, 0), usedDark(false, 2, 1)]).toEqual([true, false, false, true])
  })
  it('goes through soak', () => {
    const h = { encounter: '', by: '', player: '', attacker: '', weapon: '', kind: 'pc' as const, target: '', damage: 4, pierce: THROUGH, stun: false, crit: null }
    const o = hitPc({ wounds: 1, strain: 0, crits: [] }, h, 9, 0, null)
    expect([o.body.wounds, o.text]).toEqual([5, ' 4 wounds, ignoring soak.'])
  })
})
