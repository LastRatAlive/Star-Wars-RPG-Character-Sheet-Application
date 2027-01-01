// Every change a fight between people makes to the database.
import {
  addDoc, collection, deleteDoc, deleteField, doc, FieldPath, getDoc, getDocs, increment, onSnapshot, runTransaction, serverTimestamp, updateDoc, writeBatch, type Timestamp,
} from 'firebase/firestore'
import { log } from './actions'
import { encounterOver } from './careActions'
import { clearPassed } from './passActions'
import { at } from './campaign'
import { db } from './firebase'
import { derive, nowChars, type Sheet, type SpecInfo, talentRanks } from './rules/character'
import { type CritRow, type Injury } from './rules/crits'
import { withDrugs } from './rules/drugs'
import { CLOCK } from './rules/medicine'
import { resistance } from './rules/forceFight'
import { ranksOf } from './rules/talentDice'
import { skilledIn, stopHit, stopText, wardsNow } from './rules/defend'
import { type Change, type Encounter, foeFrom, type Foe, type Hit, hitNpc, hitPc, type Defender, type PcHealth, lessStrain, newEncounter, nextEncounterRound, type Score, spareStrain, takeBack } from './rules/encounter'
import { HEALED, hurt, type Npc, standing } from './rules/npc'
import { addEffect, type EffectKind, effectsNow, setEffect } from './rules/effects'
import { heldDefense } from './rules/qualities'
import { defenseNow, type Stance } from './rules/stance'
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

// `heal` lists the ones to patch up first, in the same step.
export async function startEncounter(who: string, npcs: Record<string, Npc>, shown: string[], hidden: string[], heal: string[] = []) {
  await Promise.all([clear('combatHits'), clear('gm/hits/list')])
  const batch = writeBatch(db)
  batch.set(stateRef(), newEncounter(Math.random().toString(36).slice(2, 10), Object.fromEntries(shown.map((id) => [id, foeFrom(heal.includes(id) ? { ...npcs[id], ...HEALED } : npcs[id])]))))
  for (const id of heal) batch.update(doc(db, at(`npcs/${id}`)), HEALED)
  batch.set(hiddenRef(), { hidden } satisfies Waiting)
  // Everyone can have a check for wounds again.
  batch.set(doc(db, at('settings/medical')), { scene: increment(1) }, { merge: true })
  await batch.commit()
  await log(who, 'Encounter started')
}
export async function endEncounter(who: string) {
  await Promise.all([deleteDoc(stateRef()), deleteDoc(hiddenRef()), clearPassed()])
  await encounterOver(false)
  await log(who, 'Encounter ended')
}

// Moves an NPC in or out of the fight, or between hidden and revealed.
export async function placeFoe(id: string, n: Npc, where: 'shown' | 'hidden' | 'out', name = n.name, heal = false) {
  await runTransaction(db, async (tx) => {
    const wait = ((await tx.get(hiddenRef())).data() as Waiting | undefined)?.hidden ?? []
    tx.set(hiddenRef(), { hidden: [...wait.filter((x) => x !== id), ...(where === 'hidden' ? [id] : [])] })
    if (heal) tx.update(doc(db, at(`npcs/${id}`)), HEALED)
    if (where === 'shown') tx.update(stateRef(), new FieldPath('foes', id), { ...foeFrom(heal ? { ...n, ...HEALED } : n), name })
    else tx.update(stateRef(), new FieldPath('foes', id), deleteField(), new FieldPath('foeTurns', id), deleteField())
  })
}
// Only what comes from their statblock, so a new name or initiative saved at the same moment is
// kept, and nobody just taken out of the fight comes back.
export const setFoe = (id: string, f: Foe) => runTransaction(db, async (tx) => {
  const now = ((await tx.get(stateRef())).data() as Encounter | undefined)?.foes[id]
  if (!now) return
  const { prone: _, resist: __, dodge: ___, side: ____, stand: _____, ...rest } = now
  tx.update(stateRef(), new FieldPath('foes', id), { ...rest, state: f.state, down: f.down, melee: f.melee, ranged: f.ranged, adversary: f.adversary, ...(f.prone && { prone: true }), ...(f.resist && { resist: f.resist }), ...(f.dodge && { dodge: f.dodge }), ...(f.side && { side: f.side }), ...(f.stand && { stand: f.stand }) })
})
export const dropFoe = (id: string) => updateDoc(stateRef(), new FieldPath('foes', id), deleteField())
export const renameFoe = (id: string, name: string) => updateDoc(stateRef(), new FieldPath('foes', id, 'name'), name)
export const foeInitiative = (id: string, score: Score) => updateDoc(stateRef(), new FieldPath('foes', id, 'init'), score)
export const foeDone = (id: string, done: boolean) => updateDoc(stateRef(), new FieldPath('foeTurns', id), done)

