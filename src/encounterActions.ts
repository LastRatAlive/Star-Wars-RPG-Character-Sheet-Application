// Every change a fight between people makes to the database.
import {
  addDoc, collection, deleteDoc, deleteField, doc, FieldPath, getDoc, getDocs, increment, runTransaction, serverTimestamp, updateDoc, writeBatch, type Timestamp,
} from 'firebase/firestore'
import { log } from './actions'
import { encounterOver } from './careActions'
import { at } from './campaign'
import { db } from './firebase'
import { derive, type Sheet, type SpecInfo, talentRanks } from './rules/character'
import type { CritRow, Injury } from './rules/crits'
import { type Change, type Encounter, foeFrom, type Foe, type Hit, hitNpc, hitPc, newEncounter, nextEncounterRound, type Score, takeBack } from './rules/encounter'
import { hurt, type Npc } from './rules/npc'
import { heldDefense } from './rules/qualities'
import type { Stance } from './rules/stance'
import { afterUse, loseAim, spentNow, type Use, useTurn } from './rules/turn'
import { loadSpec } from './useCharacters'

const stateRef = () => doc(db, at('combat/state'))
const hiddenRef = () => doc(db, at('gm/encounter'))
export interface Waiting { hidden: string[] } // in the fight, but not revealed yet
export interface Applied { at: Timestamp; kind: Hit['kind']; target: string; text: string; change: Change }

async function clear(path: string) {
  const all = await getDocs(collection(db, at(path)))
  const batch = writeBatch(db)
  all.forEach((d) => batch.delete(d.ref))
  await batch.commit()
}

export async function startEncounter(who: string, npcs: Record<string, Npc>, shown: string[], hidden: string[]) {
  await Promise.all([clear('combatHits'), clear('gm/hits/list')])
  const batch = writeBatch(db)
  batch.set(stateRef(), newEncounter(Math.random().toString(36).slice(2, 10), Object.fromEntries(shown.map((id) => [id, foeFrom(npcs[id])]))))
  batch.set(hiddenRef(), { hidden } satisfies Waiting)
  // Everyone can have a check for wounds again.
  batch.set(doc(db, at('settings/medical')), { scene: increment(1) }, { merge: true })
  await batch.commit()
  await log(who, 'Encounter started')
}
export async function endEncounter(who: string) {
  await Promise.all([deleteDoc(stateRef()), deleteDoc(hiddenRef())])
  await encounterOver(false)
  await log(who, 'Encounter ended')
}

// Moves an NPC in or out of the fight, or between hidden and revealed.
export async function placeFoe(id: string, n: Npc, where: 'shown' | 'hidden' | 'out', name = n.name) {
  await runTransaction(db, async (tx) => {
    const wait = ((await tx.get(hiddenRef())).data() as Waiting | undefined)?.hidden ?? []
    tx.set(hiddenRef(), { hidden: [...wait.filter((x) => x !== id), ...(where === 'hidden' ? [id] : [])] })
    if (where === 'shown') tx.update(stateRef(), new FieldPath('foes', id), { ...foeFrom(n), name })
    else tx.update(stateRef(), new FieldPath('foes', id), deleteField(), new FieldPath('foeTurns', id), deleteField())
  })
}
export const setFoe = (id: string, foe: Foe) => updateDoc(stateRef(), new FieldPath('foes', id), foe)
export const dropFoe = (id: string) => updateDoc(stateRef(), new FieldPath('foes', id), deleteField())
export const renameFoe = (id: string, name: string) => updateDoc(stateRef(), new FieldPath('foes', id, 'name'), name)
export const foeInitiative = (id: string, score: Score) => updateDoc(stateRef(), new FieldPath('foes', id, 'init'), score)
export const foeDone = (id: string, done: boolean) => updateDoc(stateRef(), new FieldPath('foeTurns', id), done)

export const playerInitiative = (player: string, who: string, score: Score) => updateDoc(stateRef(), new FieldPath('init', player), { who, ...score })
export const dropInitiative = (player: string) => updateDoc(stateRef(), new FieldPath('init', player), deleteField(), new FieldPath('turns', player), deleteField())
// Two players may tap at once; the first one gets the slot.
export const takeSlot = (slot: string, who: string) => runTransaction(db, async (tx) => {
  const taken = ((await tx.get(stateRef())).data() as Encounter).turns[slot]
  if (taken && taken.who !== who) throw new Error(`${taken.who} already has this turn`)
  tx.update(stateRef(), new FieldPath('turns', slot), { who, done: false })
})
export const endSlot = (slot: string, who: string) => updateDoc(stateRef(), new FieldPath('turns', slot), { who, done: true })
export const reopenSlot = (slot: string) => updateDoc(stateRef(), new FieldPath('turns', slot), deleteField())
export const nextRound = (from: number) => runTransaction(db, async (tx) => {
  const e = (await tx.get(stateRef())).data() as Encounter
  if (e.round === from) tx.update(stateRef(), nextEncounterRound(e))
})

