// Every change a ship fight makes to the database.
import { collection, deleteDoc, deleteField, doc, FieldPath, getDoc, getDocs, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch, type Timestamp } from 'firebase/firestore'
import { advanceRound, beginCombat, bump, treatInjury, finishCombat, log } from './actions'
import { at } from './campaign'
import { lastFightOver } from './careActions'
import { db } from './firebase'
import { clearPassed } from './passActions'
import type { Arc, Craft, CrewMember, Ship, StationId, ZoneId } from './model'
import { movedTo, placeOf } from './rules/hangar'
import { asAllies, type CraftChange, hitCraft, unhitCraft, type Wing, wingKey } from './rules/wings'
import { pay, type Score } from './rules/encounter'
import { wakeable } from './rules/zones'
import { loadCrits } from './useCharacters'
import { type EnemyChange, type EnemyShip, hitEnemy, hitUs, type OurChange, type Shot, shown, unhitEnemy, unhitUs } from './rules/shipFire'
import { afterFree, afterMove, angle, canFree, type Band, type Course, flyTo, gained, gapTo, type Move, movesLeft, speedIn, US, withGap } from './rules/flight'
import { applyDue, canOrder, type Done, doneText, type Due, type Effect, type Made, newShipRound, nextShipRound, type Order, type ShipRound, undoDue, usedBy } from './rules/shipRound'

export const newId = () => Math.random().toString(36).slice(2, 10)
const roundRef = () => doc(db, at('combat/ship'))
const shipRef = () => doc(db, at('ship/state'))
const enemyRef = (id: string) => doc(db, at(`gm/shipFight/list/${id}`))
const craftRef = (id: string) => doc(db, at(`craft/${id}`))
const changeRef = (id: string) => doc(db, at(`gm/shipChanges/list/${id}`))
const enemies = () => getDocs(collection(db, at('gm/shipFight/list')))
const change = (fn: (r: ShipRound) => Partial<ShipRound>) => runTransaction(db, async (tx) => {
  const snap = await tx.get(roundRef())
  if (!snap.exists()) throw new Error('The ship fight is over')
  tx.update(roundRef(), fn(snap.data() as ShipRound))
})

// Some campaigns have no ship of their own, and fight in small ones.
const mainShip = async () => (await getDoc(shipRef())).exists()
// The ship's own round number, power tokens and team flags move along with the fight.
export async function startShip(who: string, scene: string, foes: { ship: EnemyShip; init: Score }[] = []) {
  if ((await getDoc(roundRef())).exists()) throw new Error('A ship battle is already on')
  const batch = writeBatch(db)
  for (const old of [await getDocs(collection(db, at('gm/shipChanges/list'))), await enemies()]) old.forEach((d) => batch.delete(d.ref))
  const ready = foes.map((f) => ({ ...f, id: newId() }))
  for (const f of ready) batch.set(enemyRef(f.id), f.ship)
  batch.set(roundRef(), { ...newShipRound(newId(), scene), foes: Object.fromEntries(ready.map((f) => [f.id, shown(f.ship, f.init)])) })
  await batch.commit()
  if (await mainShip()) await beginCombat(who)
}
export async function nextShip(who: string) {
  if ((await getDoc(roundRef())).exists()) await change(nextShipRound)
  if (await mainShip()) await advanceRound(who)
}
export async function endShip(who: string) {
  const batch = writeBatch(db), main = await mainShip()
  // With no main ship, the group's own ships come from the GM's list, so their damage goes back there.
  const wings = main ? [] : Object.values(((await getDoc(roundRef())).data() as ShipRound | undefined)?.wings ?? {})
  for (const w of wings) if (w.listed && w.craft.length === 1) {
    const [c, l] = [await getDoc(craftRef(w.craft[0])), await getDoc(listedRef(w.listed))]
    if (c.exists() && l.exists()) { const x = c.data() as Craft; batch.update(l.ref, { hullTrauma: x.hullTrauma, systemStrain: x.systemStrain, crits: x.crits ?? [] }) }
  }
  ;(await enemies()).forEach((d) => batch.delete(d.ref))
  ;(await getDocs(query(collection(db, at('craft')), where('visiting', '==', true)))).forEach((d) => batch.delete(d.ref))
  batch.delete(roundRef())
  await batch.commit()
  await clearPassed('ship')
  if (main) await finishCombat(who)
  if (!(await getDoc(doc(db, at('gm/drill')))).exists()) await lastFightOver(true)
}

