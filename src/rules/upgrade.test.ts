import { expect, it } from 'vitest'
import { upgrade } from './roller'

it('upgrades one ability die, or adds one when all are proficiency', () => {
  expect(upgrade(['y', 'g', 'g', 'p']).join('')).toBe('yygp')
  expect(upgrade(['y', 'y', 'p']).join('')).toBe('yypg')
})