// `added` tells the access rules which slot this is, so they can check it's the player's to add.
export const playerInitiative = (key: string, who: string, score: Score) => updateDoc(stateRef(), new FieldPath('init', key), { who, ...score }, 'added', key)
export const dropInitiative = (key: string) => updateDoc(stateRef(), new FieldPath('init', key), deleteField(), new FieldPath('turns', key), deleteField(), new FieldPath('allies', key.replace(/^npc:/, '')), deleteField())
// How a lent NPC looks to everyone, while it has a slot.
export const setAlly = (id: string, ally: Foe) => runTransaction(db, async (tx) => {
  if (((await tx.get(stateRef())).data() as Encounter | undefined)?.init[`npc:${id}`]) tx.update(stateRef(), new FieldPath('allies', id), ally)
})
// Two players may tap at once; the first one gets the slot.
export const takeSlot = (slot: string, { who, key }: { who: string; key: string }) => runTransaction(db, async (tx) => {
  const taken = ((await tx.get(stateRef())).data() as Encounter).turns[slot]
  if (taken && (taken.key ?? key) !== key) throw new Error(`${taken.who} already has this turn`)
  tx.update(stateRef(), new FieldPath('turns', slot), { who, key, done: false })
})
export const endSlot = (slot: string, who: string, key?: string) => updateDoc(stateRef(), new FieldPath('turns', slot), { who, done: true, ...(key && { key }) })
export const reopenSlot = (slot: string) => updateDoc(stateRef(), new FieldPath('turns', slot), deleteField())
export const nextRound = (from: number) => runTransaction(db, async (tx) => {
  const e = (await tx.get(stateRef())).data() as Encounter
  if (e.round === from) tx.update(stateRef(), nextEncounterRound(e))
})

// Uses part of someone's turn, with whatever change of stance comes with it.
export interface Move extends Use { stance?: Omit<Stance, 'fight'>; strain?: number; aim?: number; clear?: EffectKind }
export const takeTurn = (kind: 'character' | 'npc', id: string, e: Pick<Encounter, 'id' | 'round'>, m: Move) => runTransaction(db, async (tx) => {
  const ref = doc(db, at(`${kind === 'npc' ? 'npcs' : 'sheets'}/${id}`)), data = (await tx.get(ref)).data() as Sheet | Npc
  const npc = kind === 'npc' ? data as Npc : null
  const { spent, strain: moved } = useTurn(spentNow(data.spent, e), m, npc?.kind === 'minion' ? 'action' : 'strain')
  const was: Stance = data.stance?.fight === e.id ? data.stance : { fight: e.id }
  const strain = moved + (m.strain ?? 0)
  const stance = Object.fromEntries(Object.entries({ ...afterUse(was, m, m.aim), ...m.stance }).filter(([, v]) => v)) as unknown as Stance
  const n = npc && strain ? hurt(npc, 0, strain) : null
  tx.update(ref, { spent, stance, ...(m.clear && data.effects && { effects: setEffect(data.effects, m.clear, null) }), ...(n ? { taken: n.taken, strainTaken: n.strainTaken } : !npc && strain ? { strain: Math.max(0, (data as Sheet).strain + strain) } : {}) })
})

// Pays for a dodge as the attack against them is rolled.
export const payDodge = (h: Pick<Hit, 'encounter' | 'by' | 'player' | 'attacker' | 'weapon' | 'kind' | 'target'>, n: number) => sendHit({ ...h, damage: 0, pierce: 0, stun: false, crit: null, effect: { kind: 'dodge', n } })

export const sendHit = (h: Hit) => addDoc(collection(db, at('combatHits')), { ...h, at: serverTimestamp() }).then((r) => r.id)

