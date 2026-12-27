import { describe, expect, it } from 'vitest'
import { commandDice } from './dice'

// Pools from the FINAL ROLL column of the players' sheets.
describe('officers commanding teams', () => {
  it('upgrades the team with the officer\'s skill', () => {
    expect(commandDice(2, 3, 0).join('')).toBe('yyg')
    expect(commandDice(1, 3, 0).join('')).toBe('ygg')
    expect(commandDice(2, 0, 0).join('')).toBe('gg')
  })
  it('adds crew losses and rapport', () => {
    expect(commandDice(3, 3, 1).join('')).toBe('yyys')
    expect(commandDice(2, 0, 0, { boost: 1, setback: 0 }).join('')).toBe('ggb')
    expect(commandDice(2, 1, 1, { boost: 0, setback: 1 }).join('')).toBe('ygss')
  })
})
