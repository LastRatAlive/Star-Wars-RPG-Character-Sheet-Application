import { expect, it } from 'vitest'
import type { Bio } from '../model'
import type { Sheet } from './character'
import { archived, restored } from './party'

const bio = { name: 'Test Pilot', order: 2 } as Bio
const sheet = { owner: 'a@example.com', wounds: 3, xpAvailable: 15, obligationNow: { strain: 2, mine: true, name: 'Debt' }, toxins: [{ id: 't', name: '', dice: '' }] } as unknown as Sheet
const secret = (id: string, character: string) => ({ id, character, name: 'Debt', value: 10, note: '' })

it('takes a character out with their own secret obligations and nobody else\'s', () => {
  const out = archived('pilot', bio, sheet, [secret('1', 'pilot'), secret('2', 'other')], 5)
  expect(out.secret.map((o) => o.id)).toEqual(['2'])
  expect(out.record).toMatchObject({ id: 'pilot', at: 5, bio, sheet })
  expect(out.record.secrets.map((o) => o.id)).toEqual(['1'])
})

it('brings them back as they were, without effects from the session they left', () => {
  const back = restored(archived('pilot', bio, sheet, [secret('1', 'pilot')], 5).record, 'pilot-2')
  expect(back.bio).toEqual(bio)
  expect(back.sheet).toMatchObject({ owner: 'a@example.com', wounds: 3, xpAvailable: 15, obligationNow: null, toxins: [] })
  expect(back.secrets[0].character).toBe('pilot-2')
})
