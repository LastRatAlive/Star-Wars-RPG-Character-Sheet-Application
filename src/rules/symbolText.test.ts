import { expect, test } from 'vitest'
import { pieces } from './symbolText'

test('dice and results in brackets become symbols, side by side ones included', () => {
  expect(pieces('Add [Boost][Boost] per [Success].')).toEqual([
    { text: 'Add ' }, { word: 'Boost die', die: 'b' }, { word: 'Boost die', die: 'b' }, { text: ' per ' }, { word: 'Success', syms: 'S' }, { text: '.' },
  ])
  expect(pieces('[force point]')).toEqual([{ word: 'Force point (light or dark)', syms: 'LN' }])
  expect(pieces('[Force]')).toEqual([{ word: 'Force die', die: 'w' }])
})

test('other brackets, and text without any, stay as written', () => {
  for (const t of ['Knife [Engaged]', 'Nothing here', 'Broken [Success', '[constructor]', '[]'])
    expect(pieces(t).map((p) => 'text' in p ? p.text : '?').join('')).toBe(t)
  expect(pieces('')).toEqual([])
})
