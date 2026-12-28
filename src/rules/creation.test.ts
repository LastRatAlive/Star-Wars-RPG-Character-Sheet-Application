import { withoutPower } from './creation'
import { describe, expect, it } from 'vitest'
import type { TalentCell } from './character'
import { derive } from './character'
import {
  baseObligation, build, chooseCareer, chooseSpecies, emptyDraft, freeRanks, newCharacterId, obligationNeeded, setPick, skillPicks, withoutTalent,
  type Draft, type Grants, type Rules, type SpeciesInfo,
} from './creation'

// Made-up rules data in the same shape as the real thing.
const cell = (i: number, over: Partial<TalentCell> = {}): TalentCell => ({
  key: `T${i}`, name: `Talent ${i}`, ranked: false, type: 'Passive', text: '', cost: 5 * (Math.floor(i / 4) + 1), effects: {}, links: i < 16 ? ['down'] : [], ...over,
})
const tree = Array.from({ length: 20 }, (_, i) => cell(i))
tree[0] = cell(0, { key: 'TOUGH', name: 'Toughened', ranked: true, effects: { wounds: 2 } })
tree[1] = cell(1, { links: ['down', 'right'] })
tree[16] = cell(16, { key: 'DEDI', name: 'Dedication', ranked: true })
const none: Grants = { skills: {}, career: [], talents: [], xp: 0, training: [] }
const species = (over: Partial<SpeciesInfo> = {}): SpeciesInfo => ({
  ...none, name: 'Plain', chars: { BR: 2, AG: 2, INT: 2, CUN: 2, WIL: 2, PR: 2 }, wounds: 10, strain: 10, xp: 110, encumbrance: 0, credits: 0, noForce: false, choices: [], subs: [], ...over,
})
const option = (key: string, over: Partial<Grants> = {}) => ({ ...none, key, name: key, text: `${key} text`, ...over })
const skillKeys = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'S1', 'S2', 'S3', 'S4', 'K1', 'K2', 'C1']
const rules: Rules = {
  species: {
    PLAIN: species({ choices: [{ key: 'X', name: 'Skills', options: [option('EXTRA', { training: [{ count: 2, from: 'noncareer' }] })] }] }),
    DROID: species({ name: 'Droid', chars: { BR: 1, AG: 1, INT: 1, CUN: 1, WIL: 1, PR: 1 }, xp: 175, noForce: true,
      talents: [{ key: 'ENDUR', name: 'Enduring', text: '', effects: { soak: 1 }, ranks: 1 }],
      choices: [{ key: 'X', name: 'Skills', options: [option('EXTRA', { training: [{ count: 2, from: 'career' }, { count: 1, from: 'spec' }] })] }] }),
    PICKY: species({ name: 'Picky', skills: { A1: 1 }, credits: 1000, choices: [{ key: 'X', name: 'Lungs', options: [option('LUNGS', { xp: 10 }), option('NONE', { skills: { K1: 1 } })] }],
      subs: [{ ...option('NORTH'), choices: [] }, { ...option('SOUTH', { skills: { K2: 1 } }), choices: [] }] }),
  },
  creation: {
    careers: { CAR: { ranks: 4, specRanks: 2, force: 0 }, MYS: { ranks: 3, specRanks: 2, force: 1 } },
    specs: { ONE: { skills: ['S1', 'S2', 'A1', 'S3'], force: 0, minForce: 0 }, TWO: { skills: ['S4'], force: 0, minForce: 0 }, OUT: { skills: [], force: 0, minForce: 0 }, EXILE: { skills: [], force: 1, minForce: 0 }, KNIGHT: { skills: [], force: 0, minForce: 2 } },
  },
  data: {
    skills: Object.fromEntries(skillKeys.map((k) => [k, { name: k, char: 'AG' as const, group: k[0] === 'K' ? 'Knowledge' as const : k[0] === 'C' ? 'Combat' as const : 'General' as const }])),
    careers: { CAR: { name: 'Career', skills: skillKeys.slice(0, 8), specs: ['ONE', 'TWO'] }, MYS: { name: 'Mystic', skills: skillKeys.slice(0, 6), specs: ['ONE'] } },
    specs: Object.fromEntries((['ONE', 'TWO', 'OUT', 'EXILE', 'KNIGHT'] as const).map((k) => [k, { name: k, universal: k === 'EXILE', skills: k === 'ONE' ? ['S1', 'S2', 'A1', 'S3'] : k === 'TWO' ? ['S4'] : [], cells: tree }])),
  },
}
const done: Draft = {
  ...emptyDraft(4), name: 'Test', species: 'PLAIN', career: 'CAR', spec: 'ONE', careerRanks: ['A1', 'A2', 'A3', 'A4'], specRanks: ['A1', 'S1'],
  training: { 'EXTRA-0': ['K1', 'C1'] }, pocket: 42,
  drives: [{ kind: 'obligation', name: 'Debt', value: 10, note: '' }, { kind: 'motivation', name: 'Belief', value: 0, note: '' }],
}
const texts = (d: Draft) => build(d, rules).problems.map((p) => p.text)