// A player character's numbers, for the GM's side only.
export async function pcStats(saved: Sheet) {
  const sheet = saved.doses?.length ? withDrugs(saved, { ...CLOCK, ...(await getDoc(doc(db, at('settings/medical')))).data() }) : saved
  const keys = sheet.specs.map((s) => s.key)
  const specs: Record<string, SpecInfo> = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await loadSpec(k)])))
  const d = derive(sheet, specs)
  return { soak: d.soak.value, melee: d.meleeDefense.value, ranged: d.rangedDefense.value, held: heldDefense(sheet.weapons).ranged, stance: sheet.stance, effects: sheet.effects, resist: resistance(nowChars(sheet).WIL, sheet.skills.DISC ?? 0), adversary: 0, durable: durable(sheet, specs), resolve: ranksOf(talentRanks(sheet, specs), 'RESOLVE'),
    skilled: skilledIn(talentRanks(sheet, specs).map((t) => ({ name: t.cell.name, ranks: t.ranks }))), spare: d.strain.value - sheet.strain,
    health: { wounds: sheet.wounds, mostWounds: d.wounds.value, strain: sheet.strain, mostStrain: d.strain.value, crits: sheet.crits, effects: sheet.effects } satisfies PcHealth }
}
export type PcStats = Awaited<ReturnType<typeof pcStats>>
// Keeps up with their sheet, so switching on Dodge reaches an attack window that's already open.
export const watchPc = (id: string, then: (s: PcStats) => void, failed: (e: Error) => void) => onSnapshot(doc(db, at(`sheets/${id}`)), (d) => { if (d.exists()) pcStats(d.data() as Sheet).then(then, failed) }, failed)
export const pcDefends = (s: PcStats, e: Encounter, name: string): Defender & { resist: string } => ({ ...defenseNow(s, s.stance, e, name), adversary: 0, resist: s.resist, prone: !!effectsNow(s.effects, e, name).prone, ...wardsNow(s.stance, e, s.spare, name) })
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
    const ref = doc(db, at(`${h.kind === 'pc' ? 'sheets' : 'npcs'}/${h.target}`))
    const target = await tx.get(ref)
    const bio = h.kind === 'pc' ? await tx.get(doc(db, at(`characters/${h.target}`))) : null
    const report = (what: string) => tx.set(doc(db, at(`rolls/${id}`)), { at: serverTimestamp(), by: h.by, player: h.player, who: h.attacker, what, faces: [], damage: null })
    tx.delete(hitRef)
    if (e?.id !== h.encounter || !target.exists() || (h.kind === 'foe' && !foe)) { report('That target is no longer in the fight.'); return }
    const landed = (what: string, change: Change) => {
      report(what)
      tx.set(doc(db, at(`gm/hits/list/${id}`)), { at: serverTimestamp(), kind: h.kind, target: h.target, text: `${h.attacker} ${what}`, change })
    }
    const who = foe?.name ?? (bio ?? target).get('name')
    if (h.effect) {
      const { kind, n } = h.effect, npc = h.kind === 'pc' ? null : target.data() as Npc, sheet = npc ? null : target.data() as Sheet
      const using = h.weapon && ` with ${h.weapon}`, none: Change = { wounds: 0, strain: 0, injury: null }
      if (kind === 'sunder') { landed(`sunders an item ${who} is holding${using}. It's damaged one step.`, none); return }
      if (kind === 'stun') {
        const now = npc && hurt(npc, 0, n), felt = npc ? n : lessStrain(n, stats!.resolve)
        tx.update(ref, now ? { taken: now.taken, strainTaken: now.strainTaken } : { strain: sheet!.strain + felt })
        landed(`stuns ${who}${using} for ${felt} strain.`, now ? { ...none, wounds: now.taken - npc!.taken, strain: now.strainTaken - npc!.strainTaken } : { ...none, strain: felt })
        return
      }
      if (kind === 'dodge') {
        const now = npc && hurt(npc, 0, n)
        tx.update(ref, now ? { taken: now.taken, strainTaken: now.strainTaken } : { strain: sheet!.strain + n })
        landed(`attacks${using}, and ${who} dodges for ${n} strain.`, now ? { ...none, wounds: now.taken - npc!.taken, strain: now.strainTaken - npc!.strainTaken } : { ...none, strain: n })
        return
      }
      const name = npc?.name ?? who, foeId = npc ? h.target : undefined, had = (npc ?? sheet!).effects
      tx.update(ref, { effects: addEffect(had, e, name, foeId, kind, n, { damage: h.damage, pierce: h.pierce }) })
      landed(`leaves ${who} ${kind}${kind === 'prone' ? '' : ` for ${n} round${n === 1 ? '' : 's'}`}${using}.`, { ...none, effect: { kind, was: effectsNow(had, e, name, foeId)[kind] ?? null } })
      return
    }
    let text: string, change: Change
    if (h.kind !== 'pc') {
      const n = target.data() as Npc, stopped = standing(n) ? stopHit(h, n.soak, skilledIn(n.talents), n.stance, h.encounter, spareStrain(n), n.kind !== 'nemesis') : null
      const o = hitNpc(stopped ? hurt(n, 0, stopped.cost) : n, stopped ? { ...h, damage: stopped.damage } : h, rows)
      tx.update(ref, { taken: o.npc.taken, strainTaken: o.npc.strainTaken, crits: o.npc.crits ?? [], ...shaken(o.npc.stance, o.dealt) })
      text = (stopped ? stopText(stopped) : '') + o.text
      change = { ...o.change, wounds: o.npc.taken - n.taken, strain: o.npc.strainTaken - n.strainTaken }
    } else {
      const s = target.data() as Sheet, stopped = stopHit(h, stats!.soak, stats!.skilled, s.stance, h.encounter, stats!.spare, false), cost = stopped?.cost ?? 0
      const o = hitPc({ ...s, strain: s.strain + cost }, stopped ? { ...h, damage: stopped.damage } : h, stats!.soak, stats!.durable, rows, stats!.resolve)
      tx.update(ref, { ...o.body, ...shaken(s.stance, o.dealt) })
      text = (stopped ? stopText(stopped) : '') + o.text
      change = { ...o.change, strain: o.change.strain + cost }
    }
    landed(`hits ${who}${h.weapon && ` with ${h.weapon}`}.${text}`, change)
  })
}

