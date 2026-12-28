import { npcDurable } from './encounter'
import { describe, expect, it } from 'vitest'
import type { CritRow } from './crits'
import { against, oneHanded, pairAgainst, pairBands, pairDice, pay, bandsFor, condition, critTriggers, currentSlot, type Encounter, foeFrom, fromKey, stillToAct, type Hit, hitNpc, hitPc, newEncounter, nextEncounterRound, pastRange, slots, takeBack, upgradeDifficulty, personFor, turnKey } from './encounter'
import { burden, edge, edgeText, heldDefense, qualities } from './qualities'
import { newNpc, type Npc, type NpcKind, standing } from './npc'
import { tally } from './roller'

const npc = (kind: NpcKind, over: Partial<Npc> = {}) => ({ ...newNpc(), kind, name: 'X', soak: 3, wounds: 10, strain: 10, count: 1, ...over }) as Npc
const hit = (over: Partial<Hit> = {}): Hit => ({ encounter: 'e', by: '', player: '', attacker: 'A', weapon: 'W', kind: 'foe', target: 't', damage: 8, pierce: 0, stun: false, crit: null, ...over })
const rows: CritRow[] = [{ from: 1, to: 50, name: 'Low', text: '', severity: 1, strain: 1 }, { from: 51, to: 999, name: 'High', text: '', severity: 2 }]
const foe = (s: number, a: number, down = false) => ({ name: 'F', state: '', down, melee: 0, ranged: 0, adversary: 0, init: { s, a } })

describe('turns', () => {
  const e: Encounter = { ...newEncounter('e', { f1: foe(2, 1), f2: foe(3, 0), f3: { ...foe(0, 0), init: undefined } }), init: { Ann: { who: 'Ann', s: 2, a: 1 }, Bo: { who: 'Bo', s: 0, a: 4 } } }
  it('sorts by successes, then advantage, with players first on a tie', () => expect(slots(e).map((s) => s.id)).toEqual(['f2', 'Ann', 'f1', 'Bo']))
  it('moves on as turns end, and lets anyone use a player slot', () => {
    const later = { ...e, foeTurns: { f2: true }, turns: { Ann: { who: 'Bo', done: false } } }
    expect([currentSlot(later)?.id, currentSlot(later)?.who]).toEqual(['Ann', 'Bo'])
    expect(currentSlot({ ...later, turns: { Ann: { who: 'Bo', done: true } } })?.id).toBe('f1')
  })
  it('passes over an enemy who is down', () => expect(currentSlot({ ...e, foes: { ...e.foes, f2: foe(3, 0, true) } })?.id).toBe('Ann'))
  it('starts a new round with the same order', () => {
    const next: Encounter = { ...{ ...e, turns: { Ann: { who: 'Ann', done: true } } }, ...nextEncounterRound(e) }
    expect([next.round, currentSlot(next)?.id]).toEqual([2, 'f2'])
  })
})

