import { describe, expect, it } from 'vitest'
import { applyRequest, type GameData, preview, type Sheet } from './character'
import { lines, type PowerCell, powerPrice, upgrades } from './forcePower'

const c = (key: string, cost: number, row: number, col: number, span: number, joins: number[]): PowerCell => ({ key, name: key, text: '', cost, row, col, span, joins })
// Basic over: A (1 column), B (3 columns). A leads down to another A; B only leads sideways.
const cells = [c('BASE', 10, 0, 0, 4, [1]), c('A', 5, 1, 0, 1, [0, 2, 3]), c('B', 15, 1, 1, 3, [1]), c('A', 5, 2, 0, 2, [1])]
const talent = { key: 'FR', name: 'More', ranked: true, type: '', text: '', cost: 5, effects: { forceRating: 1 }, links: [] }
const data = { skills: {}, careers: {}, specs: { S: { name: 'S', universal: false, skills: [], cells: [talent] } }, powers: { P: { name: 'Pull', text: '', rating: 1, books: [], cells }, Q: { name: 'Quell', text: '', rating: 2, books: [], cells } } } as unknown as GameData
const sheet = {
  chars: { BR: 2, AG: 2, INT: 2, CUN: 2, WIL: 2, PR: 2 }, species: { wounds: 10, strain: 10 }, startBrawn: 2, startWillpower: 2, forceRating: 1, xpAvailable: 100, career: '',
  specs: [{ key: 'S', bought: [] }], skills: {}, crits: [], weapons: [], gear: [], adjustments: [], requests: [], extraCareerSkills: [],
} as unknown as Sheet
const why = (p: { ok: boolean; why?: string }) => p.why
const ask = (power: string, cell: number, id = `${power}${cell}`) => ({ id, kind: 'power' as const, power, cell })

describe('Force powers', () => {
  it('needs a high enough Force rating, talents included', () => {
    expect(powerPrice(sheet, 'P', 0, data)).toEqual({ ok: true, cost: 10 })
    expect(why(powerPrice({ ...sheet, forceRating: 0 }, 'P', 0, data))).toBe('Needs Force rating 1')
    expect(why(powerPrice(sheet, 'Q', 0, data))).toBe('Needs Force rating 2')
    expect(powerPrice({ ...sheet, specs: [{ key: 'S', bought: [0] }] }, 'Q', 0, data).ok).toBe(true)
    expect(why(powerPrice(sheet, 'P', 0, { ...data, powers: undefined }))).toBe('Unknown Force power')
  })
  it('sells upgrades joined to something bought', () => {
    expect(why(powerPrice(sheet, 'P', 1, data))).toBe('Buy the basic power first')
    const base = { ...sheet, powers: [{ key: 'P', bought: [0] }] }
    expect(why(powerPrice(base, 'P', 0, data))).toBe('Already bought')
    expect(powerPrice(base, 'P', 1, data)).toEqual({ ok: true, cost: 5 })
    expect(why(powerPrice(base, 'P', 2, data))).toBe('Buy a connected upgrade first')
    expect(powerPrice({ ...sheet, powers: [{ key: 'P', bought: [0, 1] }] }, 'P', 2, data)).toEqual({ ok: true, cost: 15 })
  })
  it('buys through requests, in order', () => {
    const { after, lines: l } = preview({ ...sheet, requests: [ask('P', 0), ask('P', 1), ask('P', 3), ask('Q', 0), { id: 't', kind: 'talent', spec: 'S', cell: 0 }, ask('Q', 0, 'again')] }, data)
    expect(l.map((x) => x.problem || x.cost)).toEqual([10, 5, 5, 'Needs Force rating 2', 5, 10])
    expect(after.powers).toEqual([{ key: 'P', bought: [0, 1, 3] }, { key: 'Q', bought: [0] }])
    expect(after.xpAvailable).toBe(65)
    expect(() => applyRequest({ ...sheet, xpAvailable: 5 }, ask('P', 0), data)).toThrow(/Costs 10 XP/)
  })
  it('places lines where the columns overlap', () => {
    expect(lines(cells, 0)).toEqual({ down: [0.125], right: false })
    expect(lines(cells, 1)).toEqual({ down: [0.5], right: true })
    expect(lines(cells, 2)).toEqual({ down: [], right: false })
  })
  it('counts repeated upgrades together', () => {
    expect(upgrades(data.powers!.P, [0, 1, 2, 3]).map((u) => [u.cell.key, u.ranks])).toEqual([['A', 2], ['B', 1]])
  })
})
