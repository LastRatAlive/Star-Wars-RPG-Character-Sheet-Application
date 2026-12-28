import { describe, expect, it } from 'vitest'
import { applyRequest, careerSkills, carried, derive, neighbors, preview, requestPrice, skillDice, skillPrice, specPrice, talentPrice, talentRanks, type GameData, type Sheet, type TalentCell, wear } from './character'

// A made-up tree: column links run down every column, plus one sideways link between cells 4 and 5.
const cell = (i: number, over: Partial<TalentCell> = {}): TalentCell => ({
  key: `T${i}`, name: `Talent ${i}`, ranked: false, type: 'Passive', text: '', cost: 5 * (Math.floor(i / 4) + 1), effects: {}, links: i < 16 ? ['down'] : [], ...over,
})
const tree = Array.from({ length: 20 }, (_, i) => cell(i))
tree[0] = cell(0, { key: 'TOUGH', name: 'Toughened', ranked: true, effects: { wounds: 2 } })
tree[4] = cell(4, { key: 'TOUGH', name: 'Toughened', ranked: true, effects: { wounds: 2 }, links: ['down', 'right'] })
tree[5] = cell(5, { key: 'GRIT', name: 'Grit', ranked: true, effects: { strain: 1 } })
tree[16] = cell(16, { key: 'DEDI', name: 'Dedication', ranked: true })
const other = Array.from({ length: 20 }, (_, i) => cell(i, { key: `O${i}`, links: [] }))
other[0] = cell(0, { key: 'T1' })

const data: GameData = {
  skills: { GUNN: { name: 'Gunnery', char: 'AG', group: 'Combat' }, COOL: { name: 'Cool', char: 'PR', group: 'General' }, LORE: { name: 'Lore', char: 'INT', group: 'Knowledge' } },
  careers: { A: { name: 'Career A', skills: ['COOL'], specs: ['S1', 'S2'] } },
  specs: { S1: { name: 'Spec 1', universal: false, skills: ['GUNN'], cells: tree }, S2: { name: 'Spec 2', universal: false, skills: [], cells: other }, S3: { name: 'Spec 3', universal: false, skills: [], cells: other } },
}
const sheet: Sheet = {
  owner: '', chars: { BR: 3, AG: 4, INT: 2, CUN: 2, WIL: 2, PR: 1 }, startBrawn: 3, startWillpower: 2, species: { wounds: 10, strain: 10 },
  forceRating: 0, xpTotal: 210, xpAvailable: 100, credits: 0, career: 'A', specs: [{ key: 'S1', bought: [0] }], extraCareerSkills: [], skills: { GUNN: 3 },
  wounds: 0, strain: 0, crits: [], weapons: [], gear: [], adjustments: [], background: '', requests: [],
}

describe('derived stats', () => {
  it('adds talents to wounds: 10 + 3 Brawn + Toughened = 15', () => {
    const d = derive(sheet, data.specs)
    expect([d.wounds.value, d.strain.value, d.soak.value, d.encumbrance.value]).toEqual([15, 12, 3, 8])
  })
  it('stacks ranked talents', () => {
    const s = { ...sheet, specs: [{ key: 'S1', bought: [0, 4, 5] }] }
    expect(derive(s, data.specs).wounds.value).toBe(17)
    expect(derive(s, data.specs).strain.value).toBe(13)
    expect(talentRanks(s, data.specs).map((t) => [t.cell.name, t.ranks])).toEqual([['Grit', 1], ['Toughened', 2]])
  })
  it('counts only one suit of armor, and nothing that is packed away', () => {
    const armor = (name: string, soak: number, defense: number, worn: boolean) => ({ name, quantity: 1, encumbrance: 4, note: '', worn, soak, defense })
    const d = derive({ ...sheet, gear: [armor('Vest', 1, 1, true), armor('Plate', 2, 0, true), armor('Heavy', 5, 5, false)] }, data.specs)
    expect([d.soak.value, d.meleeDefense.value, d.rangedDefense.value]).toEqual([5, 0, 0])
  })
  it('lets defense without soak go with a suit, and the better defense counts', () => {
    const on = (name: string, soak: number, defense: number) => ({ name, quantity: 1, encumbrance: 4, note: '', worn: true, soak, defense })
    const d = derive({ ...sheet, gear: [on('Suit', 2, 1), on('Shield', 0, 2)] }, data.specs)
    expect([d.soak.value, d.meleeDefense.value]).toEqual([5, 2])
  })
  it('takes off the old suit when another goes on, and leaves a shield alone', () => {
    const g = (name: string, soak: number, worn: boolean) => ({ name, quantity: 1, encumbrance: 4, note: '', worn, soak, defense: 1 })
    const gear = [g('Vest', 1, true), g('Plate', 2, false), g('Shield', 0, true)]
    expect(wear(gear, 1).map((x) => x.worn)).toEqual([false, true, true])
    expect(wear(gear, 0).map((x) => x.worn)).toEqual([false, false, true])
    expect(wear(gear, 2).map((x) => x.worn)).toEqual([true, false, false])
  })
  it('gives the encumbrance discount only to the suit that counts', () => {
    const g = { name: 'x', quantity: 1, encumbrance: 4, note: '', worn: true, soak: 2, defense: 0 }
    expect(carried({ ...sheet, gear: [g, { ...g, soak: 1 }], weapons: [] })).toBe(1 + 4)
  })
  it('raising Brawn later adds soak but not wounds', () => {
    const d = derive({ ...sheet, chars: { ...sheet.chars, BR: 4 } }, data.specs)
    expect([d.soak.value, d.wounds.value]).toEqual([4, 15])
  })
  it('shows an adjustment with its reason', () => {
    const d = derive({ ...sheet, adjustments: [{ stat: 'soak', amount: 1, why: 'Implant' }] }, data.specs)
    expect(d.soak).toEqual({ value: 4, parts: [{ label: 'Brawn', amount: 3 }, { label: 'Implant', amount: 1 }] })
  })
  it('takes 3 off worn armor when adding up encumbrance', () => {
    const g = { name: 'x', quantity: 1, encumbrance: 4, note: '', worn: true, soak: 2, defense: 0 }
    const w = { name: 'w', skill: 'GUNN', damage: 9, addBrawn: false, crit: 3, range: 'Long', qualities: '', encumbrance: 4 }
    expect(carried({ ...sheet, gear: [g, { ...g, worn: false, quantity: 2 }], weapons: [w] })).toBe(1 + 8 + 4)
  })
})

