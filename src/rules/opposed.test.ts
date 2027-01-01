import { describe, expect, it } from 'vitest'
import type { SkillInfo } from './character'
import { newNpc } from './npc'
import { known, opponents, oppose, resisting } from './opposed'
import { qualities, triggers, UNARMED, withUnarmed } from './qualities'

const skills = { DISC: { name: 'Discipline', char: 'WIL', group: 'General' }, COOL: { name: 'Cool', char: 'PR', group: 'General' } } as Record<string, SkillInfo>
const boss = newNpc(undefined, { name: 'Boss', kind: 'rival', wounds: 12, skills: { DISC: 2 }, chars: { BR: 2, AG: 2, INT: 2, CUN: 2, WIL: 3, PR: 2 } })

describe('opposed checks', () => {
  it('turns the other side\'s pool against whoever is rolling', () => {
    expect(oppose(['y', 'g', 'y', 'b', 'x'])).toBe('rrp')
    const list = opponents({ a: boss }, {}, {}, {}, skills)
    expect(resisting(list.a, 'DISC')).toEqual(['r', 'r', 'p'])
    expect(resisting(list.a, 'COOL')).toEqual(['p', 'p'])
  })
  it('never shares an NPC players have not met', () => {
    const list = opponents({ a: boss, b: { ...boss, name: 'Guide', shared: true } }, {}, {}, {}, skills)
    expect(list.a.hidden).toBe(true)
    expect(Object.keys(known(list))).toEqual(['b'])
    expect(known(opponents({ a: boss }, {}, {}, { a: 'Masked figure' }, skills)).a.name).toBe('Masked figure')
    expect(opponents({ a: { ...boss, taken: 99 } }, {}, {}, {}, skills)).toEqual({})
  })
})

describe('fighting unarmed', () => {
  it('is there for everyone, once', () => {
    expect(withUnarmed([])).toEqual([UNARMED])
    expect(withUnarmed([{ ...UNARMED, name: 'Armored fists' }])).toHaveLength(1)
    expect(qualities(UNARMED.qualities)).toMatchObject({ canStun: true, stunOnly: false })
    expect(triggers(UNARMED.qualities).map((t) => t.kind)).toEqual(['disoriented', 'prone'])
  })
})
