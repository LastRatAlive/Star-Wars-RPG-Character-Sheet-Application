import { describe, expect, it } from 'vitest'
import { canSpend, type Hint, hintsFor, netSymbols } from './hints'
import { type Die, tally } from './roller'

const faces = (text: string) => tally(text.split(' ').map((f) => ({ die: f[0] as Die, face: f.slice(1) })))
const list: Hint[] = [
  { on: 'A', cost: 1, text: 'one', where: ['any', 'fight'] }, { on: 'A', cost: 3, text: 'three', where: ['fight'] }, { on: 'A', cost: 0, text: 'crit', where: ['fight'] },
  { on: 'T', cost: 1, text: 'strain', where: ['any'] }, { on: 'R', cost: 1, text: 'wow', where: ['any', 'fight'] }, { on: 'D', cost: 1, text: 'ouch', where: ['any'] },
]
const texts = (r: ReturnType<typeof faces>, w: 'any' | 'fight') => hintsFor(list, r, [w]).map((g) => `${g.on}${g.have}: ${g.hints.map((h) => h.text).join()}`)

describe('spending hints', () => {
  it('offers only what the roll can afford, for that kind of check', () => {
    expect(texts(faces('gAA pT gA'), 'fight')).toEqual(['A2: one,crit'])
    expect(texts(faces('gAA gA'), 'fight')).toEqual(['A3: three,one,crit'])
    expect(texts(faces('gAA gA'), 'any')).toEqual(['A3: one'])
  })
  it('can offer a triumph along with threat', () => expect(texts(faces('yR pTT rD'), 'any')).toEqual(['R1: wow', 'D1: ouch', 'T2: strain']))
  it('has nothing for a cancelled roll or initiative', () => {
    expect(hintsFor(list, faces('gA pT'), ['any'])).toEqual([])
    expect([canSpend(faces('gA pT')), canSpend(faces('gAA')), canSpend(faces('gAA p'))]).toEqual([false, false, true])
  })
})
it('lists the net symbols', () => {
  expect(netSymbols(faces('ySS yR gAA pT')).map((x) => `${x.n} ${x.word}`)).toEqual(['3 successes', '1 triumph', '1 advantage'])
  expect(netSymbols(faces('pFF pT gS')).map((x) => `${x.n} ${x.word}`)).toEqual(['1 failure', '1 threat'])
  expect(netSymbols(faces('gS pF'))).toEqual([])
})
