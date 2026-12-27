import { expect, it } from 'vitest'
import { newestFirst, noteName, outdated } from './notes'

it('names a note by its title, then its first line', () => {
  expect(noteName({ title: ' Clues ', text: 'x' })).toBe('Clues')
  expect(noteName({ title: '', text: '\n First line\nsecond' })).toBe('First line')
  expect(noteName({ title: ' ', text: ' ' })).toBe('Untitled')
  expect(noteName({ title: 'a'.repeat(80), text: '' })).toHaveLength(60)
})
it('lists the newest first', () => {
  expect(newestFirst({ a: { at: 1 }, b: { at: 3 }, c: { at: 2 } }).map(([id]) => id)).toEqual(['b', 'c', 'a'])
})
it('notices when someone else saved or deleted a shared note', () => {
  expect(outdated({ rev: 2 }, 2)).toBe(false)
  expect(outdated({ rev: 3 }, 2)).toBe(true)
  expect(outdated(undefined, 2)).toBe(true)
  expect(outdated(undefined, 0)).toBe(false) // a new note, not saved yet
})
