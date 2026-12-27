// Every change a ship fight makes to the database.
import { collection, deleteDoc, deleteField, doc, FieldPath, getDoc, getDocs, runTransaction, serverTimestamp, updateDoc, writeBatch, type Timestamp } from 'firebase/firestore'
import { advanceRound, beginCombat, finishCombat, log } from './actions'
import { at } from './campaign'
import { db } from './firebase'
import type { Ship, StationId } from './model'
import type { Score } from './rules/encounter'
import { applyDue, canOrder, type Done, doneText, type Due, type Effect, enemyShip, newShipRound, nextShipRound, type Order, type ShipRound, undoDue, usedBy } from './rules/shipRound'

export const newId = () => Math.random().toString(36).slice(2, 10)
const roundRef = () => doc(db, at('combat/ship'))
const shipRef = () => doc(db, at('ship/state'))
const change = (fn: (r: ShipRound) => Partial<ShipRound>) => runTransaction(db, async (tx) => {
  const snap = await tx.get(roundRef())
  if (!snap.exists()) throw new Error('The ship fight is over')
  tx.update(roundRef(), fn(snap.data() as ShipRound))
})

// The ship's own round number, power tokens and team flags move along with the fight.
export async function startShip(who: string) {
  const old = await getDocs(collection(db, at('gm/shipChanges/list')))
  const batch = writeBatch(db)
  old.forEach((d) => batch.delete(d.ref))
  batch.set(roundRef(), newShipRound(newId()))
  await batch.commit()
  await beginCombat(who)
}
export async function nextShip(who: string) {
  if ((await getDoc(roundRef())).exists()) await change(nextShipRound)
  await advanceRound(who)
}
export async function endShip(who: string) {
  await deleteDoc(roundRef())
  await finishCombat(who)
}

export const shipInitiative = (player: string, who: string, score: Score) => updateDoc(roundRef(), new FieldPath('init', player), { who, ...score })
export const dropShipSlot = (slot: string) => updateDoc(roundRef(), new FieldPath('init', slot), deleteField(), new FieldPath('turns', slot), deleteField())
export const addEnemyShip = (name: string, init: Score) => updateDoc(roundRef(), new FieldPath('foes', newId()), enemyShip(name, init))
export const dropEnemyShip = (id: string) => updateDoc(roundRef(), new FieldPath('foes', id), deleteField(), new FieldPath('foeTurns', id), deleteField())
export const enemyShipDone = (id: string, done: boolean) => updateDoc(roundRef(), new FieldPath('foeTurns', id), done)

// Two officers may tap at once; the first one gets the turn.
export const takeShipTurn = (slot: string, t: { who: string; by: string; station: StationId | '' }) => change((r) => {
  const taken = r.turns[slot]
  if (taken && taken.by !== t.by) throw new Error(`${taken.who} already has this turn`)
  return { turns: { ...r.turns, [slot]: { ...t, done: false, orders: taken?.orders ?? [] } } }
})
export const endShipTurn = (slot: string, done = true) => change((r) => ({ turns: { ...r.turns, [slot]: { ...(r.turns[slot] ?? { who: 'Skipped', by: '', station: '', orders: [] }), done } } }))
export const giveBackTurn = (slot: string) => change((r) => { const turns = { ...r.turns }; delete turns[slot]; return { turns } })

// Records an order and everything that follows from it in one step, so two officers can't use the
// same team or the same one-off bonus.
export const placeOrder = (slot: string, order: Order, used: string[], made: { effect: Effect | null; due: Due | null }) => change((r) => {
  const turn = r.turns[slot]
  if (!turn || turn.done) throw new Error('That turn is over')
  if (!canOrder(turn.orders, order.kind)) throw new Error('No order left for that this turn')
  if (order.kind === 'team' && order.team && usedBy(r, order.team)) throw new Error('That team has already acted this round')
  return {
    turns: { ...r.turns, [slot]: { ...turn, orders: [...turn.orders, order] } },
    effects: [...r.effects.filter((e) => !(e.next && used.includes(e.id))), ...(made.effect ? [made.effect] : [])],
    due: [...r.due, ...(made.due ? [made.due] : [])],
  }
})
// Frees the order and removes any effect it left. Repairs already made are undone from the GM's list.
export const takeBackOrder = (slot: string, id: string) => change((r) => ({
  turns: { ...r.turns, [slot]: { ...r.turns[slot], orders: r.turns[slot].orders.filter((o) => o.id !== id) } },
  effects: r.effects.filter((e) => e.order !== id), due: r.due.filter((d) => d.id !== id),
}))
export const teamAlone = (team: string, result: string, used: string[], made: { due: Due | null }) => change((r) => {
  if (usedBy(r, team)) throw new Error('That team has already acted this round')
  return { alone: { ...r.alone, [team]: result }, effects: r.effects.filter((e) => !(e.next && used.includes(e.id))), due: [...r.due, ...(made.due ? [made.due] : [])] }
})
export const freeTeam = (team: string) => change((r) => { const alone = { ...r.alone }; delete alone[team]; return { alone } })
export const addEffect = (e: Effect) => change((r) => ({ effects: [...r.effects, e] }))
export const dropEffect = (id: string) => change((r) => ({ effects: r.effects.filter((e) => e.id !== id) }))

// The GM's app makes waiting changes to the ship. Another open tab may have got there first.
export interface ShipChange { at: Timestamp; text: string; did: Done }
export const makeDue = (due: Due) => runTransaction(db, async (tx) => {
  const [r, s] = [await tx.get(roundRef()), await tx.get(shipRef())]
  const round = r.data() as ShipRound | undefined
  if (!round?.due.some((d) => d.id === due.id)) return ''
  const { ship, did } = applyDue(s.data() as Ship, due)
  const text = `${due.text}: ${doneText(did)}`
  tx.set(shipRef(), ship)
  tx.update(roundRef(), { due: round.due.filter((d) => d.id !== due.id) })
  tx.set(doc(db, at(`gm/shipChanges/list/${due.id}`)), { at: serverTimestamp(), text, did })
  return doneText(did)
})
export async function undoShipChange(who: string, id: string) {
  const ref = doc(db, at(`gm/shipChanges/list/${id}`))
  const text = await runTransaction(db, async (tx) => {
    const [c, s] = [await tx.get(ref), await tx.get(shipRef())]
    if (!c.exists()) return ''
    const { did, text } = c.data() as ShipChange
    tx.set(shipRef(), undoDue(s.data() as Ship, did))
    tx.delete(ref)
    return text
  })
  if (text) await log(who, `Undid ${text}`)
}
