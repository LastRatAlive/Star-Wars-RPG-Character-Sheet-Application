// Every change to the scenes. The GM's record and the one players read are always saved together.
import { collection, deleteField, doc, FieldPath, runTransaction, type Transaction } from 'firebase/firestore'
import { at } from './campaign'
import { db } from './firebase'
import { clearPassed } from './passActions'
import { type Encounter, foeFrom } from './rules/encounter'
import { HEALED, isHidden, type Npc } from './rules/npc'
import { add, drop, earlier, finish, goLive, lurking, NO_SCENES, prune, publicView, put, type Ready, readyShip, rename, type Scenes, sceneOf } from './rules/scenes'
import { disembark, reboard, type ShipRound } from './rules/shipRound'

const gmRef = () => doc(db, at('gm/scenes'))
const liveRef = () => doc(db, at('scenes/live'))
const battleRef = () => doc(db, at('combat/ship'))
const fightRef = (scene: string) => doc(db, at(`combat/${scene}`))

// One at a time and in order, so quick taps can't overtake each other.
let last: Promise<unknown> = Promise.resolve()
const inTurn = <T>(fn: () => Promise<T>): Promise<T> => { const next = last.then(fn, fn); last = next.catch(() => {}); return next }
const change = (fn: (s: Scenes, tx: Transaction) => Scenes | null | Promise<Scenes | null>) => inTurn(() => runTransaction(db, async (tx) => {
  const s = ((await tx.get(gmRef())).data() as Scenes | undefined) ?? NO_SCENES, next = await fn(s, tx)
  if (!next || next === s) return
  tx.set(gmRef(), next)
  tx.set(liveRef(), publicView(next))
}))
async function fights(tx: Transaction, s: Scenes) {
  const live = Object.keys(s.list).filter((id) => s.list[id].live)
  const got = await Promise.all(live.map((id) => tx.get(fightRef(id))))
  return Object.fromEntries(got.flatMap((d, i) => (d.exists() ? [[live[i], d.data() as Encounter]] : [])))
}
const battle = async (tx: Transaction) => (await tx.get(battleRef())).data() as ShipRound | undefined
// A ship battle knows people by name.
const namesOf = (tx: Transaction, keys: string[]) => Promise.all(keys.map(async (k) => (await tx.get(doc(db, at(k.replace(/^character:/, 'characters/').replace(/^npc:/, 'npcs/'))))).get('name') as string | undefined ?? ''))
// Takes someone out of a fight's turn order and its list of enemies.
function leave(tx: Transaction, scene: string, e: Encounter | undefined, key: string) {
  if (!e) return
  const id = key.replace(/^npc:/, '')
  if (e.foes[id]) tx.update(fightRef(scene), new FieldPath('foes', id), deleteField(), new FieldPath('foeTurns', id), deleteField())
  else if (e.init[key]) tx.update(fightRef(scene), new FieldPath('init', key), deleteField(), new FieldPath('turns', key), deleteField(), new FieldPath('allies', id), deleteField())
}

export async function newScene(name: string, characters: string[]) {
  const id = doc(collection(db, at('scenes'))).id
  await change((s) => add(s, id, name, characters))
  return id
}
export const renameScene = (id: string, name: string) => change((s) => rename(s, id, name))
export const moveUp = (id: string) => change((s) => earlier(s, id))
export const putOnTable = (id: string) => change(async (s, tx) => {
  const on = await fights(tx, s)
  const r = await battle(tx), crew = r?.scene && r.scene !== id ? Object.keys(s.list[r.scene]?.cast ?? {}) : [], names = await namesOf(tx, crew)
  const officers = crew.filter((_, i) => Object.entries(r!.init).some(([k, o]) => o.who === names[i] && !r!.gone?.includes(k)))
  return goLive(s, id, [...officers, ...Object.keys(on).filter((x) => x !== id).flatMap((x) => Object.keys(s.list[x].cast).filter((k) => on[x].init[k] || on[x].foes[k.replace(/^npc:/, '')]))])
})
const notFighting = async (tx: Transaction, id: string) => { if ((await battle(tx))?.scene === id || (await tx.get(fightRef(id))).exists()) throw new Error('End the fight in this scene first') }
export const finishScene = (id: string) => change(async (s, tx) => { await notFighting(tx, id); return finish(s, id) }).then(() => clearPassed(id, true))
export const deleteScene = (id: string) => change(async (s, tx) => { await notFighting(tx, id); return drop(s, id) }).then(() => clearPassed(id, true))
export const prepareShip = (id: string, key: string, r: Ready | null) => change((s) => readyShip(s, id, key, r))
export const pruneScenes = (exists: (key: string) => boolean) => change((s) => prune(s, exists))

// Moves people in or out of a scene, or between hidden and in view. An enemy coming into view
// during a fight joins it, and anyone leaving gives up their turn.
export type Where = 'shown' | 'hidden' | 'out'
export const place = (id: string, keys: string[], where: Where, npc?: Npc, name = npc?.name ?? '', heal = false) => change(async (s, tx) => {
  const on = await fights(tx, s), n = npc && heal ? { ...npc, ...HEALED } : npc
  const r = await battle(tx), names = r?.scene ? await namesOf(tx, keys) : []
  if (r?.scene && s.list[r.scene]) {
    const aboard = s.list[r.scene].cast, leaving = r.scene === id ? where !== 'shown' : where !== 'out' && s.list[id].live
    const to = leaving ? disembark(r, names.filter((_, i) => keys[i] in aboard)) : r.scene === id ? reboard(r, names) : null
    if (to) tx.update(battleRef(), to)
  }
  let next = s
  for (const key of keys) {
    for (const x of Object.keys(on)) if (x !== id ? where !== 'out' && s.list[id].live && key in s.list[x].cast : where !== 'shown') leave(tx, x, on[x], key)
    next = put(next, id, key, where === 'out' ? null : { name, ...(where === 'hidden' && { hidden: true as const }) })
  }
  const foe = keys[0]?.replace(/^npc:/, '') ?? ''
  if (heal && npc) tx.update(doc(db, at(`npcs/${foe}`)), HEALED)
  if (n && !n.player && where === 'shown' && on[id] && s.list[id].live) {
    if (!on[id].foes[foe]) tx.update(fightRef(id), new FieldPath('foes', foe), { ...foeFrom(n), name })
  }
  return next
})

// Changes what players call someone in view, without drawing them into a fight.
export const callThem = (id: string, npc: string, name: string) => change(async (s, tx) => {
  const e = (await tx.get(fightRef(id))).data() as Encounter | undefined, was = s.list[id].cast[`npc:${npc}`]
  if (!was) return null
  if (e?.foes[npc]) tx.update(fightRef(id), new FieldPath('foes', npc, 'name'), name)
  return put(s, id, `npc:${npc}`, { ...was, name })
})

// For the GM's app, in the middle of something else: the names players know NPCs in view by, who
// they don't know is there, and the fight someone is in.
export async function lookAround(tx: Transaction) {
  const s = ((await tx.get(gmRef())).data() as Scenes | undefined) ?? NO_SCENES, { seen } = publicView(s), hiding = lurking(s)
  return { seen, unseen: (id: string, n: Npc) => hiding.includes(id) || (isHidden(n) && !(id in seen)),
    fightOf: async (key: string) => { const x = sceneOf(s.list, key); return x ? (await tx.get(fightRef(x))).data() as Encounter | undefined : undefined } }
}