// Someone on fire takes the damage again as their turn starts. It goes in as an ordinary hit, so
// soak and Undo work the same. Marking the round keeps it to once a turn.
export const burn = (kind: 'character' | 'npc', id: string, name: string, e: Encounter, by: string, player: string) => runTransaction(db, async (tx) => {
  const ref = doc(db, at(`${kind === 'npc' ? 'npcs' : 'sheets'}/${id}`)), data = (await tx.get(ref)).data() as Sheet | Npc | undefined
  const on = effectsNow(data?.effects, e, kind === 'npc' ? (data as Npc).name : name, kind === 'npc' ? id : undefined).burning
  if (!on || on.burnt === e.round) return
  tx.update(ref, { effects: setEffect(data!.effects!, 'burning', { ...on, burnt: e.round }) })
  const h: Hit = { encounter: e.id, by, player, attacker: 'Burn damage', weapon: '', kind: kind !== 'npc' ? 'pc' : e.foes[id] ? 'foe' : 'ally', target: id, damage: on.damage ?? 0, pierce: on.pierce ?? 0, stun: false, crit: null }
  tx.set(doc(collection(db, at('combatHits'))), { ...h, at: serverTimestamp() })
})

// Takes back exactly what one hit did, and leaves anything that happened since.
export const undoHit = (id: string) => runTransaction(db, async (tx) => {
  const done = doc(db, at(`gm/hits/list/${id}`)), feed = doc(db, at(`rolls/${id}`))
  const h = (await tx.get(done)).data() as Applied | undefined
  if (!h) return
  const ref = doc(db, at(`${h.kind === 'pc' ? 'sheets' : 'npcs'}/${h.target}`))
  const target = await tx.get(ref), said = await tx.get(feed)
  if (target.exists()) {
    const had = (target.data() as Npc | Sheet).effects, fx = h.change.effect && had ? { effects: setEffect(had, h.change.effect.kind, h.change.effect.was) } : {}
    if (h.kind !== 'pc') {
      const n = target.data() as Npc, b = takeBack({ wounds: n.taken, strain: n.strainTaken, crits: (n.crits ?? []) as Injury[] }, h.change)
      tx.update(ref, { taken: b.wounds, strainTaken: b.strain, crits: b.crits, ...fx })
    } else {
      const s = target.data() as Sheet
      tx.update(ref, { ...takeBack(s, h.change), ...fx })
    }
  }
  if (said.exists()) tx.set(feed, { ...said.data(), what: `${said.get('what')} (undone)` })
  tx.delete(done)
})
