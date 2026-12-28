import { describe, expect, it } from 'vitest'
import { applyRequest, type GameData, preview, type Sheet } from './character'
import { commit, commitCost, committedDice, lines, pointCosts, pointsFrom, type PowerCell, powerPrice, statblockForce, upgrades } from './forcePower'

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

describe('using the Force', () => {
  it('reads costs from the text', () => {
    expect(pointCosts('Spend [Force point] [Force point] to go. May spend [Force point] to stay, or spend [Force point] to nap.')).toEqual([1, 2])
    expect(pointCosts('The target spends LightDark LightDark LightDark to sleep.')).toEqual([3])
    expect(pointCosts('If any [Dark] generated [Force point], nothing happens. Spend [Advantage].')).toEqual([])
    expect(commitCost('Ongoing effect: Commit [Force] [Force]. Glow.')).toBe(2)
    expect(commitCost('Commit one or more [Force].')).toBe(1)
    expect(commitCost('While [Force] stays committed, glow. Uncommits all [Force].')).toBe(0)
  })
  it('commits dice up to the Force rating and frees them again', () => {
    const one = commit(undefined, 'Glow', 1, 2)
    expect(one).toEqual([{ name: 'Glow', dice: 1 }])
    const two = commit(one, 'Hum', 1, 2)
    expect(committedDice(two)).toBe(2)
    expect(() => commit(two, 'Glow', 1, 2)).toThrow('All of the Force dice are committed')
    expect(() => commit(one, 'Hum', 2, 2)).toThrow('Only 1 Force die is free')
    expect(commit(two, 'Glow', -1, 2)).toEqual([{ name: 'Hum', dice: 1 }])
    // A lower rating than before still lets dice be taken back.
    expect(commit(two, 'Hum', -1, 1)).toEqual([{ name: 'Glow', dice: 1 }])
  })
  it('knows which results are free', () => {
    expect(pointsFrom({ light: 2, dark: 1 }, false)).toEqual({ free: 2, tempting: 1 })
    expect(pointsFrom({ light: 2, dark: 1 }, true)).toEqual({ free: 1, tempting: 2 })
  })
  it('finds the Force in a statblock', () => {
    expect(statblockForce([{ name: 'Force Rating 3', text: '' }, { name: 'Force Power: Pull', text: 'Spend LightDark.' }, { name: 'Darkside Force User', text: '' }]))
      .toEqual({ rating: 3, powers: [{ name: 'Pull', text: 'Spend [Force point].' }], dark: true })
    expect(statblockForce([{ name: 'Adversary 2', text: '' }])).toEqual({ rating: 0, powers: [], dark: false })
  })
})