describe('building an attack', () => {
  it('sets difficulty by range and weapon', () => {
    const none = { melee: 1, ranged: 2, adversary: 0 }
    const dice = (skill: string, band: 'Engaged' | 'Short' | 'Long', q = '') => against({ skill, qualities: q }, band, none).join('')
    expect([dice('RANGLT', 'Short'), dice('RANGLT', 'Engaged'), dice('RANGHVY', 'Engaged'), dice('RANGHVY', 'Short'), dice('GUNN', 'Short'), dice('GUNN', 'Long'), dice('MELEE', 'Engaged')]).toEqual(['pss', 'ppss', 'pppss', 'pss', 'pss', 'pppss', 'pps'])
    expect(dice('RANGLT', 'Short', 'Accurate 1, Pierce 2')).toBe('pssb')
    expect(dice('RANGLT', 'Short', 'Inaccurate 1')).toBe('psss')
  })
  it('knows which ranges a weapon can be used at, and which are past its own', () => {
    expect(bandsFor({ skill: 'MELEE' })).toEqual(['Engaged'])
    expect(bandsFor({ skill: 'GUNN' })).toEqual(['Short', 'Medium', 'Long', 'Extreme'])
    expect([pastRange({ range: 'Medium' }, 'Medium'), pastRange({ range: 'Medium' }, 'Long'), pastRange({ range: '' }, 'Long')]).toEqual([false, true, false])
  })
  it('upgrades difficulty for Adversary', () => expect([upgradeDifficulty(2, 1), upgradeDifficulty(1, 2), upgradeDifficulty(1, 3)].map((d) => d.join(''))).toEqual(['pr', 'pr', 'rr']))
  it('reads weapon qualities', () => {
    expect(qualities('Pierce 2, Vicious 3, Stun Setting')).toMatchObject({ pierce: 2, vicious: 3, canStun: true, stunOnly: false, accurate: 0 })
    expect(qualities('Breach 1, Linked 1, Stun Damage')).toMatchObject({ pierce: 10, linked: 1, auto: false, stunOnly: true })
    expect(['Auto-fire', 'Autofire, Pierce 1', 'Auto-Fire (Only)', 'Linked 2'].map((x) => { const q = qualities(x); return [q.auto, q.autoOnly, q.linked] })).toEqual([[true, false, 0], [true, false, 0], [true, true, 0], [false, false, 2]])
  })
  it('reads Blast, and tells it from a blaster', () => {
    expect(['Blast 6, Stun Damage', 'Blast 0', 'Blast -', 'Blaster', 'Blast 10'].map((x) => qualities(x).blast)).toEqual([6, 0, 0, 0, 10])
  })
  it('makes a combined check with two weapons', () => {
    const none = { melee: 1, ranged: 2, adversary: 0 }, w = (skill: string, q = '') => ({ skill, qualities: q })
    expect(pairAgainst(w('RANGLT'), w('RANGLT'), 'Short', none).join('')).toBe('ppss')
    expect(pairAgainst(w('RANGLT'), w('MELEE'), 'Engaged', none).join('')).toBe('ppppss')
    expect(pairAgainst(w('RANGLT', 'Accurate 1'), w('RANGLT', 'Accurate 1'), 'Medium', { ...none, adversary: 1 }).join('')).toBe('pprssbb')
    expect([against(w('RANGHVY'), 'Medium', { ...none, adversary: 1 }, 1), pairAgainst(w('RANGLT'), w('RANGLT'), 'Short', none, 1)].map((d) => d.join(''))).toEqual(['pprss', 'pppss'])
    expect([pairBands(w('RANGLT'), w('MELEE')), pairBands(w('MELEE'), w('RANGLT')), pairBands(w('RANGLT'), w('RANGLT')).length]).toEqual([['Engaged'], ['Engaged'], 5])
    expect(['RANGLT', 'MELEE', 'RANGHVY', 'GUNN'].map(oneHanded)).toEqual([true, true, false, false])
  })
  it('is harder with a weapon too heavy or awkward for them', () => {
    const chars = { BR: 2, AG: 3, INT: 1, CUN: 1, WIL: 1, PR: 1 }, none = { melee: 0, ranged: 0, adversary: 0 }
    expect(['Cumbersome 4', 'Cumbersome 2', 'Unwieldy 4, Cumbersome 3', ''].map((q) => burden({ qualities: q }, chars))).toEqual([2, 0, 2, 0])
    const a = { skill: 'RANGLT', qualities: '' }, b = { skill: 'MELEE', qualities: '' }
    expect([pairAgainst(a, b, 'Engaged', none, 0, [0, 1]), pairAgainst(a, a, 'Short', none, 1, [2, 0])].map((d) => d.join(''))).toEqual(['ppppp', 'ppppp'])
  })
  it('reads the edge of a fine or shoddy weapon', () => {
    expect(['Superior', 'Stun setting, Inferior 1', 'Pierce 1'].map(edge)).toEqual([1, -1, 0])
    expect([edgeText(1), edgeText(-1), edgeText(0)]).toEqual([' (+1 advantage, Superior)', ' (+1 threat, Inferior)', ''])
  })
  it('counts only shields in hand', () => {
    const shield = { qualities: 'Cumbersome 3, Defensive 2, Deflection 2' }
    expect([heldDefense([shield]), heldDefense([{ ...shield, held: true }, { qualities: 'Defensive 1', held: true }])]).toEqual([{ melee: 0, ranged: 0 }, { melee: 3, ranged: 2 }])
  })
  it('uses the lower skill and the lower characteristic', () => {
    const chars = { BR: 4, AG: 2, INT: 1, CUN: 1, WIL: 1, PR: 1 }, ranks: Record<string, number> = { MELEE: 1, RANGLT: 3 }
    const skills = { MELEE: { name: '', char: 'BR' as const, group: 'Combat' as const }, RANGLT: { name: '', char: 'AG' as const, group: 'Combat' as const } }
    expect(pairDice(chars, (k) => ranks[k], skills, 'MELEE', 'RANGLT').join('')).toBe('yg')
    expect(pairDice(chars, (k) => ranks[k], skills, 'MELEE', 'NOPE')).toEqual([])
  })
  it('pays with advantage before a triumph', () => {
    expect([pay({ advantage: 3, triumph: 1 }, 2), pay({ advantage: 1, triumph: 1 }, 2), pay({ advantage: 1, triumph: 0 }, 2), pay({ advantage: 2, triumph: 1 }, 3, false)])
      .toEqual([{ advantage: 1, triumph: 1 }, { advantage: 1, triumph: 0 }, null, null])
  })
  it('counts critical triggers from advantage and triumphs, only on a hit', () => {
    const r = (...faces: string[]) => tally(faces.map((face) => ({ die: 'y' as const, face })))
    expect([critTriggers(r('S', 'AA'), 2), critTriggers(r('S', 'A'), 2), critTriggers(r('AA'), 2), critTriggers(r('R', 'AA', 'AA'), 2), critTriggers(r('S', 'AA'), null)]).toEqual([1, 0, 0, 3, 0])
  })
})