describe('obligation', () => {
  it('starts from the size of the party', () => expect([2, 3, 4, 5, 6, 7].map(baseObligation)).toEqual([20, 15, 10, 10, 5, 5]))
  it('grows with each bonus, which pays out XP or credits', () => {
    const d: Draft = { ...done, bonuses: ['xp10', 'cr1000'] }
    expect(obligationNeeded(d)).toBe(25)
    expect(texts(d)).toEqual(['Obligation adds up to 10, but it should be 25'])
    expect(build(d, rules).xp.total).toBe(120)
    expect(build(d, rules).credits.budget).toBe(1500)
  })
})

describe('obligation on the finished sheet', () => {
  it('moves to the list only the GM changes', () => {
    const b = build({ ...done, drives: [{ ...done.drives[0], note: 'Owes a lot' }, done.drives[1]] }, rules).sheet
    expect(b.obligations).toEqual([{ id: 'start1', name: 'Debt', value: 10 }])
    expect(b.obligationNotes).toEqual({ start1: 'Owes a lot' })
    expect(b.drives!.map((x) => x.kind)).toEqual(['motivation'])
  })
  it('is left out, with its bonuses, in a campaign that has it switched off', () => {
    const b = build({ ...done, bonuses: ['xp10', 'cr1000'] }, { ...rules, obligation: false })
    expect([b.problems, b.xp.total, b.credits.budget, b.sheet.obligations]).toEqual([[], 110, 500, []])
  })
})

describe('species, career and free ranks', () => {
  it('accepts a finished character', () => {
    const b = build(done, rules)
    expect(b.problems).toEqual([])
    expect(b.sheet.skills).toEqual({ A1: 2, A2: 1, A3: 1, A4: 1, S1: 1, K1: 1, C1: 1 })
    const stats = derive(b.sheet, rules.data.specs)
    expect([stats.wounds.value, stats.strain.value, stats.soak.value]).toEqual([12, 12, 2])
    expect([b.sheet.xpTotal, b.sheet.xpAvailable, b.sheet.credits]).toEqual([110, 110, 542])
  })
  it('offers non-career skills only outside the career and specialization', () => {
    expect(skillPicks(done, rules).find((p) => p.id === 'EXTRA-0')!.from).toEqual(['S4', 'K1', 'K2', 'C1'])
    expect(texts(setPick(done, 'EXTRA-0', ['A5', 'K1']))[0]).toMatch(/choose 2/)
  })
  it('asks for the right number of ranks, with no skill picked twice in one list', () => {
    expect(texts({ ...done, careerRanks: ['A1'] })[0]).toBe('Career skills: choose 4 (1 chosen)')
    expect(texts({ ...done, careerRanks: ['A2', 'A2', 'A3', 'A4'] })).toHaveLength(1)
  })
  it('gives a droid 6 career and 3 specialization ranks, soak from its talent, and no Force', () => {
    const d: Draft = { ...done, species: 'DROID', training: {} }
    expect(skillPicks(d, rules).map((p) => p.count)).toEqual([6, 3])
    expect(derive(build(d, rules).sheet, rules.data.specs).soak.value).toBe(2)
    expect(texts({ ...d, career: 'MYS' }).some((t) => t.includes("can't use the Force"))).toBe(true)
  })
  it('gives a Force career 3 and 2 free ranks and Force rating 1', () => {
    const d: Draft = { ...done, career: 'MYS' }
    expect(skillPicks(d, rules).slice(0, 2).map((p) => p.count)).toEqual([3, 2])
    expect(build(d, rules).sheet.forceRating).toBe(1)
    expect(build({ ...done, specs: ['EXILE'] }, rules).sheet.forceRating).toBe(1)
    expect(texts({ ...d, specs: ['KNIGHT'] }).some((t) => t.includes('needs Force rating 2'))).toBe(true)
  })
  it('stops free ranks at 2', () => {
    const d: Draft = { ...chooseSpecies(done, 'PICKY'), sub: 'NORTH', options: { X: 'LUNGS' } }
    expect(freeRanks(d, rules).A1).toBe(3)
    expect(texts(d)[0]).toMatch(/A1 has 3 free ranks/)
  })
  it('needs a choice between options, and uses what was chosen', () => {
    const d: Draft = { ...chooseSpecies(done, 'PICKY'), specRanks: ['S1', 'S2'] }
    expect(texts(d)).toEqual(['Choose which kind of Picky', 'Choose one: LUNGS or NONE'])
    const b = build({ ...d, sub: 'SOUTH', options: { X: 'LUNGS' } }, rules)
    expect(b.problems).toEqual([])
    expect(b.xp.total).toBe(120)
    expect(b.sheet.skills.K2).toBe(1)
    expect(b.sheet.credits).toBe(1542) // species money can't be spent during creation
    expect(b.credits.budget).toBe(500)
  })
  it('forgets choices that no longer apply', () => {
    expect(chooseSpecies(done, 'DROID').training).toEqual({})
    expect(chooseCareer({ ...done, specs: ['TWO'], talents: [{ spec: 'ONE', cell: 0 }] }, 'MYS')).toMatchObject({ spec: '', careerRanks: [], specRanks: [], specs: [], talents: [] })
  })
})