export const shipInitiative = (player: string, who: string, score: Score) => updateDoc(roundRef(), new FieldPath('init', player), { who, ...score })
export const dropShipSlot = (slot: string) => updateDoc(roundRef(), new FieldPath('init', slot), deleteField(), new FieldPath('turns', slot), deleteField())
export const addWing = (w: Wing, init: Score) => {
  const id = newId()
  return updateDoc(roundRef(), new FieldPath('wings', id), w, new FieldPath('init', wingKey(id)), { who: w.name, ...init })
}
export const dropWing = (slot: string) => updateDoc(roundRef(), new FieldPath('wings', slot.slice(5)), deleteField(), new FieldPath('init', slot), deleteField(), new FieldPath('turns', slot), deleteField())
// A ship from the GM's list, on our side for this fight.
export async function addAlly(e: EnemyShip, w: Pick<Wing, 'by' | 'agility' | 'from' | 'crew'>, init: Score) {
  const batch = writeBatch(db), id = newId()
  const ids = asAllies(e).map((c) => { const ref = doc(collection(db, at('craft'))); batch.set(ref, c); return ref.id })
  if (!ids.length) throw new Error(`${e.name} has nothing left to fly`)
  batch.update(roundRef(), new FieldPath('wings', id), { ...w, name: e.name, craft: ids, gunners: e.gunners, ...(e.listed && e.listed.name === e.name && e.count === 1 && { listed: e.listed.id }) } satisfies Wing, new FieldPath('init', wingKey(id)), { who: e.name, ...init })
  await batch.commit()
}
// Each of a wing's weapons fires once a round.
export const wingFired = (slot: string, who: string, order: Order & { gun: string }) => change((r) => {
  const turn = r.turns[slot]
  if (turn?.done) throw new Error('That turn is over')
  if (r.fired?.[order.gun] === r.round) throw new Error('That weapon has already fired this round')
  return { turns: { ...r.turns, [slot]: { who, by: '', station: '', done: false, orders: [...(turn?.orders ?? []), order] } }, fired: { ...r.fired, [order.gun]: r.round } }
})
// The full record stays with the GM; the round holds only what players can see.
export async function addEnemyShip(e: EnemyShip, init: Score) {
  const id = newId(), batch = writeBatch(db)
  batch.set(enemyRef(id), e)
  batch.update(roundRef(), new FieldPath('foes', id), shown(e, init))
  await batch.commit()
}
export async function dropEnemyShip(id: string) {
  const batch = writeBatch(db)
  batch.delete(enemyRef(id))
  batch.update(roundRef(), new FieldPath('foes', id), deleteField(), new FieldPath('foeTurns', id), deleteField())
  await batch.commit()
}
export const changeEnemy = (id: string, fn: (e: EnemyShip) => EnemyShip) => runTransaction(db, async (tx) => {
  const [e, r] = [await tx.get(enemyRef(id)), await tx.get(roundRef())]
  if (!e.exists()) throw new Error('That ship has left the fight')
  const next = fn(e.data() as EnemyShip)
  tx.set(enemyRef(id), next)
  tx.update(roundRef(), new FieldPath('foes', id), shown(next, (r.data() as ShipRound).foes[id]?.init))
})
const listedRef = (id: string) => doc(db, at(`gm/shipyard/list/${id}`))
export const addToShipyard = (id: string, e: EnemyShip) => setDoc(listedRef(id), e)
export const removeListed = (id: string) => deleteDoc(listedRef(id))
export const changeListed = (id: string, fn: (e: EnemyShip) => EnemyShip) => runTransaction(db, async (tx) => {
  const e = await tx.get(listedRef(id))
  if (!e.exists()) throw new Error('That ship is no longer on your list')
  tx.set(listedRef(id), fn(e.data() as EnemyShip))
})
// Kept for later fights, with the damage it has now.
export const saveToShipyard = ({ listed, ...e }: EnemyShip) => listed ? setDoc(doc(db, at(`gm/shipyard/list/${listed.id}`)), { ...e, name: listed.name, known: false }) : setDoc(doc(db, at(`gm/shipyard/list/${e.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || newId()}`)), e)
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
export const placeOrder = (slot: string, order: Order, used: string[], made: Made, also?: (r: ShipRound) => Partial<ShipRound>) => change((r) => {
  const turn = r.turns[slot]
  if (!turn || turn.done) throw new Error('That turn is over')
  if (!canOrder(turn.orders, order.kind)) throw new Error('No order left for that this turn')
  if (order.kind === 'team' && order.team && usedBy(r, order.team)) throw new Error('That team has already acted this round')
  const more = also?.(r)
  return {
    ...more,
    turns: { ...r.turns, [slot]: { ...turn, orders: [...turn.orders, order] } },
    effects: [...r.effects.filter((e) => !(e.next && used.includes(e.id))), ...(made.effect ? [made.effect] : [])],
    due: [...(more?.due ?? r.due), ...(made.due ? [made.due] : []), ...ammoFor(order)],
    ...(made.jump !== undefined && { jump: made.jump }), ...(made.ready && { fired: Object.fromEntries(Object.entries(r.fired ?? {}).filter(([k]) => k !== made.ready)) }),
    ...(order.gun && { fired: { ...r.fired, [order.gun]: r.round } }),
  }
})
const ammoFor = (o: Pick<Order, 'id' | 'gun'>): Due[] => (o.gun ? [{ id: `${o.id}a`, text: 'Ammunition', strain: 0, hull: 0, zone: '', ammo: o.gun }] : [])
export const landHit = (id: string, text: string, foe: string, shot: Shot) => change((r) => ({ due: [...r.due, { id, text, strain: 0, hull: 0, zone: '', hit: { foe, shot } }] }))
// Flying. Our ship's moves are orders, a wing's are noted on its turn, and an enemy's are the GM's.
export interface Flown { key: string; who: string; sil: number; top: number; craft: string[]; move: Move; other?: string; course?: Course; lost?: boolean; free?: boolean }
const sides = (r: ShipRound, key: string, other: string) => (key in r.foes ? [other, key] : [key, other]) as [string, string]
const flownBy = (f: Flown) => (r: ShipRound): Partial<ShipRound> => {
  const was = r.flight?.[f.key], free = f.free && canFree(was, r.round)
  if (!free && (f.free || !movesLeft(was, r.round, f.sil))) throw new Error(`${f.who} has no maneuver left this round`)
  const { flight, strain } = free ? afterFree(was!, f.move, r.round, f.top) : afterMove(was, f.move, r.round, f.top)
  const pair = f.other && f.course && !f.lost ? sides(r, f.key, f.other) : null
  return {
    flight: { ...r.flight, [f.key]: f.lost ? { ...flight, speed: Math.max(0, speedIn(flight, f.top) - 1) } : flight },
    ...(pair && { gaps: withGap(r, ...pair, flyTo(gapTo(r, ...pair), f.course!)) }),
    ...(strain > 0 && !(f.key in r.foes) && { due: [...r.due, { id: newId(), text: `${f.who}, hard flying`, strain: 0, hull: 0, zone: '' as const, push: { craft: f.craft, strain } }] }),
  }
}
// Spends what an order's roll had left over. Checked as it's saved, so nothing is spent twice.
export const spendSpare = (slot: string, id: string, cost: number, label: string, made: Made = none) => change((r) => {
  const order = r.turns[slot]?.orders.find((o) => o.id === id), left = order?.spare && pay(order.spare, cost)
  if (!left) throw new Error('Not enough advantage left')
  const us = r.flight?.[US]
  return {
    turns: { ...r.turns, [slot]: { ...r.turns[slot], orders: r.turns[slot].orders.map((o) => (o.id === id ? { ...o, spare: left, bought: [...(o.bought ?? []), label] } : o)) } },
    ...(made.effect && { effects: [...r.effects, { ...made.effect, order: id }] }), ...(made.due && { due: [...r.due, made.due] }),
    ...(made.jump !== undefined && { jump: made.jump }), ...(made.move && { flight: { ...r.flight, [US]: { ...us, free: r.round } } }),
  }
})
const none: Made = { effect: null, due: null }
const noted = (r: ShipRound, key: string, who: string, name: string, kind: Order['kind'], result = '', said = '') => key.startsWith('wing:') && { turns: { ...r.turns, [key]: { who, by: r.turns[key]?.by ?? '', station: '' as const, done: r.turns[key]?.done ?? false, orders: [...(r.turns[key]?.orders ?? []), { id: newId(), kind, name, said, result }] } } }
export async function fly(f: Flown, text: string, slot?: string) {
  if (slot) return placeOrder(slot, { id: newId(), kind: 'move', name: text, said: '', result: f.lost ? 'Failed: lost a point of speed' : 'Done' }, [], none, flownBy(f))
  let strain = 0
  await change((r) => { strain = f.key in r.foes ? afterMove(r.flight?.[f.key], f.move, r.round, f.top).strain : 0; return { ...flownBy(f)(r), ...noted(r, f.key, f.who, text, 'move', f.lost ? 'Failed' : '') } })
  if (strain) await changeEnemy(f.key, (e) => ({ ...e, systemStrain: e.systemStrain + strain }))
}
export const shiftShields = (key: string, who: string, from: Arc, to: Arc, slot?: string) => {
  const text = `Shields from ${from} to ${to}`, turn = (r: ShipRound) => ({ flight: { ...r.flight, [key]: angle(r.flight?.[key], from, to) } })
  return slot ? placeOrder(slot, { id: newId(), kind: 'move', name: text, said: '', result: 'Done' }, [], none, turn) : change((r) => ({ ...turn(r), ...noted(r, key, who, text, 'move') }))
}
export const GAIN = 'Gain the Advantage'
export const gainEdge = (key: string, who: string, over: string, won: boolean, pilot = '') => change((r) => ({ ...(won && gained(r, key, over, r.round)), ...noted(r, key, who, GAIN, 'action', won ? 'Success' : 'Failure', pilot) }))
// The GM can put any ship where it belongs.
export const placeShip = (key: string, speed: number) => change((r) => ({ flight: { ...r.flight, [key]: { ...r.flight?.[key], speed } } }))
export const placeGap = (key: string, other: string, band: Band) => change((r) => ({ gaps: withGap(r, ...sides(r, key, other), { band }) }))
export const setHazard = (hazard: number) => updateDoc(roundRef(), { hazard })
export const setJump = (jump: number | null) => updateDoc(roundRef(), { jump: jump ?? deleteField() })
// Frees the order and removes any effect it left. Repairs already made are undone from the GM's list.
export const takeBackOrder = (slot: string, id: string) => change((r) => { const gun = r.turns[slot].orders.find((o) => o.id === id)?.gun; return {
  ...(gun && { fired: Object.fromEntries(Object.entries(r.fired ?? {}).filter(([k]) => k !== gun)) }),
  turns: { ...r.turns, [slot]: { ...r.turns[slot], orders: r.turns[slot].orders.filter((o) => o.id !== id) } },
  effects: r.effects.filter((e) => e.order !== id), due: r.due.filter((d) => !d.id.startsWith(id)),
} })
export const teamAlone = (team: string, result: string, used: string[], made: Made, gun?: string) => change((r) => {
  if (usedBy(r, team)) throw new Error('That team has already acted this round')
  return { alone: { ...r.alone, [team]: result }, effects: [...r.effects.filter((e) => !(e.next && used.includes(e.id))), ...(made.effect ? [made.effect] : [])], due: [...r.due, ...(made.due ? [made.due] : []), ...ammoFor({ id: newId(), gun })], ...(gun && { fired: { ...r.fired, [gun]: r.round } }) }
})
export const freeTeam = (team: string) => change((r) => { const alone = { ...r.alone }; delete alone[team]; return { alone, effects: r.effects.filter((e) => !e.order.startsWith(aloneId(team))), due: r.due.filter((d) => !d.id.startsWith(aloneId(team))) } })
// Names what a team did on its own, so the result finds its way back to that team.
export const aloneId = (team: string) => `alone-${team}-`
export const addEffect = (e: Effect) => change((r) => ({ effects: [...r.effects, e] }))
export const dropEffect = (id: string) => change((r) => ({ effects: r.effects.filter((e) => e.id !== id) }))

