// Treatments. A player can't open anyone else's sheet, so the GM's app does the healing: it
// looks the patient over, says what each check would take, and applies the roll.
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, increment, runTransaction, serverTimestamp, setDoc, type Timestamp, type Transaction, updateDoc } from 'firebase/firestore'
import { at } from './campaign'
import { db } from './firebase'
import { clearPassed } from './passActions'
import { lookAround } from './sceneActions'
import type { Bio } from './model'
import { derive, type Gear, type Sheet, type SpecInfo, talentRanks } from './rules/character'
import { type Often, setUsed } from './rules/usedTalents'
import {
  type Body, type CareChange, type CheckRoll, CLOCK, type Clock, type ForceHeal, giveCheck, giveDose, giveForce, type Healer, isDroid, type Kit, type Method, METHODS, npcIsDroid, options, type Option, canRecover, fightOver, slept,
  type Patient, putBack, ranksIn, takeBackCare, TALENTS, useOne, wrongMethod,
} from './rules/medicine'
import { hurt, maxWounds, type Npc } from './rules/npc'
import { loadSpec } from './useCharacters'

export interface Who { kind: 'pc' | 'npc'; id: string }
export interface Ask { by: string; player: string; healer: Who; patient: Who; method: Method; kit: Kit; steady: boolean; force?: ForceHeal }
// asked: waiting for the GM's app. ready: the player can roll. rolled: waiting again. done: finished or refused.
export interface Treatment extends Ask {
  at: Timestamp | null; state: 'asked' | 'ready' | 'rolled' | 'done'
  options?: Option[]; pick?: string; roll?: CheckRoll
  ok?: boolean; text?: string
}
export interface CareLog { at: Timestamp; text: string; patient: Who; healer: Who; change: CareChange; cost: number; used?: Gear; alert?: string; shown: boolean }

const ref = (id: string) => doc(db, at(`treatments/${id}`))
const clockRef = () => doc(db, at('settings/medical'))
const logRef = (id: string) => doc(db, at(`gm/care/list/${id}`))
const recordOf = (w: Who) => doc(db, at(`${w.kind === 'pc' ? 'sheets' : 'npcs'}/${w.id}`))
const same = (a: Who, b: Who) => a.kind === b.kind && a.id === b.id
const MASTER_DOCTOR = 2 // strain
const STALE = 10 * 60_000

export const ask = (a: Ask) => addDoc(collection(db, at('treatments')), { ...a, at: serverTimestamp(), state: 'asked' }).then((r) => r.id)
export const sendRoll = (id: string, pick: string, { success, advantage, triumph, despair }: CheckRoll) =>
  updateDoc(ref(id), { state: 'rolled', pick, roll: { success, advantage, triumph, despair } })
export const drop = (id: string) => deleteDoc(ref(id))

// The GM's calendar. A new day is also a new scene.
export const newScene = () => setDoc(clockRef(), { scene: increment(1), over: increment(1), due: false }, { merge: true })
export const endSession = () => Promise.all([setDoc(clockRef(), { scene: increment(1), over: increment(1), session: increment(1), due: false }, { merge: true }), clearPassed()])
export const passDays = (n: number, rested: string[]) => runTransaction(db, async (tx) => {
  const c: Clock = { ...CLOCK, ...(await tx.get(clockRef())).data() }
  const sheets = await Promise.all(rested.map((id) => tx.get(doc(db, at(`sheets/${id}`)))))
  tx.set(clockRef(), { day: c.day + n, scene: c.scene + 1, over: (c.over ?? 0) + 1, session: c.session ?? 0 })
  for (const s of sheets) if (s.exists()) tx.update(s.ref, slept(s.data() as Sheet, n))
})
// Checks a talent off until the session or scene ends, or clears it.
export const markTalent = (id: string, key: string, often: Often, on: boolean) => runTransaction(db, async (tx) => {
  const sheet = doc(db, at(`sheets/${id}`)), c: Clock = { ...CLOCK, ...(await tx.get(clockRef())).data() }
  tx.update(sheet, { usedTalents: setUsed(((await tx.get(sheet)).data() as Sheet).usedTalents, c, key, often, on) })
})
// The fights going on. A combat simulation isn't a real one, so it holds nothing up.
export async function fightsOn(except = '') {
  const [all, drill] = await Promise.all([getDocs(collection(db, at('combat'))), getDoc(doc(db, at('gm/drill')))])
  return all.docs.map((d) => d.id).filter((id) => id !== except && !(id === 'ship' && drill.exists()))
}
// Everyone can catch their breath, once no fight is left. The GM's own button doesn't wait.
export const lastFightOver = async (fresh: boolean) => encounterOver(fresh, (await fightsOn()).length > 0)
export const encounterOver = (fresh: boolean, others = false) => runTransaction(db, async (tx) => {
  tx.set(clockRef(), fightOver({ ...CLOCK, ...(await tx.get(clockRef())).data() }, others, fresh))
})
// One strain back for each success, once per encounter.
export const recover = (id: string, successes: number, extra = 0) => runTransaction(db, async (tx) => {
  const sheet = doc(db, at(`sheets/${id}`))
  const c = { ...CLOCK, ...(await tx.get(clockRef())).data() }, s = (await tx.get(sheet)).data() as Sheet
  if (!canRecover(c, s.recovered)) throw new Error('They have already caught their breath')
  tx.update(sheet, { strain: Math.max(0, s.strain - Math.max(0, successes) - extra), recovered: c.scene })
})