describe('skills', () => {
  it('builds the dice pool from characteristic and rank', () => {
    expect(skillDice(sheet, 'GUNN', data).join('')).toBe('yyyg')
    expect(skillDice(sheet, 'COOL', data).join('')).toBe('g')
  })
  it('takes career skills from the career, specializations and talents', () => {
    expect([...careerSkills({ ...sheet, extraCareerSkills: ['LORE'] }, data)].sort()).toEqual(['COOL', 'GUNN', 'LORE'])
  })
  it('charges 5 per rank, and 5 more outside the career', () => {
    expect(skillPrice(sheet, 'GUNN', data)).toEqual({ ok: true, cost: 20 })
    expect(skillPrice(sheet, 'LORE', data)).toEqual({ ok: true, cost: 10 })
    expect(skillPrice({ ...sheet, skills: { GUNN: 5 } }, 'GUNN', data).ok).toBe(false)
  })
})

describe('talents and specializations', () => {
  it('follows links drawn from either side', () => {
    expect(neighbors(tree, 4).sort()).toEqual([0, 5, 8])
    expect(neighbors(tree, 5).sort()).toEqual([1, 4, 9])
  })
  it('needs a connected talent below the first row', () => {
    expect(talentPrice(sheet, 'S1', 4, data)).toEqual({ ok: true, cost: 10 })
    expect(talentPrice(sheet, 'S1', 3, data)).toEqual({ ok: true, cost: 5 })
    expect(talentPrice(sheet, 'S1', 6, data).ok).toBe(false)
    expect(talentPrice(sheet, 'S1', 0, data).ok).toBe(false)
  })
  it('gives an unranked talent free when another tree already has it', () => {
    const s = { ...sheet, specs: [{ key: 'S1', bought: [1] }, { key: 'S2', bought: [] }] }
    expect(talentPrice(s, 'S2', 0, data)).toEqual({ ok: true, cost: 0 })
  })
  it('charges 10 per specialization held, and 10 more outside the career', () => {
    expect(specPrice(sheet, 'S2', false, data)).toEqual({ ok: true, cost: 20 })
    expect(specPrice(sheet, 'S3', false, data)).toEqual({ ok: true, cost: 30 })
    expect(specPrice(sheet, 'S3', true, data)).toEqual({ ok: true, cost: 20 })
  })
})

describe('spending XP', () => {
  it('buys a skill rank and clears the request', () => {
    const r = { id: 'a', kind: 'skill' as const, skill: 'GUNN' }
    const { sheet: after, cost } = applyRequest({ ...sheet, requests: [r] }, r, data)
    expect([after.skills.GUNN, after.xpAvailable, cost, after.requests.length]).toEqual([4, 80, 20, 0])
  })
  it('refuses to overspend', () => {
    expect(() => applyRequest({ ...sheet, xpAvailable: 19 }, { id: 'a', kind: 'skill', skill: 'GUNN' }, data)).toThrow('only 19')
  })
  it('makes Dedication raise a chosen characteristic, to 6 at most', () => {
    const s = { ...sheet, specs: [{ key: 'S1', bought: [0, 4, 8, 12] }] }
    const r = { id: 'a', kind: 'talent' as const, spec: 'S1', cell: 16 }
    expect(requestPrice(s, r, data).ok).toBe(false)
    expect(applyRequest(s, { ...r, char: 'AG' }, data).sheet.chars.AG).toBe(5)
    expect(requestPrice({ ...s, chars: { ...s.chars, AG: 6 } }, { ...r, char: 'AG' }, data).ok).toBe(false)
  })
  it('previews requests in order, so a second can depend on the first', () => {
    const requests = [{ id: 'a', kind: 'talent' as const, spec: 'S1', cell: 4 }, { id: 'b', kind: 'talent' as const, spec: 'S1', cell: 8 }, { id: 'c', kind: 'talent' as const, spec: 'S1', cell: 15 }]
    const p = preview({ ...sheet, requests }, data)
    expect(p.after.xpAvailable).toBe(75)
    expect(p.lines.map((l) => l.problem)).toEqual(['', '', 'Buy a connected talent first'])
  })
})
