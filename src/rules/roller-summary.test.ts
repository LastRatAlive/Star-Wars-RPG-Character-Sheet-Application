import { describe, expect, it } from 'vitest'
import { summary, tally } from './roller'

describe('roll summary', () => {
  it('adds net successes to damage on a hit, and leaves damage off a miss', () => {
    expect(summary(tally([{ die: 'g', face: 'SS' }, { die: 'p', face: 'T' }]), 9)).toBe('Success: 2 successes, 1 threat · 11 damage')
    expect(summary(tally([{ die: 'g', face: 'A' }]), 9)).toBe('Failure: no net successes, 1 advantage')
  })
  it('gives Force dice alone no success or failure', () => {
    expect(summary(tally([{ die: 'w', face: 'LL' }]), null)).toBe('2 light, 0 dark')
  })
})
