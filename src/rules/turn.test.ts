import { describe, expect, it } from 'vitest'
import { actionsUsed, afterUse, loseAim, overspent, spentNow, type Spent, useTurn } from './turn'

const e = { id: 'f', round: 2 }, fresh = spentNow(undefined, e)
describe('the action economy', () => {
  it('starts over each round and each fight', () => {
    const s: Spent = { fight: 'f', round: 2, actions: 1, moves: 1 }
    expect([spentNow(s, e), spentNow(s, { id: 'f', round: 3 }).actions, spentNow(s, { id: 'g', round: 2 }).moves]).toEqual([s, 0, 0])
  })
  it('charges strain for a second maneuver only', () => {
    const one = useTurn(fresh, { moves: 1 }, 'strain'), two = useTurn(one.spent, { moves: 1 }, 'strain')
    expect([one.strain, two.strain, two.spent.cost]).toEqual([0, 2, 'strain'])
    expect(useTurn(fresh, { moves: 2 }, 'strain').strain).toBe(2)
    expect(useTurn(two.spent, { moves: -1 }, 'strain')).toEqual({ spent: one.spent, strain: -2 })
    expect(useTurn(two.spent, { moves: 1 }, 'strain').strain).toBe(0)
  })
  it('can be paid with the action instead, or be free', () => {
    const two = useTurn(fresh, { moves: 2 }, 'strain').spent, traded = useTurn(two, { cost: 'action' }, 'strain')
    expect([traded.strain, actionsUsed(traded.spent), overspent(traded.spent)]).toEqual([-2, 1, false])
    expect(overspent(useTurn(traded.spent, { actions: 1 }, 'strain').spent)).toBe(true)
    expect(useTurn(two, { cost: 'free' }, 'strain').strain).toBe(-2)
    expect(useTurn(fresh, { moves: 2 }, 'action')).toMatchObject({ strain: 0, spent: { cost: 'action' } })
  })
  it('builds up an aim, and loses it to anything else', () => {
    const s = { fight: 'f', cover: 1 }, once = afterUse(s, { moves: 1 }, 1)
    expect([once, afterUse(once, { moves: 1 }, 1).aim, afterUse({ ...once, aim: 2 }, { moves: 1 }, 1).aim]).toEqual([{ ...s, aim: 1 }, 2, 2])
    expect([afterUse(once, { moves: 1 }), afterUse(once, { actions: 1 }), loseAim(once)]).toEqual([s, s, s])
    expect([afterUse(once, { moves: -1 }), afterUse(once, { cost: 'free' })]).toEqual([once, once])
  })
})