// Uses part of someone's turn, with whatever change of stance comes with it.
export interface Move extends Use { stance?: Pick<Stance, 'cover' | 'guard' | 'aim'>; aim?: number }
export const takeTurn = (kind: 'character' | 'npc', id: string, e: Pick<Encounter, 'id' | 'round'>, m: Move) => runTransaction(db, async (tx) => {
  const ref = doc(db, at(`${kind === 'npc' ? 'npcs' : 'sheets'}/${id}`)), data = (await tx.get(ref)).data() as Sheet | Npc
  const npc = kind === 'npc' ? data as Npc : null
  const { spent, strain } = useTurn(spentNow(data.spent, e), m, npc?.kind === 'minion' ? 'action' : 'strain')
  const was: Stance = data.stance?.fight === e.id ? data.stance : { fight: e.id }
  const { cover, guard, aim } = { ...afterUse(was, m, m.aim), ...m.stance }
  const stance: Stance = { fight: e.id, ...(cover && { cover }), ...(guard !== undefined && { guard }), ...(aim && { aim }) }
  const n = npc && strain ? hurt(npc, 0, strain) : null
  tx.update(ref, { spent, stance, ...(n ? { taken: n.taken, strainTaken: n.strainTaken } : !npc && strain ? { strain: Math.max(0, (data as Sheet).strain + strain) } : {}) })
})

export const sendHit = (h: Hit) => addDoc(collection(db, at('combatHits')), { ...h, at: serverTimestamp() }).then((r) => r.id)

// A player character's numbers, for the GM's side only.
export async function pcStats(sheet: Sheet) {
  const keys = sheet.specs.map((s) => s.key)
  const specs: Record<string, SpecInfo> = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await loadSpec(k)])))
  const d = derive(sheet, specs)
  return { soak: d.soak.value, melee: d.meleeDefense.value, ranged: d.rangedDefense.value, held: heldDefense(sheet.weapons).ranged, stance: sheet.stance, adversary: 0, durable: durable(sheet, specs) }
}
export const durable = (sheet: Sheet, specs: Record<string, SpecInfo>) => talentRanks(sheet, specs).find((t) => t.cell.name === 'Durable')?.ranks ?? 0
export const pcStatsById = async (id: string) => pcStats((await getDoc(doc(db, at(`sheets/${id}`)))).data() as Sheet)

// A hit that gets past soak spoils an aim.
const shaken = (s: Stance | undefined, dealt: number) => (dealt && s?.aim ? { stance: loseAim(s)! } : {})

// Runs in the GM's app. The hit record is deleted in the same step, so two open tabs can't both apply it.
export async function applyHit(id: string, rows: CritRow[] | null) {
  const hitRef = doc(db, at(`combatHits/${id}`))
  const first = (await getDoc(hitRef)).data() as Hit | undefined
  if (!first) return
  const stats = first.kind === 'pc' ? await pcStatsById(first.target) : null
  await runTransaction(db, async (tx) => {
    const h = (await tx.get(hitRef)).data() as Hit | undefined
    if (!h) return
    const e = (await tx.get(stateRef())).data() as Encounter | undefined
    const foe = h.kind === 'foe' ? e?.foes[h.target] : undefined
    const ref = doc(db, at(`${h.kind === 'foe' ? 'npcs' : 'sheets'}/${h.target}`))
    const target = await tx.get(ref)
    const bio = h.kind === 'pc' ? await tx.get(doc(db, at(`characters/${h.target}`))) : null
    const report = (what: string) => tx.set(doc(db, at(`rolls/${id}`)), { at: serverTimestamp(), by: h.by, player: h.player, who: h.attacker, what, faces: [], damage: null })
    tx.delete(hitRef)
    if (e?.id !== h.encounter || !target.exists() || (h.kind === 'foe' && !foe)) { report('That target is no longer in the fight.'); return }
    let text: string, change: Change
    if (h.kind === 'foe') {
      const o = hitNpc(target.data() as Npc, h, rows)
      tx.update(ref, { taken: o.npc.taken, strainTaken: o.npc.strainTaken, crits: o.npc.crits ?? [], ...shaken(o.npc.stance, o.dealt) });
      ({ text, change } = o)
    } else {
      const s = target.data() as Sheet, o = hitPc(s, h, stats!.soak, stats!.durable, rows)
      tx.update(ref, { ...o.body, ...shaken(s.stance, o.dealt) });
      ({ text, change } = o)
    }
    const what = `hits ${foe?.name ?? bio?.get('name')}${h.weapon && ` with ${h.weapon}`}.${text}`
    report(what)
    tx.set(doc(db, at(`gm/hits/list/${id}`)), { at: serverTimestamp(), kind: h.kind, target: h.target, text: `${h.attacker} ${what}`, change })
  })
}

// Takes back exactly what one hit did, and leaves anything that happened since.
export const undoHit = (id: string) => runTransaction(db, async (tx) => {
  const done = doc(db, at(`gm/hits/list/${id}`)), feed = doc(db, at(`rolls/${id}`))
  const h = (await tx.get(done)).data() as Applied | undefined
  if (!h) return
  const ref = doc(db, at(`${h.kind === 'foe' ? 'npcs' : 'sheets'}/${h.target}`))
  const target = await tx.get(ref), said = await tx.get(feed)
  if (target.exists()) {
    if (h.kind === 'foe') {
      const n = target.data() as Npc, b = takeBack({ wounds: n.taken, strain: n.strainTaken, crits: (n.crits ?? []) as Injury[] }, h.change)
      tx.update(ref, { taken: b.wounds, strainTaken: b.strain, crits: b.crits })
    } else {
      const s = target.data() as Sheet
      tx.update(ref, { ...takeBack(s, h.change) })
    }
  }
  if (said.exists()) tx.set(feed, { ...said.data(), what: `${said.get('what')} (undone)` })
  tx.delete(done)
})
