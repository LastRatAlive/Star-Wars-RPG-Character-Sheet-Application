import { describe, expect, it } from 'vitest'
import { afterFree, canFree, afterMove, angle, angledBy, canMove, courses, flying, flyTo, gainDifficulty, gained, gapTo, handlingDice, hasEdge, hazardDice, movesLeft, reaches, shotChanges, speedIn, strongest, US, withGap } from './flight'

const to = (speed: number, from: Parameters<typeof courses>[1]) => courses(speed, from).map((c) => c.to + (c.whole ? '' : '/2')).join(' ')
describe('distance', () => {
  it('depends on speed', () => {
    expect([to(0, 'close'), to(1, 'close'), to(3, 'close'), to(5, 'close')]).toEqual(['', 'short/2', 'short', 'short medium'])
    expect([to(3, 'short'), to(3, 'medium'), to(5, 'medium'), to(5, 'long')]).toEqual(['close medium', 'short long/2', 'close short long', 'medium extreme/2'])
  })
  it('takes two maneuvers for a slow move, and starts again if the ship turns round', () => {
    const [back, out] = [{ to: 'short', whole: false }, { to: 'long', whole: false }] as const
    const half = flyTo({ band: 'medium' }, out)
    expect(half).toEqual({ band: 'medium', half: 'long' })
    expect([flyTo(half, out), flyTo(half, back)]).toEqual([{ band: 'long' }, { band: 'medium', half: 'short' }])
  })
  it('puts a ship with no distance of its own beside our main one', () => {
    const gaps = withGap({}, US, 'raider', { band: 'long' })
    expect([gapTo({}, US, 'raider').band, gapTo({ gaps }, 'wing:a', 'raider').band, gapTo({ gaps }, US, 'other').band]).toEqual(['medium', 'long', 'medium'])
    expect(gapTo({ gaps: withGap({ gaps }, 'wing:a', 'raider', { band: 'close' }) }, US, 'raider').band).toBe('long')
  })
  it('limits weapons to their range', () => {
    expect([reaches('Close', 'short'), reaches('Medium', 'short'), reaches(' long ', 'long'), reaches('see notes', 'extreme')]).toEqual([false, true, true, true])
  })
})

describe('maneuvers', () => {
  it('keeps the wild ones to small, quick ships', () => {
    expect([canMove('evasive', 3, 3, 5), canMove('evasive', 3, 2, 5), canMove('evasive', 5, 3, 3), canMove('punch', 4, 1, 3), canMove('punch', 5, 1, 3)]).toEqual([true, false, false, true, false])
    expect([canMove('faster', 5, 3, 3), canMove('slower', 5, 0, 3), canMove('fly', 5, 0, 3)]).toEqual([false, false, false])
  })
  it('allows one a round, and small ships a second for strain', () => {
    const one = afterMove(undefined, 'slower', 1, 5)
    expect(one).toMatchObject({ strain: 0, flight: { speed: 4 } })
    expect([movesLeft(one.flight, 1, 5), movesLeft(one.flight, 1, 4), movesLeft(one.flight, 2, 5)]).toEqual([0, 1, 1])
    expect(afterMove(one.flight, 'evasive', 1, 5)).toMatchObject({ strain: 2, flight: { speed: 4, evasive: 1, moved: { round: 1, n: 2 } } })
    expect(afterMove({ speed: 1 }, 'punch', 1, 4)).toMatchObject({ strain: 3, flight: { speed: 4 } })
  })
  it('slows a ship whose top speed drops', () => expect([speedIn({ speed: 3 }, 1), speedIn(undefined, 3), speedIn({ speed: 0 }, 3)]).toEqual([1, 3, 0]))
  it('lasts until the end of the next turn', () => {
    const f = { evasive: 2 }
    expect([flying(f, 2, true), flying(f, 3, false), flying(f, 3, true), flying(f, 4, false)].map((x) => x.evasive)).toEqual([true, true, false, false])
  })
  it('cuts both ways, until someone has the advantage', () => {
    const dodge = { evasive: true, onTarget: false }, aim = { evasive: false, onTarget: true }
    expect([shotChanges(dodge, dodge, false), shotChanges(dodge, dodge, true), shotChanges(aim, dodge, false)]).toEqual([{ harder: 2, better: 0 }, { harder: 0, better: 0 }, { harder: 1, better: 1 }])
  })
})

describe('gaining the advantage', () => {
  it('goes by speed, and gets harder each time it changes hands', () => {
    expect([[5, 3], [4, 4], [3, 4], [1, 4]].map(([a, b]) => gainDifficulty({}, 'x', 'y', a, b))).toEqual([1, 2, 3, 4])
    const s = gained({}, 'x', 'y', 2)
    expect([hasEdge(s, 'x', 'y', 2), hasEdge(s, 'x', 'y', 3), hasEdge(s, 'x', 'y', 4), hasEdge(s, 'y', 'x', 2)]).toEqual([true, true, false, false])
    expect(gainDifficulty(s, 'y', 'x', 4, 4)).toBe(3)
    const back = { ...s, ...gained(s, 'y', 'x', 3) }
    expect([hasEdge(back, 'x', 'y', 3), hasEdge(back, 'y', 'x', 3)]).toEqual([false, true])
  })
})

it('adds handling and hazards to piloting', () => {
  expect([handlingDice(2).join(''), handlingDice(-1).join(''), handlingDice(0).join('')]).toEqual(['bb', 's', ''])
  expect([hazardDice(5, 3, 0).join(''), hazardDice(1, 4, 1).join(''), hazardDice(3, 5, 2).join('')]).toEqual(['ppprr', 'prs', 'rrrss'])
})
it('moves shields between sides', () => {
  const f = angle(angle(undefined, 'aft', 'fore'), 'port', 'fore')
  expect([angledBy(f, 'fore', 2), angledBy(f, 'aft', 1), angledBy(f, 'starboard', 2), angledBy(f, 'fore', 3)]).toEqual([4, 0, 2, 4])
  expect(strongest({ fore: 1, port: 0, starboard: 0, aft: 2 })).toBe('aft')
})
it('makes a free maneuver outside the limit', () => {
  const f = { speed: 3, moved: { round: 1, n: 1 }, free: 1 }
  expect([canFree(f, 1), canFree(f, 2)]).toEqual([true, false])
  expect(afterFree(f, 'slower', 1, 3)).toEqual({ strain: 0, flight: { speed: 2, moved: { round: 1, n: 1 } } })
})
