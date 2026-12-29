import { describe, expect, it } from 'vitest'
import { roll, settle } from './roller'
import { extraRest, fightSituations, optionsFor, purposeDice, rerolls, skillNotes, talentDamage, talentDice, tickedDice, says } from './talentDice'

const has = (key: string, ranks = 1) => ({ cell: { key, name: key, text: '' }, ranks })

describe('talents that change dice', () => {
  it('adds or clears dice for each rank, only on their skills', () => {
    const mine = [has('COM', 2), has('RESEARCH'), has('GRIT', 3)]
    expect(talentDice(mine, 'LEAD').join('')).toBe('bb')
    expect(talentDice(mine, 'WARF').join('')).toBe('x')
    expect(talentDice(mine, 'COOL')).toEqual([])
    expect(says(talentDice(mine, 'LEAD'))).toBe('+2 boost')
  })
  it('makes a check easier once, however many ranks', () => {
    expect(talentDice([has('SECRETLORE', 3)], 'LORE').join('')).toBe('xxxe')
    expect(optionsFor([has('COD', 2)], 'COMP')[0].dice.join('')).toBe('xxe')
  })
  it('offers talents that fit the skill, with only the certain ones already on', () => {
    const mine = [has('GEARHD', 2), has('BYP'), has('CONF', 2)]
    expect(optionsFor(mine, 'MECH').map((o) => [o.key, o.on])).toEqual([['GEARHD', true], ['BYP', false]])
    expect(optionsFor(mine, 'COOL')).toEqual([])
    const list = optionsFor(mine, 'MECH')
    expect(tickedDice(list, []).join('')).toBe('')
    expect(tickedDice(list, ['GEARHD', 'BYP']).join('')).toBe('xxx')
    expect(fightSituations([has('MULTOPP'), has('QUICKST', 2)], 'RANGLT').map((s) => s.key)).toEqual(['QUICKST'])
  })
  it('reminds players of rerolls without asking about them', () => {
    expect(rerolls([has('NATPRO')], 'COMP')).toEqual(['NATPRO: 1 reroll per session'])
    expect(rerolls([has('NATPRO')], 'COMP', ['NATPRO'])).toEqual(['NATPRO: reroll used this session'])
    expect(rerolls([has('NATPRO')], 'MECH')).toEqual([])
    expect(optionsFor([has('NATPRO')], 'COMP')).toEqual([])
    expect(skillNotes([has('NATPRO'), has('COD'), has('BYP')], 'COMP')).toEqual(['COD, BYP', 'NATPRO: 1 reroll per session'])
  })
  it('knows initiative and poison', () => {
    expect(purposeDice([has('READANY', 2), has('BLO')], 'initiative').join('')).toBe('xx')
    expect(purposeDice([has('READANY', 2), has('BLO')], 'poison').join('')).toBe('b')
  })
  it('adds damage at the right range', () => {
    const mine = [has('POINTBL', 2), has('FERSTR')]
    expect(talentDamage(mine, 'RANGLT', 'Short').amount).toBe(2)
    expect(talentDamage(mine, 'RANGLT', 'Medium').amount).toBe(0)
    expect(talentDamage(mine, 'RANGLT').amount).toBe(0)
    expect(talentDamage(mine, 'BRAWL').amount).toBe(1)
    expect(extraRest([has('RAPREC', 2)])).toBe(2)
  })
})

describe('settling a pool', () => {
  it('takes away setback from anywhere in the pool, never below none', () => {
    expect(settle(['y', 'x', 's', 's', 'p'])).toEqual({ dice: ['y', 's', 'p'], cleared: 1, eased: 0 })
    expect(settle(['g', 'x', 'x', 's'])).toEqual({ dice: ['g'], cleared: 1, eased: 0 })
  })
  it('makes a check easier, taking a purple die before a red one', () => {
    expect(settle(['g', 'e', 'r', 'p'])).toEqual({ dice: ['g', 'r'], cleared: 0, eased: 1 })
    expect(settle(['g', 'e'])).toEqual({ dice: ['g'], cleared: 0, eased: 0 })
  })
  it('rolls only real dice', () => { expect(roll(['g', 'x', 'e', 's', 'p'], () => 0).faces.map((f) => f.die)).toEqual(['g']) })
})
