import { describe, expect, it } from 'vitest'
import { setUsed, usedNow } from './usedTalents'

describe('talents already used', () => {
  const now = { day: 1, scene: 4, over: 2, session: 1 }
  const saved = setUsed(setUsed(undefined, now, 'A', 'session', true), now, 'B', 'encounter', true)
  it('remembers both kinds, and can be unticked', () => {
    expect(usedNow(saved, now)).toEqual(['A', 'B'])
    expect(usedNow(setUsed(saved, now, 'A', 'session', false), now)).toEqual(['B'])
    expect(usedNow(undefined, now)).toEqual([])
  })
  it('gives encounter ones back when a fight starts, or a scene or fight ends', () => {
    expect(usedNow(saved, { ...now, scene: 5 })).toEqual(['A'])
    expect(usedNow(saved, { ...now, over: 3 })).toEqual(['A'])
    expect(usedNow(saved, { ...now, scene: 5, over: 3, day: 2 })).toEqual(['A'])
  })
  it('gives everything back when the session ends', () => {
    const next = { ...now, scene: 5, over: 3, session: 2 }
    expect(usedNow(saved, next)).toEqual([])
    expect(setUsed(saved, next, 'C', 'session', true)).toEqual({ C: 's2' })
  })
  it('works before the campaign has ended anything', () => {
    const start = { day: 1, scene: 0 }, first = setUsed(undefined, start, 'A', 'session', true)
    expect(usedNow(first, start)).toEqual(['A'])
    expect(usedNow(first, { ...start, session: 1 })).toEqual([])
  })
})
