import { describe, expect, it } from 'vitest'
import { derive, type Sheet } from './character'
import { type ObligationChange, requested, effect, isD100, isDouble, isLocked, partyTotal, resolve, setValue, table, type SecretObligation } from './obligation'

const party = {
  ann: { obligations: [{ id: '1', name: 'Debt', value: 10 }] },
  bo: { obligations: [{ id: '2', name: 'Family', value: 10 }, { id: '3', name: 'Oath', value: 5 }] },
  cy: {},
}
const secret: SecretObligation[] = [{ id: '9', name: 'Watched', value: 15, character: 'cy', note: 'hush' }]

describe('the table', () => {
  it('gives each obligation its own range, biggest first', () => {
    expect(table(party, []).map((r) => [r.character, r.name, r.from, r.to])).toEqual([['ann', 'Debt', 1, 10], ['bo', 'Family', 11, 20], ['bo', 'Oath', 21, 25]])
  })
  it('counts secret ones, but not for someone no longer in the party', () => {
    const rows = table(party, [...secret, { ...secret[0], character: 'gone' }])
    expect(rows[0]).toMatchObject({ character: 'cy', secret: true, from: 1, to: 15 })
    expect(partyTotal(rows)).toBe(40)
  })
  it('locks XP only above 100', () => expect([isLocked(100), isLocked(101)]).toEqual([false, true]))
})

describe('the roll', () => {
  const rows = table(party, secret)
  it('triggers inside a range and not past the total', () => {
    expect(resolve(15, rows).hit).toEqual({ character: 'cy', name: 'Watched', secret: true })
    expect(resolve(16, rows).hit?.character).toBe('ann')
    expect(resolve(40, rows).hit?.name).toBe('Oath')
    expect(resolve(41, rows).hit).toBeNull()
  })
  it('knows doubles, with 100 read as 00', () => {
    expect([11, 99, 100, 10, 12].map(isDouble)).toEqual([true, true, true, false, false])
    expect([0, 1, 100, 101, 1.5].map(isD100)).toEqual([false, true, true, false, false])
  })
  it('takes 2 from the one it hits and 1 from the rest, doubled on doubles', () => {
    expect(effect(resolve(17, rows), 'ann')).toEqual({ strain: 2, mine: true, name: 'Debt' })
    expect(effect(resolve(17, rows), 'bo')).toEqual({ strain: 1, mine: false, name: '' })
    expect(effect(resolve(22, rows), 'ann')!.strain).toBe(4)
    expect(effect(resolve(22, rows), 'bo')!.strain).toBe(2)
    expect(effect(resolve(90, rows), 'bo')).toBeNull()
  })
  it('never puts the name of a secret one on the sheet', () => expect(effect(resolve(3, rows), 'cy')).toEqual({ strain: 2, mine: true, name: '' }))
  it('lowers the strain threshold on the sheet', () => {
    const sheet = { species: { wounds: 10, strain: 10 }, startBrawn: 2, startWillpower: 2, chars: { BR: 2 }, forceRating: 0, gear: [], specs: [], adjustments: [], obligationNow: { strain: 2, mine: true, name: 'Debt' } } as unknown as Sheet
    expect(derive(sheet, {}).strain).toMatchObject({ value: 10, parts: [{}, {}, { label: 'Obligation this session', amount: -2 }] })
    expect(derive({ ...sheet, obligationNow: null }, {}).strain.value).toBe(12)
  })
})

describe('requests', () => {
  const list = party.bo.obligations, ask = { id: 'r', item: '2', name: 'Family', value: 5, why: 'Paid' }
  it('finds the obligation, or starts a new one from 0', () => {
    expect(requested(list, ask)).toEqual({ item: list[0], problem: '' })
    expect(requested(list, { ...ask, item: '', name: 'Bounty' })).toEqual({ item: { id: 'r', name: 'Bounty', value: 0 }, problem: '' })
  })
  it('allows a new name at the same value', () => {
    expect(requested(list, { ...ask, name: 'Betrayal', value: 10 }).problem).toBe('')
    expect(requested(list, { ...ask, name: ' ' }).problem).toMatch(/name/)
  })
  it('explains one that no longer fits', () => {
    expect(requested(list, { ...ask, item: 'x' }).problem).toMatch(/gone/)
    expect(requested(list, { ...ask, item: '', id: '2' }).problem).toMatch(/already on the sheet/)
    expect(requested(list, { ...ask, value: 10 }).problem).toMatch(/already 10/)
    expect(requested(list, { ...ask, value: -5 }).problem).toMatch(/usable/)
    expect(requested(list, { ...ask, item: '', value: 0 }).problem).toMatch(/already 0/)
  })
})

it('keeps the old name in the history of a rename', () => {
  const item = party.bo.obligations[0]
  const log: ObligationChange[] = []
  expect(setValue([item], log, { ...item, name: 'Betrayal' }, 10, '', 1, {}).log[0].name).toBe('Family → Betrayal')
})

describe('changing a value', () => {
  const list = party.bo.obligations
  it('records what changed and why, newest first', () => {
    const a = setValue(list, [], list[0], 15, ' Took a loan ', 5, {})
    expect(a.list[0].value).toBe(15)
    const b = setValue(a.list, a.log, a.list[0], 10, 'Paid some', 6, {})
    expect(b.log).toEqual([{ at: 6, name: 'Family', from: 15, to: 10, why: 'Paid some' }, { at: 5, name: 'Family', from: 10, to: 15, why: 'Took a loan' }])
  })
  it('adds a new one from 0, and drops one at 0', () => {
    expect(setValue(list, [], { id: 'n', name: 'Bounty', value: 0 }, 5, '', 1, {}).log[0]).toMatchObject({ from: 0, to: 5 })
    expect(setValue(list, [], list[1], -3, 'Done', 1, {}).list.map((o) => o.name)).toEqual(['Family'])
  })
})