describe('spending XP', () => {
  it('charges 10 times each new characteristic value, up to 5', () => {
    const b = build({ ...done, raised: { BR: 2 } }, rules)
    expect(b.xp.chars).toBe(70)
    expect(derive(b.sheet, rules.data.specs).wounds.value).toBe(14)
    expect(texts({ ...done, raised: { BR: 4 } }).some((t) => t.includes("can't go above 5"))).toBe(true)
  })
  it('charges 5 a rank, 5 more outside the career, and stops at rank 2', () => {
    expect(build({ ...done, ranks: { A5: 2 } }, rules).xp.skills).toBe(15)
    expect(build({ ...done, ranks: { K2: 2 } }, rules).xp.skills).toBe(25)
    expect(build({ ...done, ranks: { A2: 1 } }, rules).xp.skills).toBe(10)
    expect(texts({ ...done, ranks: { A1: 1 } })[0]).toMatch(/can't go above rank 2/)
  })
  it('lets a species start a skill higher when its rules say so', () => {
    const raised: Rules = { ...rules, species: { ...rules.species, PLAIN: { ...rules.species.PLAIN, limits: { A1: 3 } } } }
    expect(build({ ...done, ranks: { A1: 1 } }, raised).problems).toEqual([])
  })
  it('charges for extra specializations, which make their skills cheaper', () => {
    expect(build({ ...done, specs: ['TWO'] }, rules).xp.specs).toBe(20)
    expect(build({ ...done, specs: ['OUT'] }, rules).xp.specs).toBe(30)
    expect(build({ ...done, specs: ['TWO', 'OUT'] }, rules).xp.specs).toBe(60)
    expect(build({ ...done, ranks: { S4: 1 } }, rules).xp.skills).toBe(10)
    expect(build({ ...done, specs: ['TWO'], ranks: { S4: 1 } }, rules).xp.skills).toBe(5)
  })
  it('buys talents from the top down only', () => {
    const b = build({ ...done, talents: [{ spec: 'ONE', cell: 0 }, { spec: 'ONE', cell: 4 }] }, rules)
    expect(b.xp.talents).toBe(15)
    expect(derive(b.sheet, rules.data.specs).wounds.value).toBe(14)
    expect(texts({ ...done, talents: [{ spec: 'ONE', cell: 4 }] })[0]).toMatch(/connected talent first/)
    expect(texts({ ...done, talents: [0, 4, 8, 12, 16].map((c) => ({ spec: 'ONE', cell: c })) }).some((t) => t.includes('after creation'))).toBe(true)
  })
  it('takes back a talent only if the others still connect', () => {
    const d: Draft = { ...done, talents: [1, 2, 6].map((c) => ({ spec: 'ONE', cell: c })) }
    expect(withoutTalent(d, 'ONE', 2, rules)).toBeNull()
    expect(withoutTalent(d, 'ONE', 6, rules)!.talents).toHaveLength(2)
    expect(withoutTalent(d, 'ONE', 1, rules)!.talents).toHaveLength(2)
  })
  it('reports overspending', () => expect(texts({ ...done, raised: { BR: 3 } })).toEqual(['Spent 10 XP too many']))
})

describe('gear', () => {
  const vest = { name: 'Vest', kind: 'Armor', encumbrance: 1, soak: 1, defense: 0, link: '', price: 300, restricted: false, rarity: 1 }
  it('spends from 500 credits, then adds pocket money', () => {
    const b = build({ ...done, items: [{ kind: 'gear', item: vest, paid: 300 }] }, rules)
    expect(b.credits).toEqual({ budget: 500, spent: 300, left: 200 })
    expect(b.sheet.credits).toBe(242)
    expect(b.sheet.gear[0]).toMatchObject({ name: 'Vest', worn: true })
    expect(texts({ ...done, items: [1, 2].map(() => ({ kind: 'gear' as const, item: vest, paid: 300 })) })).toEqual(['Spent 100 credits too many'])
  })
})

it('catches numbers that no roll or price could give', () => {
  expect(texts({ ...done, pocket: 5000 })).toEqual(["Pocket money of 5000 isn't a d100 roll"])
  expect(texts({ ...done, items: [{ kind: 'gear', item: { name: 'x', kind: '', encumbrance: 0, soak: 0, defense: 0, link: '', price: 1, restricted: false, rarity: 0 }, paid: -900 }] })).toHaveLength(1)
})

it('names each new record without reusing one', () => {
  expect(newCharacterId('Ké L-7', ['ke-l-7'])).toBe('ke-l-7-2')
  expect(newCharacterId('???', [])).toBe('character')
})

describe('Force users', () => {
  const cell = (row: number, cost: number, joins: number[]) => ({ key: `${row}`, name: `U${row}`, text: '', cost, row, col: 0, span: 4, joins })
  const force: Rules = { ...rules, morality: true, data: { ...rules.data, powers: { P: { name: 'Push', text: '', rating: 1, books: [], cells: [cell(0, 10, [1]), cell(1, 5, [0, 2]), cell(2, 15, [1])] }, Q: { name: 'Quake', text: '', rating: 2, books: [], cells: [cell(0, 10, [])] } } } }
  const alone: Rules = { ...force, obligation: false }
  const story = { strength: 'Mercy', weakness: 'Doubt', note: '' }
  const mystic: Draft = { ...done, career: 'MYS', careerRanks: ['A1', 'A2', 'A3'], moral: { start: null, story } }
  const p = (...cells: number[]) => cells.map((c) => ({ power: 'P', cell: c }))
  it('start at 50 beside obligation, with no other choice', () => {
    const b = build({ ...mystic, moral: { start: 'xp', story } }, force)
    expect(b.problems).toEqual([])
    expect([b.sheet.morality, b.sheet.darkSide, b.sheet.moralityStory, b.xp.total]).toEqual([{ value: 50, log: [] }, false, story, build(mystic, rules).xp.total])
  })
  it('choose one extra when Morality is used alone', () => {
    const start = (k: 'xp' | 'credits' | 'both' | 'light' | 'dark') => { const b = build({ ...mystic, moral: { start: k, story } }, alone); return [b.xp.total, b.credits.budget, b.sheet.morality!.value, b.sheet.darkSide, b.problems.length] }
    expect((['xp', 'credits', 'both', 'light', 'dark'] as const).map(start)).toEqual([[120, 500, 50, false, 0], [110, 3000, 50, false, 0], [115, 1500, 50, false, 0], [110, 500, 71, false, 0], [110, 500, 29, true, 0]])
    expect(build({ ...mystic, moral: undefined }, alone).problems.map((x) => x.text)).toEqual(['Choose what their Morality gives them', 'Choose an emotional strength and weakness'])
  })
  it('are the only ones with Morality, and only where the campaign uses it', () => {
    const plain = build({ ...done, moral: { start: 'xp', story } }, alone)
    expect([plain.problems, plain.sheet.morality, plain.xp.total]).toEqual([[], undefined, 110])
    expect(build(mystic, rules).sheet.morality).toBeUndefined()
  })
  it('buy powers and connected upgrades', () => {
    const b = build({ ...mystic, powers: p(0, 1, 2) }, force)
    expect([b.problems, b.xp.powers, b.sheet.powers]).toEqual([[], 30, [{ key: 'P', bought: [0, 1, 2] }]])
    expect(build({ ...mystic, powers: p(0, 2) }, force).problems[0].text).toBe('Push: Buy a connected upgrade first')
    expect(build({ ...mystic, powers: [{ power: 'Q', cell: 0 }] }, force).problems[0].text).toBe('Quake: Needs Force rating 2')
    expect(build({ ...done, powers: p(0) }, force).problems[0].text).toBe('Push: Needs Force rating 1')
  })
  it('can take them back, unless something depends on them', () => {
    const d = { ...mystic, powers: p(0, 1, 2) }
    expect(withoutPower(d, 'P', 1, force)).toBeNull()
    expect(withoutPower(d, 'P', 2, force)!.powers).toEqual(p(0, 1))
    expect(withoutPower(d, 'P', 0, force)!.powers).toEqual([])
  })
})