describe('applying a hit', () => {
  it('takes off soak, less Pierce', () => {
    expect(hitNpc(npc('rival'), hit(), rows).npc.taken).toBe(5)
    expect(hitNpc(npc('rival'), hit({ pierce: 2 }), rows).npc.taken).toBe(7)
    expect(hitNpc(npc('rival'), hit({ pierce: 9 }), rows).npc.taken).toBe(8)
  })
  it('gives no critical when nothing gets past soak', () => {
    const o = hitNpc(npc('rival'), hit({ damage: 3, crit: { roll: 40, bonus: 0 } }), rows)
    expect([o.npc.taken, o.npc.crits?.length, o.change.injury]).toEqual([0, 0, null])
  })
  it('adds the critical, counting earlier ones and the bonus', () => {
    const o = hitNpc(npc('nemesis', { crits: [{ name: 'Old', effect: '' }] }), hit({ crit: { roll: 35, bonus: 10 } }), rows)
    expect([o.npc.crits?.map((c) => c.name), o.npc.crits?.[1].roll]).toEqual([['Old', 'High'], 55])
    expect(o.text).toContain('35 +20 = 55')
  })
  it('takes out one more minion on a critical', () => {
    const group = npc('minion', { wounds: 5, count: 4 })
    expect(standing(hitNpc(group, hit(), rows).npc)).toBe(4)
    expect(standing(hitNpc(group, hit({ crit: { roll: 5, bonus: 0 } }), rows).npc)).toBe(3)
  })
  it('gives stun damage as strain only to those who track it', () => {
    expect(hitNpc(npc('nemesis'), hit({ stun: true }), rows).change).toMatchObject({ wounds: 0, strain: 5 })
    expect(hitNpc(npc('rival'), hit({ stun: true }), rows).change).toMatchObject({ wounds: 5, strain: 0 })
  })
  it('hurts a player character, and takes back exactly that much', () => {
    const before = { wounds: 2, strain: 1, crits: [] }
    const o = hitPc(before, hit({ crit: { roll: 40, bonus: 0 } }), 4, 1, rows)
    expect([o.body.wounds, o.body.strain, o.body.crits[0].roll]).toEqual([6, 2, 30])
    expect(takeBack(o.body, o.change)).toEqual(before)
    expect(takeBack({ ...o.body, wounds: 9 }, o.change).wounds).toBe(5)
  })
  it('takes back a minion hit even at the cap', () => {
    const group = npc('minion', { wounds: 5, count: 1, taken: 4 })
    const o = hitNpc(group, hit({ damage: 30 }), rows)
    expect(takeBack({ wounds: o.npc.taken, strain: 0, crits: [] }, o.change).wounds).toBe(4)
  })
})

