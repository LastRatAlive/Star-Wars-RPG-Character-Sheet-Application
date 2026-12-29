import { describe, expect, it } from 'vitest'
import { adjust, isScore, scoreText, summary, tally } from './roller'

describe('changing a pool by hand', () => {
  it('adds and takes out dice, and leaves talent marks alone', () => {
    expect(adjust(['y', 'g', 'g', 'x', 's'], { p: 2, g: -1, s: -3 })).toEqual(['y', 'g', 'x', 'p', 'p'])
    expect(adjust(['g'], {})).toEqual(['g'])
  })
})

describe('initiative', () => {
  it('is a score, never a failure', () => {
    const none = tally([{ die: 'g', face: 'AA' }])
    expect(summary(none, null, 'Initiative (Cool)')).toBe('0 successes, 2 advantage')
    expect(summary(none, null, 'Cool')).toContain('Failure')
    expect(scoreText(tally([{ die: 'g', face: 'S' }]))).toBe('1 success, 0 advantage')
    expect(isScore('Initiative (Cool) (destiny)')).toBe(true)
    expect(isScore('commands Initiative team')).toBe(false)
  })
})
