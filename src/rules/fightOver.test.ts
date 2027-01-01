import { describe, expect, it } from 'vitest'
import { canRecover, CLOCK, type Clock, fightOver } from './medicine'

describe('the end of a fight', () => {
  const c: Clock = { ...CLOCK, scene: 4, over: 2 }
  it('lets everyone recover when no other fight is going on', () => {
    expect(fightOver(c, false, false)).toMatchObject({ scene: 4, rest: 4, over: 3 })
    expect(fightOver(c, false, true)).toMatchObject({ scene: 5, rest: 5, over: 3 })
  })
  it('changes nothing for those still fighting', () => {
    for (const fresh of [true, false]) {
      const held = fightOver(c, true, fresh)
      expect([held.scene, held.over, canRecover(held, undefined)]).toEqual([4, 2, false])
    }
  })
  it('gives it all back once, when the last one ends, whichever that is', () => {
    const shipFirst = fightOver(fightOver(c, true, true), false, false), groundFirst = fightOver(fightOver(c, true, false), false, true)
    for (const x of [shipFirst, groundFirst]) expect([x.scene, x.over, canRecover(x, 4), canRecover(x, 5)]).toEqual([5, 3, true, false])
    expect(fightOver(shipFirst, false, false).scene).toBe(5)
  })
})
