import { expect, it } from 'vitest'
import { careersWith, findSpecs, OWN, UNIVERSAL } from './trees'

const index = { S: { name: 'Scout', universal: false }, M: { name: 'Medic', universal: false }, R: { name: 'Recruit', universal: true } }
const careers = { A: { name: 'Soldier', skills: [], specs: ['M'] }, B: { name: 'Explorer', skills: [], specs: ['S', 'M'] } }

it('finds specializations by career, universal and name', () => {
  expect(findSpecs(index, careers, 'A', '', OWN)).toEqual(['M'])
  expect(findSpecs(index, careers, 'A', '', UNIVERSAL)).toEqual(['R'])
  expect(findSpecs(index, careers, 'A', '', 'B')).toEqual(['M', 'S'])
  expect(findSpecs(index, careers, 'A', ' sc', '')).toEqual(['S'])
  expect(findSpecs(index, careers, '', '', OWN)).toEqual([])
})
it('names every career that offers one', () => expect(careersWith(careers, 'M')).toEqual(['Explorer', 'Soldier']))
