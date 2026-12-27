import { expect, it } from 'vitest'
import { byName } from './order'

it('gives the same order however the entries arrive', () => {
  const a = { name: 'Gravity' }, b = { name: 'Life Support' }, c = { name: 'Gravity' }
  const ids = (x: Record<string, { name: string }>) => byName(x).map(([id]) => id)
  expect(ids({ b, c, a })).toEqual(['a', 'c', 'b'])
  expect(ids({ a, b, c })).toEqual(['a', 'c', 'b'])
})