type Specs = Record<string, SpecInfo>
async function specsFor(...people: Who[]): Promise<Specs> {
  const sheets = await Promise.all(people.filter((w) => w.kind === 'pc').map(async (w) => (await getDoc(recordOf(w))).data() as Sheet | undefined))
  const keys = [...new Set(sheets.flatMap((s) => s?.specs.map((x) => x.key) ?? []))]
  return Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await loadSpec(k)])))
}

// Everyone a treatment involves, as they are right now.
async function look(tx: Transaction, t: Ask, specs: Specs) {
  const self = same(t.healer, t.patient)
  const [clock, around, patientDoc, healerDoc, patientBio, healerBio] = await Promise.all([
    tx.get(clockRef()), lookAround(tx), tx.get(recordOf(t.patient)), tx.get(recordOf(t.healer)),
    t.patient.kind === 'pc' ? tx.get(doc(db, at(`characters/${t.patient.id}`))) : null, t.healer.kind === 'pc' ? tx.get(doc(db, at(`characters/${t.healer.id}`))) : null,
  ])
  if (!patientDoc.exists() || !healerDoc.exists()) return null
  const name = (w: Who, data: unknown, bio: Bio | undefined) => (w.kind === 'pc' ? bio?.name ?? 'Someone' : around.seen[w.id] ?? (data as Npc).name)
  const unseen = (w: Who, data: unknown) => w.kind === 'npc' && around.unseen(w.id, data as Npc)

  let patient: Patient, alert = '', disguised = false
  if (t.patient.kind === 'pc') {
    const s = patientDoc.data() as Sheet, seems = isDroid((patientBio?.data() as Bio | undefined)?.species ?? '')
    const truly = s.trueSpecies ? isDroid(s.trueSpecies) : seems
    disguised = seems !== truly
    // Anyone else treats them as what they appear to be. Only the GM is told otherwise.
    if (disguised && !self) alert = `They're really ${s.trueSpecies}, so decide whether this should have worked.`
    patient = { droid: self ? truly : seems, wounds: s.wounds, limit: derive(s, specs).wounds.value, strain: s.strain, crits: s.crits, care: s.care ?? {} }
  } else {
    const n = patientDoc.data() as Npc
    patient = { droid: npcIsDroid(n), wounds: n.taken, limit: maxWounds(n), strain: n.kind === 'nemesis' ? n.strainTaken : 0, crits: n.crits ?? [], care: n.care ?? {} }
  }

  const list = t.healer.kind === 'npc' ? (healerDoc.data() as Npc).talents
    : [...talentRanks(healerDoc.data() as Sheet, specs).map(({ cell, ranks }) => ({ name: `${cell.name} ${ranks}`.replace(/ 1$/, '') })), ...((healerDoc.data() as Sheet).abilities ?? []).map((a) => ({ name: a.name }))]
  const healer: Healer = {
    self, kit: t.kit, steady: t.steady && t.method === 'medicine' && ranksIn(list, TALENTS.steady) > 0,
    surgeon: ranksIn(list, TALENTS.surgeon), physician: ranksIn(list, TALENTS.physician), stim: ranksIn(list, TALENTS.stim),
  }
  return {
    clock: { ...CLOCK, ...clock.data() } as Clock, patient, healer, alert, self,
    quiet: disguised && self, hidden: unseen(t.patient, patientDoc.data()) || unseen(t.healer, healerDoc.data()),
    healerName: name(t.healer, healerDoc.data(), healerBio?.data() as Bio | undefined), patientName: name(t.patient, patientDoc.data(), patientBio?.data() as Bio | undefined),
    gear: t.healer.kind === 'pc' ? (healerDoc.data() as Sheet).gear : null, patientData: patientDoc.data(), healerData: healerDoc.data(),
  }
}

// What to save for someone after healing, less any strain the treatment cost them.
function saved(w: Who, data: unknown, b: Body, cost: number) {
  if (w.kind === 'pc') return { wounds: b.wounds, strain: Math.max(0, b.strain + cost), crits: b.crits, care: b.care }
  const n = hurt({ ...(data as Npc), taken: b.wounds, strainTaken: b.strain }, 0, cost)
  return { taken: n.taken, strainTaken: n.strainTaken, crits: b.crits, care: b.care }
}
function tired(w: Who, data: unknown, cost: number) {
  if (w.kind === 'pc') return { strain: Math.max(0, (data as Sheet).strain + cost) }
  const n = hurt(data as Npc, 0, cost)
  return { taken: n.taken, strainTaken: n.strainTaken }
}

