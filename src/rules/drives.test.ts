import { describe, expect, it } from 'vitest'
import { clean, total, type Drive } from './drives'

const list: Drive[] = [
  { kind: 'obligation', name: 'Debt', value: 5, note: '' },
  { kind: 'obligation', name: 'Oath', value: 10, note: '' },
  { kind: 'duty', name: 'Support', value: 7, note: '' },
  { kind: 'motivation', name: 'Ambition: Status', value: 0, note: '' },
]

describe('obligation, duty and motivation', () => {
  it('adds up each kind on its own', () => {
    expect(total(list, 'obligation')).toBe(15)
    expect(total(list, 'duty')).toBe(7)
    expect(total(undefined, 'duty')).toBe(0)
  })
  it('tidies what was typed', () => {
    expect(clean({ kind: 'duty', name: ' Support ', value: -4, note: ' x ' })).toEqual({ kind: 'duty', name: 'Support', value: 0, note: 'x' })
    expect(clean({ kind: 'obligation', name: 'Debt', value: NaN, note: '' }).value).toBe(0)
    expect(clean({ kind: 'motivation', name: 'Belief', value: 9, note: '' }).value).toBe(0)
  })
})
