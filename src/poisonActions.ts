// Poisons. The GM decides whether one gets to somebody, the target rolls Resilience, and the GM's
// app does the rest.
import { addDoc, collection, deleteDoc, doc, runTransaction, serverTimestamp, type Timestamp, type Transaction } from 'firebase/firestore'
import { at } from './campaign'
import type { Who } from './careActions'
import { db } from './firebase'
import { pcStatsById } from './encounterActions'
import type { Bio } from './model'
import type { Gear, Sheet } from './rules/character'
import type { CritRow } from './rules/crits'
import { type Change, type Encounter, takeBack } from './rules/encounter'
import { addEffect, type EffectKind, effectsNow, type On, setEffect } from './rules/effects'
import { CLOCK, type CheckRoll, type Clock, isDroid, npcIsDroid, putBack } from './rules/medicine'
import { isHidden, type Npc } from './rules/npc'
import { type Poison, poisonNpc, poisonPc, suffer, type Toxin } from './rules/poison'

// A player asking to use one they carry.
export interface Request { by: string; player: string; source: string; item: string; key: string; doses: number; target: Who; at?: Timestamp | null }
export interface Poisoning {
  at: Timestamp | null; state: 'waiting' | 'done'; target: Who; name: string; key: string; poison: string; dice: string; doses: number
  quiet: boolean // the table doesn't hear about it
  source?: string; used?: Gear
  text?: string; notes?: string[]; change?: Change; were?: { kind: EffectKind; was: On | null }[]
}
const requestRef = (id: string) => doc(db, at(`poisonings/${id}`))
const ref = (id: string) => doc(db, at(`gm/poisons/list/${id}`))
const recordOf = (w: Who) => doc(db, at(`${w.kind === 'pc' ? 'sheets' : 'npcs'}/${w.id}`))
const newId = () => doc(collection(db, at('gm/poisons/list'))).id

export const request = (r: Request) => addDoc(collection(db, at('poisonings')), { ...r, at: serverTimestamp() })
export const refuse = (id: string) => deleteDoc(requestRef(id))

export interface Exposure { target: Who; key: string; poison: Poison; dice: string; doses: number; tell: boolean; from?: { id: string; source: string; item: string } }
export async function expose(x: Exposure): Promise<string> {
  const id = newId()
  await runTransaction(db, async (tx) => {
    const target = await tx.get(recordOf(x.target)), bio = x.target.kind === 'pc' ? (await tx.get(doc(db, at(`characters/${x.target.id}`)))).data() as Bio | undefined : undefined
    const foes = ((await tx.get(doc(db, at('combat/state')))).data() as Encounter | undefined)?.foes ?? {}
    const giver = x.from ? await tx.get(doc(db, at(`sheets/${x.from.source}`))) : null
    if (x.from && !(await tx.get(requestRef(x.from.id))).exists()) throw new Error('That has already been dealt with')
    if (!target.exists()) throw new Error('They could not be found')
    const s = target.data() as Sheet, n = target.data() as Npc, pc = x.target.kind === 'pc'
    const droid = pc ? isDroid(s.trueSpecies || bio?.species || '') : npcIsDroid(n)
    if (droid) throw new Error('Droids are immune to poison')
    // Someone passing for a droid would be given away by it.
    const quiet = pc ? isDroid(bio?.species ?? '') : isHidden(n) && !foes[x.target.id]
    let gear = giver?.exists() ? (giver.data() as Sheet).gear : [], used: Gear | undefined
    if (x.from) {
      const i = gear.findIndex((g) => g.name === x.from!.item && g.quantity >= x.doses)
      if (i < 0) throw new Error(`They don't have ${x.doses} of those`)
      used = { ...gear[i], quantity: x.doses }
      gear = gear.flatMap((g, j) => (j !== i ? [g] : g.quantity > x.doses ? [{ ...g, quantity: g.quantity - x.doses }] : []))
      tx.delete(requestRef(x.from.id))
    }
    const toxins = [...(s.toxins ?? []), { id, name: x.tell ? x.poison.name : '', dice: x.dice }]
    const self = pc && x.from?.source === x.target.id
    if (pc) tx.update(target.ref, { toxins, ...(self && { gear }) })
    if (x.from && !self) tx.update(giver!.ref, { gear })
    const p: Poisoning = { at: null, state: 'waiting', target: x.target, name: pc ? bio?.name ?? 'Someone' : foes[x.target.id]?.name ?? n.name, key: x.key, poison: x.poison.name, dice: x.dice, doses: x.doses, quiet, ...(used && { source: x.from!.source, used }) }
    tx.set(ref(id), { ...p, at: serverTimestamp() })
  })
  return id
}

// The player's roll, for the GM's app to pick up.
export const sendRoll = (sheet: string, id: string, { success, advantage, triumph, despair }: CheckRoll) => runTransaction(db, async (tx) => {
  const r = doc(db, at(`sheets/${sheet}`)), s = (await tx.get(r)).data() as Sheet
  tx.update(r, { toxins: (s.toxins ?? []).map((t): Toxin => (t.id === id && !t.roll ? { ...t, roll: { success, advantage, triumph, despair } } : t)) })
})
export const dismiss = (sheet: string, id: string) => runTransaction(db, async (tx) => {
  const r = doc(db, at(`sheets/${sheet}`)), s = (await tx.get(r)).data() as Sheet
  tx.update(r, { toxins: (s.toxins ?? []).filter((t) => t.id !== id) })
})