describe('whose turn it is', () => {
  it('knows when the turn has moved on', () => {
    const e = { ...newEncounter('e', { f: foe(2, 0), g: foe(1, 0) }) }
    expect(turnKey(e)).toBe(turnKey({ ...e, init: { late: { who: 'Zed', s: 0, a: 0 } } }))
    expect(turnKey(e)).not.toBe(turnKey({ ...e, foeTurns: { f: true } }))
    expect(turnKey(e)).not.toBe(turnKey({ ...e, round: 2 }))
  })
  it('finds the character or lent NPC behind a name', () => {
    const bios = { a: { name: 'Ada' } }, npcs = { x: { name: 'Guard', player: '' }, y: { name: 'Guard', player: 'p@test.example' } }
    expect(personFor('Ada', bios, npcs)).toEqual({ kind: 'character', id: 'a' })
    expect(personFor('Guard', bios, npcs)).toEqual({ kind: 'npc', id: 'y' })
    expect(personFor('Skipped', bios, npcs)).toBeNull()
  })
})

describe('what players see', () => {
  it('describes enemies without numbers', () => {
    expect([condition(npc('rival')), condition(npc('rival', { taken: 5 })), condition(npc('rival', { taken: 6 })), condition(npc('rival', { taken: 11 })), condition(npc('minion', { count: 3, taken: 11 }))]).toEqual(['unhurt', 'hurt', 'badly hurt', 'down', '2 of 3 standing'])
  })
  it('keeps soak and wounds out, and an alias in', () => {
    const f = foeFrom(npc('rival', { talents: [{ name: 'Adversary 2', text: '' }] }), { ...foe(1, 1), name: 'Masked man' })
    expect(f).toEqual({ name: 'Masked man', state: 'unhurt', down: false, melee: 0, ranged: 0, adversary: 2, init: { s: 1, a: 1 } })
  })
  it('adds the dice for cover and guarded stance', () => {
    const e = newEncounter('f', {}), n = npc('rival', { stance: { fight: 'f', cover: 2, guard: 1 } })
    expect([foeFrom(n, undefined, e, 'x'), foeFrom(n)].map((f) => [f.melee, f.ranged])).toEqual([[1, 2], [0, 0]])
  })
})

describe('a player running several', () => {
  const s = (n: number, who: string) => ({ s: n, a: 0, who }), down = { name: '', state: '', down: true, melee: 0, ranged: 0, adversary: 0 }
  const e = (over: Partial<Encounter> = {}): Encounter => ({ ...newEncounter('f', {}), init: { 'character:ada': s(3, 'Ada'), 'npc:t1': s(2, 'Troopers'), 'npc:t2': s(1, 'Troopers') }, ...over })
  const open = (x: Encounter) => slots(x).filter((y) => !y.done && !y.skip).map((y) => y.id)
  it('gives each a turn, even under the same name', () => {
    expect(open(e())).toHaveLength(3)
    expect(stillToAct(e({ turns: { 'character:ada': { who: 'Troopers', key: 'npc:t1', done: true } } })).map((x) => x.key)).toEqual(['character:ada', 'npc:t2'])
  })
  it('passes over one slot when a group goes down before its turn', () => {
    const allies = { t1: down }
    expect(open(e({ allies }))).toEqual(['character:ada', 'npc:t2'])
    // Ada used the group's slot, so the last free one goes instead.
    expect(open(e({ allies, turns: { 'npc:t1': { who: 'Ada', key: 'character:ada', done: true } } }))).toEqual(['character:ada'])
    // It had already gone, so nothing is spare.
    expect(open(e({ allies, turns: { 'npc:t1': { who: 'Troopers', key: 'npc:t1', done: true } } }))).toEqual(['character:ada', 'npc:t2'])
  })
  it('reads who a slot belongs to', () => expect([fromKey('npc:t1'), fromKey('Ada'), fromKey(undefined)]).toEqual([{ kind: 'npc', id: 't1' }, null, null]))
})

it('reads Durable off a statblock', () => {
  expect([npcDurable([{ name: 'Durable 3' }]), npcDurable([{ name: 'Adversary 4' }]), npcDurable()]).toEqual([3, 0, 0])
})
