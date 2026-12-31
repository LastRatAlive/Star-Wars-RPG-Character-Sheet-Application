import { expect, it } from 'vitest'
import type { Bio } from '../model'
import { aboutCharacter, aboutCrew, aboutNpc, characterOf, sharedAbout } from './people'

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
it('uses one key for the same person wherever they appear', () => {
  expect(aboutCrew({ name: 'Captain Ada Flint', serviceId: 'S1' }, bios)).toBe(aboutCharacter('ada'))
  expect(aboutNpc('doc', { crewId: 'S2' })).toBe(aboutCrew({ name: 'Doc Hale', serviceId: 'S2' }, bios))
  expect(aboutNpc('merchant', {})).toBe('npc:merchant')
})

it('keeps one shared note for each person, wherever they appear', () => {
  expect([sharedAbout(aboutNpc('x1', {})), sharedAbout(aboutNpc('x1', { crewId: 'A/7' }))]).toEqual(['about:npc:x1', 'about:crew:A_7'])
})
