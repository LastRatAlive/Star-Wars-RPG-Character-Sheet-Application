import { describe, expect, it } from 'vitest'
import { newNpc } from './npc'
import { against, type Poison, poisonNpc, poisonPc, suffer } from './poison'

const roll = (success: number, advantage = 0, despair = 0) => ({ success, advantage, triumph: 0, despair })
const P = (over: Partial<Poison>): Poison => ({ name: 'Test', items: ['Vial'], text: '', link: '', dice: 'pp', ...over })
const body = { wounds: 2, strain: 1, crits: [] }
const rows = [{ from: 1, to: 60, name: 'Mild', text: '', severity: 1 }, { from: 61, to: 999, name: 'Awful', text: '', severity: 4 }]

describe('poison', () => {
  it('is harder to resist in larger doses, where the poison says so', () => {
    expect(against(P({ more: 'ppp' }), 1)).toBe('pp')
    expect(against(P({ more: 'ppp' }), 2, 1, 2)).toBe('pppbss')
    expect(against(P({}), 5)).toBe('pp')
  })
  it('hurts on a failure, and threat costs strain even on a success', () => {
    const p = P({ wounds: 5, threat: 2 })
    expect(suffer(p, roll(0, -2))).toMatchObject({ failed: true, wounds: 5, strain: 4 })
    expect(suffer(p, roll(1, -2))).toMatchObject({ failed: false, wounds: 0, strain: 4 })
    expect(suffer({ ...p, threatOnFail: true }, roll(1, -2)).strain).toBe(0)
    expect(suffer(p, null).failed).toBe(true)
  })
  it('brings on conditions and notes only when they apply', () => {
    const p = P({ effects: [{ if: 'threat3', kind: 'staggered', n: 1 }], notes: [{ if: 'threat', text: 'some' }, { if: 'despair', text: 'again' }] })
    expect(suffer(p, roll(0, -2))).toMatchObject({ effects: [], notes: ['some'] })
    expect(suffer(p, roll(0, -3, 1))).toMatchObject({ effects: [{ kind: 'staggered', n: 1 }], notes: ['again'] })
  })
  it('goes past soak, with threat adding to the critical', () => {
    const o = poisonPc(body, suffer(P({ wounds: 10, crit: 40 }), roll(0, -1)), 0, rows, 30)
    expect(o.body).toMatchObject({ wounds: 12, strain: 1 })
    expect(o.change.injury?.name).toBe('Awful')
    expect(poisonNpc(newNpc(undefined, { soak: 9 }), suffer(P({ wounds: 5 }), roll(0)), rows).npc.taken).toBe(5)
  })
  it('can leave a set injury, or kill a minion', () => {
    const s = suffer(P({ injury: { name: 'Racked', effect: '', severity: 3 } }), roll(-1))
    expect(poisonPc(body, s, 0, rows).body.crits.map((c) => c.name)).toEqual(['Racked'])
    const squad = { ...newNpc(undefined, { kind: 'minion', wounds: 5 }), count: 3 }
    expect(poisonNpc(squad, s, rows)).toMatchObject({ npc: { taken: 6 }, change: { injury: null } })
  })
  it("counts strain as wounds for anyone but a nemesis", () => {
    const s = suffer(P({ strain: 5 }), roll(0))
    expect(poisonNpc(newNpc(), s, rows).change).toMatchObject({ wounds: 5, strain: 0 })
    expect(poisonNpc(newNpc(undefined, { kind: 'nemesis' }), s, rows).change).toMatchObject({ wounds: 0, strain: 5 })
  })
})