const without = (s: Sheet, id: string) => ({ toxins: (s.toxins ?? []).filter((t) => t.id !== id) })
async function returnGear(tx: Transaction, p: Poisoning) {
  if (!p.source || !p.used) return null
  const giver = await tx.get(doc(db, at(`sheets/${p.source}`)))
  return giver.exists() ? { id: p.source, ref: giver.ref, gear: putBack((giver.data() as Sheet).gear, p.used, p.used.quantity) } : null
}

// The record's state changes in the same step, so two open tabs can't both apply it.
export async function finish(id: string, all: Record<string, Poison>, roll: CheckRoll | null, rows: CritRow[] | null) {
  const first = await runTransaction(db, async (tx) => (await tx.get(ref(id))).data() as Poisoning | undefined)
  if (!first || first.state === 'done') return
  const { durable, resolve } = first.target.kind === 'pc' ? await pcStatsById(first.target.id) : { durable: 0, resolve: 0 }
  await runTransaction(db, async (tx) => {
    const p = (await tx.get(ref(id))).data() as Poisoning | undefined
    if (!p || p.state === 'done') return
    const poison = all[p.key], target = await tx.get(recordOf(p.target))
    const e = (await tx.get(doc(db, at('combat/state')))).data() as Encounter | undefined, clock: Clock = { ...CLOCK, ...(await tx.get(doc(db, at('settings/medical')))).data() }
    if (!poison || !target.exists()) { tx.delete(ref(id)); return }
    const s = suffer(poison, roll), pc = p.target.kind === 'pc', data = target.data() as Sheet & Npc
    const who = pc ? p.name : data.name, foe = pc ? undefined : p.target.id
    let effects = data.effects
    const were: Poisoning['were'] = []
    if (e) for (const { kind, n } of s.effects) { were.push({ kind, was: effectsNow(effects, e, who, foe)[kind] ?? null }); effects = addEffect(effects, e, who, foe, kind, n) }
    const o = pc ? poisonPc(data, s, durable, rows, undefined, resolve) : poisonNpc(data, s, rows)
    const suffered = [o.text, ...s.effects.map(({ kind, n }) => `${kind} for ${n} round${n === 1 ? '' : 's'}`)].filter(Boolean).join(', ')
    const what = !roll ? `is affected by ${poison.name}` : s.failed ? `fails to resist ${poison.name}` : `resists ${poison.name}`
    const full = `${what}${suffered ? `: ${suffered}` : ''}.`
    const fx = were.length ? { effects } : {}
    if (pc) {
      const told = (data.toxins ?? []).find((t) => t.id === id), shown = told?.name ? full : full.replace(poison.name, 'the poison')
      const lasting = s.lasting.length ? { doses: [...(data.doses ?? []), { id, key: p.key, name: told?.name || 'Poison', link: told?.name ? poison.link : '', over: clock.over ?? 0, session: clock.session ?? 0, day: clock.day, strain: 0, effects: s.lasting }] } : {}
      tx.update(target.ref, { ...(o as ReturnType<typeof poisonPc>).body, ...fx, ...lasting, toxins: (data.toxins ?? []).map((t) => (t.id === id ? { ...t, text: `${shown[0].toUpperCase()}${shown.slice(1)}` } : t)) })
      if (!p.quiet) tx.set(doc(db, at(`rolls/${id}`)), { at: serverTimestamp(), player: 'GM', who: p.name, what: shown, faces: [], damage: null })
    } else {
      const n = (o as ReturnType<typeof poisonNpc>).npc
      tx.update(target.ref, { taken: n.taken, strainTaken: n.strainTaken, crits: n.crits ?? [], ...fx })
      // Wounds stay with the GM, as for any NPC.
      if (!p.quiet) tx.set(doc(db, at(`rolls/${id}`)), { at: serverTimestamp(), player: 'GM', who: p.name, what: `${s.failed ? 'is poisoned' : 'shakes off a poison'}.`, faces: [], damage: null })
    }
    tx.update(ref(id), { state: 'done', text: `${p.name} ${full}`, notes: [...s.notes, ...(!pc ? s.lasting.flatMap((l) => l.note ?? []) : []), ...(!e && s.effects.length ? ["There's no fight running, so keep track of the rounds yourself."] : [])], change: o.change, were })
  })
}

// Before the roll it's called off; afterwards exactly what it did is taken back.
export const undo = (id: string) => runTransaction(db, async (tx) => {
  const p = (await tx.get(ref(id))).data() as Poisoning | undefined
  if (!p) return
  const target = await tx.get(recordOf(p.target)), feed = doc(db, at(`rolls/${id}`)), said = await tx.get(feed), giver = await returnGear(tx, p)
  if (target.exists()) {
    const pc = p.target.kind === 'pc', d = target.data() as Sheet & Npc
    const effects = (p.were ?? []).reduceRight((x, w) => x && setEffect(x, w.kind, w.was), d.effects)
    const b = takeBack(pc ? d : { wounds: d.taken, strain: d.strainTaken, crits: d.crits ?? [] }, p.change ?? { wounds: 0, strain: 0, injury: null })
    tx.update(target.ref, {
      ...(pc ? { ...b, ...without(d, id), doses: (d.doses ?? []).filter((x) => x.id !== id), ...(giver?.id === p.target.id && { gear: giver.gear }) } : { taken: b.wounds, strainTaken: b.strain, crits: b.crits }),
      ...(effects && p.were?.length ? { effects } : {}),
    })
  }
  if (giver && !(p.target.kind === 'pc' && giver.id === p.target.id)) tx.update(giver.ref, { gear: giver.gear })
  if (said.exists()) tx.update(feed, { what: `${said.get('what')} (undone)` })
  tx.delete(ref(id))
})
export const forget = (id: string) => deleteDoc(ref(id))
