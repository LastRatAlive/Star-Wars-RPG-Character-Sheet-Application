import { describe, expect, it } from 'vitest'
import { add, drop, earlier, fightId, finish, goLive, inOrder, lurking, NO_SCENES, prune, publicView, put, readyShip, rename, sceneIn, sceneOf, type Scenes } from './scenes'

const two = (): Scenes => add(add(NO_SCENES, 'a', 'Dinner', ['ann', 'bo']), 'b', 'Dock', ['ann', 'bo'])
const where = (s: Scenes, key: string) => sceneOf(s.list, key)

describe('scenes', () => {
  it('start with the party in them, out of sight and in order', () => {
    const s = two()
    expect(inOrder(s.list).map(([, x]) => x.name)).toEqual(['Dinner', 'Dock'])
    expect(Object.keys(s.list.b.cast)).toEqual(['character:ann', 'character:bo'])
    expect(publicView(s)).toEqual({ on: '', list: {}, seen: {} })
    expect(where(s, 'character:ann')).toBeUndefined()
  })
  it('never tell players about scenes to come, or anyone hiding', () => {
    let s = put(put(goLive(two(), 'a'), 'a', 'npc:spy', { name: 'Secret spy', hidden: true }), 'a', 'npc:host', { name: 'The host' })
    s = put(rename(s, 'b', 'Ambush'), 'b', 'npc:boss', { name: 'Big boss' })
    const v = publicView(s)
    expect(v).toEqual({ on: 'a', list: { a: { name: 'Dinner', order: 1, cast: { 'character:ann': '', 'character:bo': '', 'npc:host': 'The host' } } }, seen: { host: 'The host' } })
    for (const secret of ['spy', 'Secret', 'Ambush', 'boss', 'hidden']) expect(JSON.stringify(v)).not.toContain(secret)
    expect(lurking(s)).toEqual(['spy'])
    expect([where(s, 'npc:spy'), sceneOf(v.list, 'npc:spy')]).toEqual(['a', undefined])
  })
  it('keep enemy ships being prepared from players', () => {
    const s = readyShip(goLive(two(), 'a'), 'a', 'k', { ship: 'raider', name: 'Unknown raider' })
    expect(s.list.a.ships).toEqual({ k: { ship: 'raider', name: 'Unknown raider' } })
    expect(JSON.stringify(publicView(s))).not.toContain('raider')
    expect(readyShip(s, 'a', 'k', null).list.a.ships).toEqual({})
  })
  it('have each person in one scene in play at a time', () => {
    let s = goLive(goLive(two(), 'a'), 'b')
    expect([s.on, where(s, 'character:ann'), Object.keys(s.list.a.cast)]).toEqual(['b', 'b', []])
    s = put(s, 'a', 'character:ann', { name: '' })
    expect([where(s, 'character:ann'), where(s, 'character:bo'), s.on]).toEqual(['a', 'b', 'b'])
    expect(where(put(s, 'a', 'character:ann', null), 'character:ann')).toBeUndefined()
  })
  it("plan someone into a later scene without moving them now", () => {
    const s = put(goLive(two(), 'a'), 'b', 'character:ann', { name: '' })
    expect(where(s, 'character:ann')).toBe('a')
  })
  it("don't pull anyone out of a fight, and going back to one moves nobody", () => {
    const s = goLive(goLive(two(), 'a'), 'b', ['character:ann'])
    expect([where(s, 'character:ann'), where(s, 'character:bo')]).toEqual(['a', 'b'])
    const back = goLive(s, 'a')
    expect([back.on, where(back, 'character:bo')]).toEqual(['a', 'b'])
  })
  it('can be finished, deleted and moved up', () => {
    const s = goLive(two(), 'a')
    expect(publicView(finish(s, 'a'))).toEqual({ on: '', list: {}, seen: {} })
    expect([Object.keys(drop(s, 'a').list), drop(s, 'a').on, drop(s, 'b').on]).toEqual([['b'], '', 'a'])
    expect(inOrder(earlier(s, 'b').list).map(([id]) => id)).toEqual(['b', 'a'])
    expect(earlier(s, 'a')).toBe(s)
  })
  it('lose people who no longer exist', () => {
    expect(prune(two(), () => true)).toBeNull()
    expect(Object.keys(prune(two(), (k) => k !== 'character:bo')!.list.a.cast)).toEqual(['character:ann'])
  })
  it('can be found from their fight', () => expect(sceneIn(fightId('a', 'x1'))).toBe('a'))
})