// Notes on an order, or on a team that acted alone, what came of it, where the players can see.
const landed = (r: ShipRound, id: string, text: string) => ({ turns: onOrder(r.turns, id, text), alone: Object.fromEntries(Object.entries(r.alone).map(([k, v]) => [k, id.startsWith(aloneId(k)) ? `${v.split(' → ')[0]} → ${text}` : v])) })
const onOrder = (turns: ShipRound['turns'], id: string, text: string) => Object.fromEntries(Object.entries(turns).map(([k, t]) => [k, t.orders.some((o) => o.id === id) ? { ...t, orders: t.orders.map((o) => (o.id === id ? { ...o, landed: text } : o)) } : t]))
// The GM's app makes waiting changes. Another open tab may have got there first.
export type Did = { repair: Done } | { ammo: string } | { foe: string; enemy: EnemyChange } | { us: OurChange } | { craft: string; hit: CraftChange } | { launch: string } | { mended: string; by: number } | { crew: string } | { pushed: string[]; by: number } | { woke: string }
export interface ShipChange { at: Timestamp; text: string; did: Did }
export async function makeDue(due: Due) {
  const rows = due.hit?.shot.crit ? (await loadCrits())?.hits ?? null : null
  return runTransaction(db, async (tx) => {
    const r = await tx.get(roundRef()), s = await tx.get(shipRef()), e = due.hit || due.foe ? await tx.get(enemyRef(due.hit?.foe ?? due.foe!.id)) : null
    const pushed = due.push ? await Promise.all(due.push.craft.slice(0, 12).map((id) => tx.get(craftRef(id)))) : []
    const c = due.launch || due.mend ? await tx.get(craftRef(due.launch ?? due.mend!.craft)) : null
    const round = r.data() as ShipRound | undefined
    if (!round?.due.some((d) => d.id === due.id)) return ''
    const rest = { due: round.due.filter((d) => d.id !== due.id) }
    const note = (text: string, did: Did) => tx.set(changeRef(due.id), { at: serverTimestamp(), text, did })
    if (due.hit) {
      if (!e?.exists()) { tx.update(roundRef(), rest); return 'That ship has left the fight.' }
      const { shot, foe } = due.hit
      // Players write these numbers, so keep them within reason.
      const { ship, did, text } = hitEnemy(e.data() as EnemyShip, { ...shot, damage: Math.min(200, Math.max(0, +shot.damage || 0)) }, rows)
      tx.set(e.ref, ship)
      tx.update(roundRef(), { ...rest, [`foes.${foe}`]: shown(ship, round.foes[foe]?.init) })
      note(`${due.text}: ${text}`, { foe, enemy: did })
      return text
    }
    if (due.foe) {
      if (!e?.exists()) { tx.update(roundRef(), rest); return 'That ship has left the fight.' }
      const was = e.data() as EnemyShip, strain = Math.min(20, Math.max(0, +(due.foe.strain ?? 0) || 0))
      const ship: EnemyShip = { ...was, systemStrain: was.systemStrain + strain, ...(due.foe.reveal && { known: true }) }
      const text = [strain && `${was.name} suffers ${strain} system strain`, due.foe.reveal && `${was.name}'s weapons and limits are known`].filter(Boolean).join('. ')
      tx.set(e.ref, ship)
      tx.update(roundRef(), { ...rest, ...landed(round, due.id, text), [`foes.${due.foe.id}`]: shown(ship, round.foes[due.foe.id]?.init) })
      if (strain) note(`${due.text}: ${text}`, { foe: due.foe.id, enemy: { hull: 0, strain, crit: null } })
      return text
    }
    if (due.push) {
      const by = Math.min(10, Math.max(0, +due.push.strain || 0)), there = pushed.filter((x) => x.exists())
      for (const x of there) tx.update(x.ref, { systemStrain: (x.data() as Craft).systemStrain + by })
      if (!due.push.craft.length) tx.update(shipRef(), { systemStrain: (s.data() as Ship).systemStrain + by })
      tx.update(roundRef(), rest)
      const text = `${by} system strain`
      note(`${due.text}: ${text}`, { pushed: there.map((x) => x.id), by })
      return text
    }
    if (due.launch) {
      const x = c?.data() as Craft | undefined
      if (!x || x.destroyed || placeOf(x) !== 'hangar') { tx.update(roundRef(), rest); return 'It is not in the hangar.' }
      tx.set(craftRef(due.launch), movedTo(x, 'formation'))
      tx.update(roundRef(), { due: rest.due, launched: { ...round.launched, [due.launch]: round.round } })
      note(`${x.name} launched`, { launch: due.launch })
      return `${x.name} is in formation.`
    }
    if (due.mend) {
      const x = c?.data() as Craft | undefined, by = x && !x.destroyed ? Math.min(x.hullTrauma, Math.max(0, +due.mend.hull || 0)) : 0
      const text = by ? `${x!.name}: ${by} hull repaired` : 'nothing left to repair'
      tx.update(roundRef(), { ...rest, ...landed(round, due.id, text) })
      if (by) { tx.update(craftRef(due.mend.craft), { hullTrauma: x!.hullTrauma - by }); note(`${due.text}: ${text}`, { mended: due.mend.craft, by }) }
      return text
    }
    const ship = s.data() as Ship
    tx.update(roundRef(), rest)
    if (due.ammo) {
      const w = ship.weapons[due.ammo]
      if (!w?.ammo) return ''
      tx.update(shipRef(), new FieldPath('weapons', due.ammo, 'ammo'), w.ammo - 1)
      note(`${w.name}: 1 shot used, ${w.ammo - 1} left`, { ammo: due.ammo })
      return ''
    }
    if (due.wake) {
      const [zone, id] = due.wake.split('.') as [ZoneId, string], can = wakeable(ship).find((x) => x.zone === zone && x.id === id)
      if (!can) return ''
      tx.update(shipRef(), new FieldPath('zones', zone, 'systems', id, 'online'), true)
      note(`${due.text}: ${can.name} back online`, { woke: due.wake })
      return `${can.name} is back online`
    }
    const { ship: after, did } = applyDue(ship, due)
    tx.set(shipRef(), after)
    tx.update(roundRef(), landed(round, due.id, doneText(did)))
    note(`${due.text}: ${doneText(did)}`, { repair: did })
    return doneText(did)
  })
}
// The GM picks who the medical team gets back on their feet, or nobody.
// Somebody the GM picked gets what the medical bay did for them.
export async function heal(who: string, due: Due, sheet: string, name: string, injury?: string) {
  const text = injury ? `${name}'s ${injury} is treated` : due.rest ? `${name} gets back ${due.rest} strain` : `${name} gets back ${due.heal} wounds`
  await change((r) => {
    if (!r.due.some((d) => d.id === due.id)) throw new Error('That has already been settled')
    return { due: r.due.filter((d) => d.id !== due.id), ...landed(r, due.id, text) }
  })
  if (injury) await treatInjury(sheet, injury)
  else await bump(sheet, due.rest ? 'strain' : 'wounds', -(due.rest ?? due.heal ?? 0))
  await log(who, `${due.text}: ${text}`)
}
export async function rally(who: string, due: Due, crewId: string | null) {
  const text = await runTransaction(db, async (tx) => {
    const r = await tx.get(roundRef()), ref = crewId ? doc(db, at(`crew/${crewId}`)) : null, c = ref ? await tx.get(ref) : null
    const round = r.data() as ShipRound | undefined
    if (!round?.due.some((d) => d.id === due.id)) return ''
    const person = c?.data() as CrewMember | undefined
    if (ref && person?.dutyStatus !== 'WOUNDED') throw new Error('They are not wounded any more')
    const text = person ? `${person.name} is back on duty` : 'nobody was treated'
    tx.update(roundRef(), { due: round.due.filter((d) => d.id !== due.id), ...landed(round, due.id, text) })
    if (ref) { tx.update(ref, { dutyStatus: 'ACTIVE / ON DUTY' }); tx.set(changeRef(due.id), { at: serverTimestamp(), text: `${due.text}: ${text}`, did: { crew: crewId } }) }
    return text
  })
  if (text) await log(who, `${due.text}: ${text}`)
}
// An enemy ship's shot: remember it fired, then land the hit.
export const enemyFired = (id: string, gun: number) => runTransaction(db, async (tx) => {
  const e = await tx.get(enemyRef(id)), r = await tx.get(roundRef())
  if (!e.exists() || !r.exists()) return
  const weapons = (e.data() as EnemyShip).weapons.map((w, i) => (i === gun && w.ammo ? { ...w, ammo: w.ammo - 1 } : w))
  tx.update(enemyRef(id), { weapons })
  tx.update(roundRef(), new FieldPath('fired', `${id}:${gun}`), (r.data() as ShipRound).round)
})
export async function enemyHits(who: string, what: string, zone: ZoneId, shot: Shot) {
  const rows = shot.crit ? (await loadCrits())?.hits ?? null : null
  const text = await runTransaction(db, async (tx) => {
    const r = hitUs((await tx.get(shipRef())).data() as Ship, zone, shot, rows)
    tx.set(shipRef(), r.ship)
    tx.set(changeRef(newId()), { at: serverTimestamp(), text: `${what}: ${r.text}`, did: { us: r.did } })
    return r.text
  })
  await log(who, `${what}: ${text}`)
  return text
}
export async function enemyHitsCraft(who: string, what: string, id: string, shot: Shot) {
  const rows = shot.crit ? (await loadCrits())?.hits ?? null : null
  const text = await runTransaction(db, async (tx) => {
    const c = await tx.get(craftRef(id))
    if (!c.exists()) throw new Error('That ship is gone')
    const r = hitCraft(c.data() as Craft, shot, rows), text = `${r.craft.name}: ${r.text}`
    tx.set(craftRef(id), r.craft)
    tx.set(changeRef(newId()), { at: serverTimestamp(), text: `${what}: ${text}`, did: { craft: id, hit: r.did } })
    return text
  })
  await log(who, `${what}: ${text}`)
  return text
}
export async function undoShipChange(who: string, id: string) {
  const text = await runTransaction(db, async (tx) => {
    const c = await tx.get(changeRef(id)), s = await tx.get(shipRef()), r = await tx.get(roundRef())
    if (!c.exists()) return ''
    const { did, text } = c.data() as ShipChange, ship = s.data() as Ship
    if ('mended' in did) {
      const x = await tx.get(craftRef(did.mended))
      if (x.exists()) tx.update(x.ref, { hullTrauma: (x.data() as Craft).hullTrauma + did.by })
    } else if ('woke' in did) {
      const [zone, id] = did.woke.split('.')
      tx.update(shipRef(), new FieldPath('zones', zone, 'systems', id, 'online'), false)
    } else if ('pushed' in did) {
      const all = await Promise.all(did.pushed.map((k) => tx.get(craftRef(k))))
      for (const x of all) if (x.exists()) tx.update(x.ref, { systemStrain: Math.max(0, (x.data() as Craft).systemStrain - did.by) })
      if (!did.pushed.length) tx.update(shipRef(), { systemStrain: Math.max(0, ship.systemStrain - did.by) })
    } else if ('crew' in did) {
      const x = await tx.get(doc(db, at(`crew/${did.crew}`)))
      if (x.exists()) tx.update(x.ref, { dutyStatus: 'WOUNDED' })
    } else if ('craft' in did || 'launch' in did) {
      const x = await tx.get(craftRef('craft' in did ? did.craft : did.launch))
      if (x.exists()) tx.set(x.ref, 'craft' in did ? unhitCraft(x.data() as Craft, did.hit) : movedTo(x.data() as Craft, 'hangar'))
    } else if ('enemy' in did) {
      const e = await tx.get(enemyRef(did.foe))
      if (e.exists()) {
        const back = unhitEnemy(e.data() as EnemyShip, did.enemy)
        tx.set(e.ref, back)
        if (r.exists()) tx.update(roundRef(), new FieldPath('foes', did.foe), shown(back, (r.data() as ShipRound).foes[did.foe]?.init))
      }
    } else if ('ammo' in did) {
      const w = ship.weapons[did.ammo]
      tx.update(shipRef(), new FieldPath('weapons', did.ammo, 'ammo'), Math.min(w.maxAmmo ?? 0, (w.ammo ?? 0) + 1))
    } else {
      tx.set(shipRef(), 'us' in did ? unhitUs(ship, did.us) : undoDue(ship, did.repair))
    }
    if (('repair' in did || 'mended' in did || 'crew' in did) && r.exists()) tx.update(roundRef(), landed(r.data() as ShipRound, id, 'undone by the GM'))
    tx.delete(c.ref)
    return text
  })
  if (text) await log(who, `Undid ${text}`)
}
