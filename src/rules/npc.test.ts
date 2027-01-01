import { describe, expect, it } from 'vitest'
import type { SkillInfo } from './character'
import { handout, HEALED, hurt, isHidden, isHurt, maxWounds, newNpc, npcDice, npcRank, standing, type Npc, seenAs } from './npc'

const skills: Record<string, SkillInfo> = { RH: { name: 'Ranged (Heavy)', char: 'AG', group: 'Combat' }, COOL: { name: 'Cool', char: 'PR', group: 'General' } }
const squad: Npc = newNpc(undefined, { kind: 'minion', count: 4, wounds: 5, skills: { RH: 0 }, chars: { BR: 3, AG: 3, INT: 2, CUN: 2, WIL: 3, PR: 1 } })
const rival: Npc = newNpc(undefined, { kind: 'rival', wounds: 14, skills: { RH: 2 } })
const nemesis: Npc = newNpc(undefined, { kind: 'nemesis', wounds: 14, strain: 12 })

describe('minion groups', () => {
  it('drops one each time wounds pass another threshold', () => {
    expect([0, 5, 6, 10, 11, 16, 20, 21].map((taken) => standing({ ...squad, taken }))).toEqual([4, 4, 3, 3, 2, 1, 1, 0])
    expect(maxWounds(squad)).toBe(20)
  })
  it('has a rank one below its size, only in its group skills, and at most 5', () => {
    expect(npcRank(squad, 'RH')).toBe(3)
    expect(npcRank(squad, 'COOL')).toBe(0)
    expect(npcRank({ ...squad, count: 9 }, 'RH')).toBe(5)
    expect(npcRank({ ...squad, count: 1 }, 'RH')).toBe(0)
  })
  it('rolls fewer yellow dice as it loses people', () => {
    expect(npcDice(squad, 'RH', skills).join('')).toBe('yyy')
    expect(npcDice({ ...squad, taken: 11 }, 'RH', skills).join('')).toBe('ygg')
  })
})

describe('joining another fight', () => {
  it('notices wounds, strain and open injuries, but not healed ones', () => {
    const crit = { name: 'Winded', roll: 20, effect: '', severity: 1 } as unknown as NonNullable<Npc['crits']>[number]
    expect([rival, { ...rival, crits: [{ ...crit, healed: true }] }].map(isHurt)).toEqual([false, false])
    expect([{ ...squad, taken: 1 }, { ...nemesis, strainTaken: 1 }, { ...rival, crits: [crit] }].map(isHurt)).toEqual([true, true, true])
  })
  it('gets a downed NPC back on its feet', () => {
    const down = { ...rival, taken: 15 }
    expect(standing(down)).toBe(0)
    expect(standing({ ...down, ...HEALED })).toBe(1)
    expect(isHurt({ ...down, ...HEALED })).toBe(false)
  })
})

describe('taking damage', () => {
  it('counts strain as wounds for minions and rivals, but not nemeses', () => {
    expect(hurt(rival, 3, 2).taken).toBe(5)
    expect(hurt(squad, 0, 2).taken).toBe(2)
    expect([hurt(nemesis, 3, 2).taken, hurt(nemesis, 3, 2).strainTaken]).toEqual([3, 2])
  })
  it('stops a minion group at the last one down, so healing starts from there', () => {
    expect(hurt(squad, 99).taken).toBe(21)
    expect(standing(hurt(hurt(squad, 99), -1))).toBe(1)
  })
  it('drops a rival past its threshold, and a nemesis on wounds or strain', () => {
    expect([standing(hurt(rival, 14)), standing(hurt(rival, 15))]).toEqual([1, 0])
    expect([standing(hurt(nemesis, 0, 12)), standing(hurt(nemesis, 0, 13))]).toEqual([1, 0])
  })
  it('never heals below zero', () => {
    expect(hurt(rival, -5).taken).toBe(0)
  })
})

describe('new statblocks', () => {
  it('hands out a fresh copy, unhurt and unshared', () => {
    const copy = handout({ ...squad, taken: 8, shared: true, crewId: 'X-1' }, 'p@example.com', 'Pat')
    expect([copy.player, copy.temp, copy.taken, copy.shared, copy.crewId, copy.count]).toEqual(['p@example.com', true, 0, false, '', 4])
  })
  it('copies a template rather than sharing it', () => {
    const copy = newNpc(rival, { name: 'Copy' })
    copy.chars.BR = 6
    expect(rival.chars.BR).toBe(2)
  })
})

describe('hidden NPCs', () => {
  it('counts an NPC as hidden until it is shared or lent to a player', () => {
    expect(isHidden(newNpc(undefined, { name: 'Spy' }))).toBe(true)
    expect(isHidden(newNpc(undefined, { name: 'Spy', shared: true }))).toBe(false)
    expect(isHidden(newNpc(undefined, { name: 'Trooper', player: 'gunner@test.example' }))).toBe(false)
  })
  it('sorts everyone into those players can see and those they cannot', () => {
    const list = [newNpc(undefined, { name: 'Spy' }), newNpc(undefined, { name: 'Guide', shared: true }), newNpc(undefined, { name: 'Trooper', player: 'gunner@test.example' })]
    expect((['all', 'seen', 'hidden'] as const).map((want) => list.filter((n) => seenAs(n, want)).map((n) => n.name))).toEqual([['Spy', 'Guide', 'Trooper'], ['Guide', 'Trooper'], ['Spy']])
  })
})
