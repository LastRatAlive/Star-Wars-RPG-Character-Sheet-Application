import { expect, it } from 'vitest'
import { casualtyNews } from './casualties'

it('has news only of the wounded and the dead', () => {
  const c = { role: 'Turret Gunner' }
  expect(['WOUNDED', 'KIA', 'ACTIVE / ON DUTY', 'SWAPPED'].map((s) => casualtyNews(c, s))).toEqual(['wounded · Turret Gunner', 'killed in action · Turret Gunner', '', ''])
  expect(casualtyNews({ role: '' }, 'KIA')).toBe('killed in action')
})
