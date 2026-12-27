import { expect, it } from 'vitest'
import type { Bio } from '../model'
import { characterOf } from './people'

const bio = (name: string) => ({ name }) as Bio
const bios = { ada: bio('Ada Flint'), bo: bio('B0-X') }

it('finds a character behind a rank', () => {
  expect(characterOf({ name: 'Captain Ada Flint' }, bios)).toBe('ada')
  expect(characterOf({ name: 'Ada Flint' }, bios)).toBe('ada')
  expect(characterOf({ name: 'Chief Warrant Officer B0-X' }, bios)).toBe('bo')
})
it('does not match someone with a similar name', () => {
  expect(characterOf({ name: 'Ensign Ada Flintlock' }, bios)).toBeNull()
  expect(characterOf({ name: 'Ensign Nada Flint' }, bios)).toBeNull()
  expect(characterOf({ name: 'Ensign Flint' }, bios)).toBeNull()
  expect(characterOf({ name: 'Ensign Cole' }, { x: bio('') })).toBeNull()
})
