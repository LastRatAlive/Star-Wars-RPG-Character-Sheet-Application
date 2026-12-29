import { expect, test } from 'vitest'
import { type GameData, nowChars, type Sheet, skillDice } from './character'
import { type Drug, dulled, isOver, takeDose, underNow, withDrugs } from './drugs'
import { CLOCK, type Clock } from './medicine'

const rush: Drug = { name: 'Rush', items: ['Rush (dose)'], text: '', link: '', effects: [{ when: 'scene', chars: ['AG'], upgrade: 1 }, { when: 'after', chars: ['AG', 'CUN'], dice: 's' }] }
const strong: Drug = { name: 'Strong', items: ['Strong'], text: '', link: '', strain: 2, keeps: true, effects: [{ when: 'scene', raise: { BR: 1 } }, { when: 'session', noRecover: true }] }
const gear = [{ name: 'Rush (dose)', quantity: 2, encumbrance: 0, note: '', worn: false, soak: 0, defense: 0 }, { name: 'Strong', quantity: 1, encumbrance: 0, note: '', worn: false, soak: 0, defense: 0 }]
const sheet = { chars: { BR: 6, AG: 3, INT: 2, CUN: 2, WIL: 2, PR: 2 }, crits: [], skills: { SHOOT: 1 }, gear, strain: 0, specs: [] } as unknown as Sheet
const data = { specs: {}, skills: { SHOOT: { name: 'Shoot', char: 'AG', group: 'Combat' }, SNEAK: { name: 'Sneak', char: 'CUN', group: 'General' } } } as unknown as GameData
const dice = (s: Sheet, c: Clock, k = 'SHOOT') => skillDice(withDrugs(s, c), k, data).join('')
const took = { ...sheet, ...takeDose(sheet, 'a', 'rush', rush, 'Rush (dose)', CLOCK) } as Sheet

test('a dose uses one up and changes only the right checks', () => {
  expect(took.gear[0].quantity).toBe(1)
  expect(dice(sheet, CLOCK)).toBe('ygg')
  expect(dice(took, CLOCK)).toBe('yyg')
  expect(dice(took, CLOCK, 'SNEAK')).toBe('gg')
})

test('it lasts into a fight, crashes when the scene ends, and clears with the session', () => {
  expect(dice(took, { day: 1, scene: 1 })).toBe('yyg') // a fight started
  const after = { day: 1, scene: 1, over: 1 }
  expect(dice(took, after)).toBe('yggs')
  expect(dice(took, after, 'SNEAK')).toBe('ggs')
  expect(dice(took, { day: 1, scene: 2, over: 2, session: 1 })).toBe('ygg')
  expect(isOver(took.doses![0], { day: 1, scene: 2, over: 2, session: 1 })).toBe(true)
})

test('a second dose does not work harder, and old ones are cleared away', () => {
  const twice = { ...took, ...takeDose(took, 'b', 'rush', rush, 'Rush (dose)', CLOCK) } as Sheet
  expect(twice.gear.some((g) => g.name === 'Rush (dose)')).toBe(false)
  expect(dice(twice, CLOCK)).toBe('yyg')
  expect(() => takeDose(twice, 'c', 'rush', rush, 'Rush (dose)', CLOCK)).toThrow('No Rush (dose) left')
  expect(takeDose(took, 'd', 'strong', strong, 'Strong', { day: 1, scene: 1, session: 1 }).doses!.map((d) => d.id)).toEqual(['d'])
})

test('raised characteristics stop at 6, strain is paid, and a kept item stays', () => {
  const s = { ...sheet, chars: { ...sheet.chars, BR: 3 } }
  const x = { ...s, ...takeDose(s, 'a', 'strong', strong, 'Strong', CLOCK) } as Sheet
  expect(x.strain).toBe(2)
  expect(x.gear).toEqual(gear)
  expect(x.doses![0].used).toBeUndefined()
  expect(nowChars(withDrugs(x, CLOCK)).BR).toBe(4)
  expect(nowChars(withDrugs({ ...x, chars: sheet.chars }, CLOCK)).BR).toBe(6)
  expect(dulled(underNow(x.doses, { day: 1, scene: 1, over: 1 }))).toBe('Strong')
})

test('a day-long drug ignores scenes and sessions', () => {
  const slow: Drug = { ...rush, effects: [{ when: 'day', dice: 's' }] }
  const x = { ...sheet, ...takeDose(sheet, 'a', 'rush', slow, 'Rush (dose)', CLOCK) } as Sheet
  expect(dice(x, { day: 1, scene: 5, over: 4, session: 1 })).toBe('yggs')
  expect(dice(x, { day: 2, scene: 5, over: 4, session: 1 })).toBe('ygg')
})
