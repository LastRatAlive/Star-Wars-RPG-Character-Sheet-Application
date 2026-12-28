import { describe, expect, it } from 'vitest'
import { aimDice, coverNow, defenseNow, guardedNow, hasGone } from './stance'

const fight = (round: number, done: string[] = [], foes: string[] = []) => ({ id: 'f', round, turns: Object.fromEntries(done.map((who, i) => [`p${i}`, { who, done: true }])), foeTurns: Object.fromEntries(foes.map((x) => [x, true])) })
const base = { melee: 1, ranged: 1 }

describe('stances', () => {
  it('uses the better of cover and other ranged defense', () => {
    expect([1, 2].map((cover) => defenseNow(base, { fight: 'f', cover }, fight(1), 'Ada').ranged)).toEqual([1, 2])
    expect(defenseNow({ melee: 0, ranged: 0 }, { fight: 'f', cover: 1 }, fight(9), 'Ada')).toEqual({ melee: 0, ranged: 1 })
  })
  it('adds a shield to cover', () => expect([0, 1, 3].map((cover) => defenseNow({ melee: 0, ranged: 3, held: 2 }, { fight: 'f', cover }, fight(1), 'Ada').ranged)).toEqual([3, 3, 5]))
  it('keeps guarded stance until the end of the next turn', () => {
    const s = { fight: 'f', guard: 2 }
    expect([fight(2), fight(2, ['Ada']), fight(3), fight(3, ['Bo']), fight(3, ['Ada']), fight(4)].map((e) => guardedNow(s, e, 'Ada'))).toEqual([true, true, true, true, false, false])
    expect(defenseNow(base, s, fight(3), 'Ada')).toEqual({ melee: 2, ranged: 1 })
  })
  it('follows an enemy by id', () => {
    expect([hasGone(fight(3, [], ['x']), 'Guard', 'x'), hasGone(fight(3, [], ['y']), 'Guard', 'x')]).toEqual([true, false])
  })
  it('ends with the fight', () => {
    const s = { fight: 'old', cover: 2, guard: 1 }
    expect([coverNow(s, fight(1)), guardedNow(s, fight(1), 'Ada'), coverNow({ fight: 'f', cover: 2 }, null)]).toEqual([0, false, 0])
  })
  it('gives dice for aiming', () => {
    expect([aimDice(0, true), aimDice(1, false), aimDice(2, false), aimDice(1, true), aimDice(2, true)].map((d) => d.join(''))).toEqual(['', 'b', 'bb', 'ss', 's'])
  })
})
