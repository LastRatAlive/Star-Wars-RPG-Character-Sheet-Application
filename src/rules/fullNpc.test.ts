import { describe, expect, it } from 'vitest'
import { build, emptyDraft, type Draft, type Grants, type Rules } from './creation'
import type { TalentCell } from './character'
import { firstStatblock, npcDraft, refit, statblockFrom, type Made } from './fullNpc'
import { skilledIn } from './defend'

const cell = (i: number, over: Partial<TalentCell> = {}): TalentCell => ({ key: `T${i}`, name: `Talent ${i}`, ranked: false, type: 'Passive', text: 'words', cost: 5 * (Math.floor(i / 4) + 1), effects: {}, links: i < 16 ? ['down'] : [], ...over })
const cells = Array.from({ length: 20 }, (_, i) => cell(i))
cells[0] = cell(0, { key: 'TOUGH', name: 'Toughened', ranked: true, effects: { wounds: 2 } })
cells[1] = cell(1, { key: 'DODGE', name: 'Dodge', ranked: true }); cells[5] = cell(5, { key: 'DODGE', name: 'Dodge', ranked: true })
cells[16] = cell(16, { key: 'DEDI', name: 'Dedication', ranked: true })
const none: Grants = { skills: {}, career: [], talents: [], xp: 0, training: [] }
const rules: Rules = {
  obligation: false, morality: false,
  species: { P: { ...none, name: 'Plain', chars: { BR: 2, AG: 2, INT: 2, CUN: 2, WIL: 2, PR: 2 }, wounds: 10, strain: 10, xp: 100, encumbrance: 0, credits: 0, noForce: false, choices: [], subs: [] } },
  creation: { careers: { C: { ranks: 0, specRanks: 0, force: 1 } }, specs: { S: { skills: [], force: 0, minForce: 0 } } },
  data: { skills: { A: { name: 'A', char: 'AG', group: 'Combat' } }, careers: { C: { name: 'C', skills: ['A'], specs: ['S'] } }, specs: { S: { name: 'Spec', universal: false, skills: [], cells } } },
}
const suit = (name: string, soak: number) => ({ kind: 'gear' as const, paid: 0, item: { name, soak, defense: 1, encumbrance: 3 } as never })
const d: Draft = {
  ...npcDraft(emptyDraft(4)), name: ' Boss ', rank: 'Lord', species: 'P', career: 'C', spec: 'S', ranks: { A: 5 }, raised: { BR: 1 }, items: [suit('Plate', 2)],
  talents: [0, 1, 5].map((c) => ({ spec: 'S', cell: c })), npc: { xp: 500, adversary: 2, dark: true },
}
const make = (x: Draft): Made => statblockFrom(x, build(x, rules), rules)

describe('a full NPC', () => {
  it('has extra XP, and none of the limits on new characters', () => {
    const b = build(d, rules)
    expect(b.problems).toEqual([])
    expect(b.xp.total).toBe(600)
    expect(b.sheet.skills.A).toBe(5)
    expect(build({ ...d, npc: undefined }, rules).problems.length).toBeGreaterThan(0)
  })
  it('can take Dedication, up to 6, once a characteristic is chosen', () => {
    const down = [4, 8, 12].map((c) => ({ spec: 'S', cell: c }))
    const x = { ...d, talents: [...d.talents, ...down, { spec: 'S', cell: 16, char: 'WIL' as const }] }
    expect(build(x, rules).problems).toEqual([])
    expect(make(x).chars.WIL).toBe(3)
    expect(make(x).strain).toBe(12) // worked out before Dedication
    expect(build({ ...x, talents: [...d.talents, ...down, { spec: 'S', cell: 16 }] }, rules).problems.map((p) => p.text)).toEqual(['Dedication: Choose a characteristic to raise'])
  })
  it('still can\'t spend more XP than it has', () => expect(build({ ...d, npc: { xp: 0, adversary: 0, dark: false } }, rules).problems.some((p) => /too many/.test(p.text))).toBe(true))
  it('becomes a statblock the rest of the app understands', () => {
    const m = make(d)
    expect(m).toMatchObject({ name: 'Boss', role: 'Lord, Spec', kind: 'nemesis', wounds: 15, strain: 12, soak: 5, meleeDefense: 1, skills: { A: 5 }, gear: 'Plate' })
    expect(m.talents.map((t) => t.name)).toEqual(['Adversary 2', 'Force Rating 1', 'Dark Side Force User', 'Dodge 2'])
    expect(skilledIn(m.talents).dodge).toBe(2)
  })
})

describe('bringing the statblock up to date', () => {
  const was = make(d), live = { ...firstStatblock(was), taken: 7, player: 'x', soak: 6, gear: 'A lamp', talents: [...was.talents.filter((t) => t.name !== 'Dodge 2'), { name: 'Scary', text: '' }] }
  it('keeps damage and what the GM changed by hand', () => {
    const next = refit(live, was, make({ ...d, name: 'Big Boss', raised: { BR: 2 } }))
    expect(next).toMatchObject({ name: 'Big Boss', taken: 7, player: 'x', wounds: 16, soak: 7, gear: 'A lamp', chars: { BR: 4 } })
    expect(next.talents.map((t) => t.name)).toEqual(['Adversary 2', 'Force Rating 1', 'Dark Side Force User', 'Scary'])
  })
  it('takes new ranks and drops what was given back', () => {
    const plain = firstStatblock(was)
    expect(refit(plain, was, make({ ...d, ranks: {}, talents: d.talents.slice(0, 2) }))).toMatchObject({ skills: {}, talents: [{ name: 'Adversary 2' }, { name: 'Force Rating 1' }, { name: 'Dark Side Force User' }, { name: 'Dodge 1' }] })
  })
  it('adds Force upgrades to those picked on the statblock', () => {
    const a = { ...was, powers: [{ key: 'MOVE', bought: [0] }] }, b = { ...was, powers: [{ key: 'MOVE', bought: [0, 1] }] }
    expect(refit({ ...firstStatblock(a), powers: [{ key: 'MOVE', bought: [0, 4] }, { key: 'BIND', bought: [0] }] }, a, b).powers).toEqual([{ key: 'MOVE', bought: [0, 1, 4] }, { key: 'BIND', bought: [0] }])
  })
})