// Runs in the GM's app for each request, and again once it has been rolled. The record's state
// changes in the same step, so two open tabs can't both act on it.
export async function attend(id: string) {
  const first = (await getDoc(ref(id))).data() as Treatment | undefined
  if (!first || (first.state !== 'asked' && first.state !== 'rolled')) return
  const specs = await specsFor(first.patient, first.healer)
  await runTransaction(db, async (tx) => {
    const t = (await tx.get(ref(id))).data() as Treatment | undefined
    if (!t || t.state !== first.state) return
    const refuse = (text: string) => { tx.update(ref(id), { state: 'done', ok: false, text }) }
    // One left from before the GM's app was open shouldn't surprise anyone later.
    if (t.at && Date.now() - t.at.toMillis() > STALE) return refuse('This took too long, so nothing happened. Try again.')
    const now = await look(tx, t, specs)
    if (!now) return refuse('They could not be found.')
    const { patient, healer, clock } = now, method = METHODS[t.method]
    const wrong = t.force ? '' : wrongMethod(t.method, patient.droid)
    if (wrong) return refuse(wrong)

    if (t.state === 'asked' && method.skill) { tx.update(ref(id), { state: 'ready', options: options(patient, healer, clock) }); return }

    const treated = t.force ? giveForce(patient, t.force, clock) : t.method === 'stimpack' || t.method === 'patch' ? giveDose(patient, healer, t.method, clock) : giveCheck(patient, healer, t.pick ?? '', t.roll!, clock)
    if (typeof treated === 'string') return refuse(treated)
    // NPC gear is free text, so only characters use up what they carry.
    let used: Gear | undefined
    if (method.item && now.gear && !t.force) {
      const left = useOne(now.gear, method.item)
      if (!left) return refuse(`No ${method.noun} left to use.`)
      used = now.gear.find((g) => method.item!.test(g.name) && g.quantity > 0)
      tx.update(recordOf(t.healer), { gear: left })
    }
    const cost = healer.steady ? MASTER_DOCTOR : 0
    tx.update(recordOf(t.patient), saved(t.patient, now.patientData, treated.body, now.self ? cost : 0))
    if (cost && !now.self) tx.update(recordOf(t.healer), tired(t.healer, now.healerData, cost))

    const whom = now.self ? 'themself' : now.patientName
    const what = `${t.force ? `uses the Force on ${whom}` : t.method === 'stimpack' ? `uses a stimpack on ${whom}` : t.method === 'patch' ? `uses a repair patch on ${whom}` : `treats ${whom}`}: ${treated.text}.`
    if (!now.quiet) tx.set(doc(db, at(now.hidden ? `gm/rolls/list/${id}` : `rolls/${id}`)), { at: serverTimestamp(), player: t.player, who: now.healerName, what, faces: [], damage: null })
    tx.set(logRef(id), {
      at: serverTimestamp(), text: `${now.healerName} ${what}`, patient: t.patient, healer: t.healer, change: treated.change, cost, shown: !now.quiet && !now.hidden,
      ...(used && { used }), ...(now.alert && { alert: now.alert }),
    })
    tx.update(ref(id), { state: 'done', ok: true, text: `${what[0].toUpperCase()}${what.slice(1)}` })
  })
}

// Takes back exactly what one treatment did, and leaves anything that happened since.
export const undoCare = (id: string) => runTransaction(db, async (tx) => {
  const entry = (await tx.get(logRef(id))).data() as CareLog | undefined
  if (!entry) return
  const feed = doc(db, at(`${entry.shown ? 'rolls' : 'gm/rolls/list'}/${id}`)), self = same(entry.patient, entry.healer)
  const [patient, healer, said] = await Promise.all([tx.get(recordOf(entry.patient)), tx.get(recordOf(entry.healer)), tx.get(feed)])
  if (patient.exists()) {
    const s = patient.data() as Sheet, n = patient.data() as Npc
    const now: Body = entry.patient.kind === 'pc' ? { wounds: s.wounds, strain: s.strain, crits: s.crits, care: s.care ?? {} } : { wounds: n.taken, strain: n.strainTaken, crits: n.crits ?? [], care: n.care ?? {} }
    tx.update(patient.ref, saved(entry.patient, patient.data(), takeBackCare(now, entry.change), self ? -entry.cost : 0))
  }
  if (healer.exists()) {
    if (entry.cost && !self) tx.update(healer.ref, tired(entry.healer, healer.data(), -entry.cost))
    if (entry.used) tx.update(healer.ref, { gear: putBack((healer.data() as Sheet).gear, entry.used) })
  }
  if (said.exists()) tx.update(feed, { what: `${said.get('what')} (undone)` })
  tx.delete(logRef(id))
})
