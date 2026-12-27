// Every change the console makes to the database, in one place. GM actions write under the
// campaign; the access rules decide who may make each one.
import {
  addDoc, arrayRemove, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore'
import { at } from './campaign'
import { db } from './firebase'
import type { Craft, Crit, DutyStatus, PowerSpend, Ship, ZoneId } from './model'
import { playSound } from './sound'
import { adjust, endCombat, hitCraft, nextRound, repairZone, startCombat } from './rules/combat'
import { canSpend } from './rules/power'
import { applyHit, type HitResult } from './rules/zones'

const shipRef = () => doc(db, at('ship/state'))

export async function log(who: string, what: string) {
  await addDoc(collection(db, at('log')), { at: serverTimestamp(), who, what })
}

// Change the ship inside a transaction, so two quick clicks can't overwrite each other.
async function changeShip(fn: (s: Ship) => Ship) {
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(shipRef())
    const next = fn(snap.data() as Ship)
    tx.set(shipRef(), next)
    return next
  })
}

export async function recordHit(who: string, zone: ZoneId, damage: number): Promise<HitResult> {
  let result!: HitResult
  await changeShip((s) => { result = applyHit(s, zone, damage); return result.ship })
  await log(who, `Hit ${zone} for ${damage}${result.zoneDisabled ? `; ${zone} zone knocked out` : ''}${result.shipLost ? '; SHIP LOST' : ''}`)
  return result
}

export const adjustHull = (who: string, delta: number) =>
  changeShip((s) => ({ ...s, hullTrauma: adjust(s.hullTrauma, delta, s.hullThreshold) })).then(() => log(who, `Hull trauma ${delta > 0 ? '+' : ''}${delta}`))

export const adjustStrain = (who: string, delta: number) =>
  changeShip((s) => ({ ...s, systemStrain: adjust(s.systemStrain, delta, s.strainThreshold) })).then(() => log(who, `System strain ${delta > 0 ? '+' : ''}${delta}`))

export const repair = (who: string, zone: ZoneId, amount: number) =>
  changeShip((s) => repairZone(s, zone, amount)).then(() => log(who, `Repaired ${zone} +${amount}`))

// The klaxon sounds only when the alert goes on. A missing sound never stops the alert itself.
export async function setRedAlert(on: boolean) {
  await updateDoc(shipRef(), { redAlert: on })
  if (on) playSound('red-alert').catch((e) => console.warn('Sound not sent:', e))
}

export const setSystem = (who: string, zone: ZoneId, system: string, online: boolean) =>
  updateDoc(shipRef(), { [`zones.${zone}.systems.${system}.online`]: online }).then(() => log(who, `${system} ${online ? 'online' : 'offline'}`))

export const setWeaponOnline = (who: string, id: string, online: boolean) =>
  updateDoc(shipRef(), { [`weapons.${id}.online`]: online }).then(() => log(who, `${id} ${online ? 'online' : 'offline'}`))

export const adjustAmmo = (id: string, delta: number) =>
  changeShip((s) => {
    const w = s.weapons[id]
    if (w.maxAmmo === null) return s
    return { ...s, weapons: { ...s.weapons, [id]: { ...w, ammo: Math.min(w.maxAmmo, Math.max(0, (w.ammo ?? 0) + delta)) } } }
  })

export const addCrit = (who: string, crit: Crit) =>
  changeShip((s) => ({ ...s, crits: [...s.crits, crit] })).then(() => log(who, `Critical hit: ${crit.name}`))

export const removeCrit = (who: string, index: number) =>
  changeShip((s) => ({ ...s, crits: s.crits.filter((_, i) => i !== index) })).then(() => log(who, 'Critical hit repaired'))

export const setPowerPool = (pool: number) =>
  changeShip((s) => ({ ...s, power: { pool: Math.max(0, pool), spent: s.power.spent } }))

// Combat. Each round clears every team's "acted" flag.
async function resetActed() {
  const teams = await getDocs(collection(db, at('departments')))
  const batch = writeBatch(db)
  teams.forEach((t) => batch.update(t.ref, { acted: false }))
  await batch.commit()
}
export const beginCombat = (who: string) => changeShip(startCombat).then(resetActed).then(() => log(who, 'Combat started'))
export const advanceRound = (who: string) => changeShip(nextRound).then(resetActed).then(() => log(who, 'Next round'))
export const finishCombat = (who: string) => changeShip(endCombat).then(resetActed).then(() => log(who, 'Combat ended'))

export const setRapport = (station: string, team: string, r: { boost: number; setback: number }) => updateDoc(doc(db, at(`stations/${station}`)), { [`rapport.${team}`]: r })

// Players: mark their own team acted, and the Engineer spends power tokens.
export const setActed = (dept: string, acted: boolean) => updateDoc(doc(db, at(`departments/${dept}`)), { acted })

export async function spendPower(spend: PowerSpend) {
  return runTransaction(db, async (tx) => {
    const s = (await tx.get(shipRef())).data() as Ship
    if (!canSpend(s.power.pool, s.power.spent, spend)) throw new Error('Not enough power tokens')
    tx.update(shipRef(), { power: { pool: s.power.pool, spent: [...s.power.spent, spend] } })
  })
}
export async function undoPower(index: number) {
  return runTransaction(db, async (tx) => {
    const s = (await tx.get(shipRef())).data() as Ship
    tx.update(shipRef(), { power: { pool: s.power.pool, spent: s.power.spent.filter((_, i) => i !== index) } })
  })
}

// Crew and small craft.
export const setDuty = (who: string, serviceId: string, name: string, status: DutyStatus) =>
  updateDoc(doc(db, at(`crew/${serviceId}`)), { dutyStatus: status }).then(() => log(who, `${name}: ${status}`))

export const setTeamZone = (dept: string, zone: ZoneId) => updateDoc(doc(db, at(`departments/${dept}`)), { currentZone: zone })

export async function changeCraft(who: string, id: string, fn: (c: Craft) => Craft, what: string) {
  const ref = doc(db, at(`craft/${id}`))
  await runTransaction(db, async (tx) => { tx.set(ref, fn((await tx.get(ref)).data() as Craft)) })
  await log(who, `${id}: ${what}`)
}
export const damageCraft = (who: string, id: string, hull: number, strain: number) =>
  changeCraft(who, id, (c) => hitCraft(c, hull, strain), `hull ${hull >= 0 ? '+' : ''}${hull}, strain ${strain >= 0 ? '+' : ''}${strain}`)

// Messages: one per player, keyed by their email. An empty text clears it.
export const sendMessage = (email: string, text: string) =>
  text.trim() ? setDoc(doc(db, at(`messages/${email}`)), { text: text.trim(), at: serverTimestamp() }) : deleteDoc(doc(db, at(`messages/${email}`)))

// Drill mode (design plan, section 8). Starting a drill saves the real ship, teams, crew and
// craft in the GM-only area; the drill then runs on the normal records, so players see nothing
// different. Ending it puts the saved copy back.
const DRILL_PARTS = ['departments', 'crew', 'craft'] as const

export async function startDrill(who: string) {
  const flag = doc(db, at('gm/drill'))
  if ((await getDoc(flag)).exists()) throw new Error('A drill is already running')
  const batch = writeBatch(db)
  batch.set(doc(db, at('gm/drill/ship/state')), (await getDoc(shipRef())).data()!)
  for (const part of DRILL_PARTS) {
    const docs = await getDocs(collection(db, at(part)))
    docs.forEach((d) => batch.set(doc(db, at(`gm/drill/${part}/${d.id}`)), d.data()))
  }
  batch.set(flag, { active: true, startedAt: serverTimestamp(), by: who })
  await batch.commit()
  await addDoc(collection(db, at('gm/drill/log')), { at: serverTimestamp(), who, what: 'Drill started' })
}

export async function endDrill(who: string) {
  const flag = doc(db, at('gm/drill'))
  if (!(await getDoc(flag)).exists()) throw new Error('No drill is running')
  const restore = writeBatch(db)
  restore.set(shipRef(), (await getDoc(doc(db, at('gm/drill/ship/state')))).data()!)
  const cleanup = writeBatch(db)
  cleanup.delete(doc(db, at('gm/drill/ship/state')))
  for (const part of DRILL_PARTS) {
    const saved = await getDocs(collection(db, at(`gm/drill/${part}`)))
    saved.forEach((d) => { restore.set(doc(db, at(`${part}/${d.id}`)), d.data()); cleanup.delete(d.ref) })
  }
  await restore.commit()
  const drillLog = await getDocs(collection(db, at('gm/drill/log')))
  drillLog.forEach((d) => cleanup.delete(d.ref))
  cleanup.delete(flag)
  await cleanup.commit()
  await log(who, 'Drill ended; real ship restored')
}

// Logistics.
const logisticsRef = () => doc(db, at('logistics/state'))

export async function hyperspaceJump(who: string) {
  const { jump } = await import('./rules/fuel')
  await runTransaction(db, async (tx) => {
    const l = (await tx.get(logisticsRef())).data() as import('./model').Logistics
    const r = jump(l.fuel)
    if (!r.ok) throw new Error('Not enough hypermatter fuel to jump')
    tx.update(logisticsRef(), { fuel: r.fuel })
  })
  await log(who, 'Hyperspace jump (fuel -5%)')
}

export const setFuel = (who: string, fuel: number) =>
  updateDoc(logisticsRef(), { fuel: Math.max(0, Math.min(100, fuel)) }).then(() => log(who, `Fuel set to ${fuel}%`))

export async function adjustSupply(index: number, delta: number) {
  await runTransaction(db, async (tx) => {
    const l = (await tx.get(logisticsRef())).data() as import('./model').Logistics
    const supplies = l.supplies.map((s, i) => (i === index ? { ...s, stock: Math.max(0, Math.min(s.capacity, s.stock + delta)) } : s))
    tx.update(logisticsRef(), { supplies })
  })
}

export const saveCargo = (id: string, item: import('./rules/logistics').CargoItem) => setDoc(doc(db, at(`cargo/${id}`)), item)
export const removeCargo = (id: string) => deleteDoc(doc(db, at(`cargo/${id}`)))
export const saveCaptive = (id: string, c: import('./model').Captive) => setDoc(doc(db, at(`captives/${id}`)), c)

// Downtime threads.
export const pickThread = (email: string, pick: import('./model').Pick) =>
  setDoc(doc(db, at(`picks/${email}`)), { ...pick, at: serverTimestamp() })
export const clearPick = (email: string) => deleteDoc(doc(db, at(`picks/${email}`)))

export async function changeThread(who: string, id: string, fn: (t: import('./model').Thread) => import('./model').Thread, what: string) {
  const ref = doc(db, at(`threads/${id}`))
  await runTransaction(db, async (tx) => { tx.set(ref, fn((await tx.get(ref)).data() as import('./model').Thread)) })
  await log(who, `${id}: ${what}`)
}

// Backups: the GM downloads the whole campaign, GM records included, as one JSON file.
const BACKUP_PARTS = ['members', 'ship', 'departments', 'crew', 'craft', 'logistics', 'cargo', 'captives', 'threads', 'picks', 'messages', 'log', 'characters', 'sheets', 'notes', 'npcs', 'npcBios', 'rolls', 'stations', 'drafts', 'settings']

export async function downloadBackup(campaignName: string) {
  const out: Record<string, Record<string, unknown>> = {}
  for (const part of BACKUP_PARTS) {
    const snap = await getDocs(collection(db, at(part)))
    out[part] = {}
    snap.forEach((d) => { out[part][d.id] = d.data() })
  }
  const drill = await getDoc(doc(db, at('gm/drill')))
  out.gm = drill.exists() ? { drill: drill.data() } : {}
  const blob = new Blob([JSON.stringify(out, (_k, v) => (v && typeof v === 'object' && 'toDate' in v ? v.toDate().toISOString() : v), 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${campaignName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
}

// Character sheets. A player may change only the fields the access rules allow; ranks,
// talents and XP go through a request that the GM approves.
type SheetT = import('./rules/character').Sheet
type RequestT = import('./rules/character').Request
export type OwnFields = Partial<Pick<SheetT, 'wounds' | 'strain' | 'crits' | 'credits' | 'weapons' | 'gear' | 'background' | 'drives'>>
const sheetRef = (id: string) => doc(db, at(`sheets/${id}`))

export const updateSheet = (id: string, fields: OwnFields) => updateDoc(sheetRef(id), fields)
export const updateBio = (id: string, fields: { appearance?: string; background?: string }) => updateDoc(doc(db, at(`characters/${id}`)), fields)
export const saveNotes = (id: string, text: string) => setDoc(doc(db, at(`notes/${id}`)), { text })

// Wounds and strain move inside a transaction, so quick clicks all count.
export const bump = (id: string, field: 'wounds' | 'strain', delta: number) =>
  runTransaction(db, async (tx) => {
    const s = (await tx.get(sheetRef(id))).data() as SheetT
    tx.update(sheetRef(id), { [field]: Math.max(0, s[field] + delta) })
  })

async function changeRequests(id: string, fn: (r: RequestT[]) => RequestT[]) {
  await runTransaction(db, async (tx) => {
    const s = (await tx.get(sheetRef(id))).data() as SheetT
    tx.update(sheetRef(id), { requests: fn(s.requests) })
  })
}
export const addRequest = (id: string, r: RequestT) => changeRequests(id, (list) => [...list, r])
export const dropRequest = (id: string, requestId: string) => changeRequests(id, (list) => list.filter((r) => r.id !== requestId))

export async function approveRequest(who: string, id: string, requestId: string, what: string, data: import('./rules/character').GameData) {
  const { applyRequest } = await import('./rules/character')
  let cost = 0
  const added = await runTransaction(db, async (tx) => {
    const s = (await tx.get(sheetRef(id))).data() as SheetT
    const r = s.requests.find((x) => x.id === requestId)
    if (!r) throw new Error('That request is gone')
    const done = applyRequest(s, r, data)
    cost = done.cost
    tx.set(sheetRef(id), done.sheet)
    if (r.kind === 'spec') tx.update(doc(db, at(`characters/${id}`)), { specs: done.sheet.specs.map((x) => data.specs[x.key]?.name ?? x.key) })
    return done.sheet
  })
  await log(who, `${id}: approved ${what} for ${cost} XP (${added.xpAvailable} left)`)
}

export async function awardXp(who: string, id: string, amount: number) {
  await runTransaction(db, async (tx) => {
    const s = (await tx.get(sheetRef(id))).data() as SheetT
    tx.update(sheetRef(id), { xpTotal: s.xpTotal + amount, xpAvailable: s.xpAvailable + amount })
  })
  await log(who, `${id}: ${amount} XP awarded`)
}

export const assignPlayer = (who: string, id: string, email: string) =>
  updateDoc(sheetRef(id), { owner: email }).then(() => log(who, `${id}: sheet ${email ? 'given to a player' : 'unassigned'}`))

// NPC statblocks. Only the GM can read them. Sharing one writes a separate public card with
// just the name, role and blurb, so nothing else can reach a player.
type NpcT = import('./rules/npc').Npc
const npcNote = (id: string) => doc(db, at(`gm/npcNotes/list/${id}`))
export async function saveNpc(id: string, n: NpcT, notes: string) {
  const batch = writeBatch(db)
  batch.set(doc(db, at(`npcs/${id}`)), n)
  if (notes.trim()) batch.set(npcNote(id), { text: notes })
  else batch.delete(npcNote(id))
  const card = doc(db, at(`npcBios/${id}`))
  if (n.shared) batch.set(card, { name: n.name, role: n.role, blurb: n.blurb })
  else batch.delete(card)
  await batch.commit()
}
export async function removeNpc(id: string) {
  const batch = writeBatch(db)
  batch.delete(doc(db, at(`npcs/${id}`)))
  batch.delete(npcNote(id))
  batch.delete(doc(db, at(`npcBios/${id}`)))
  await batch.commit()
}
export const hurtNpc = (id: string, wounds: number, strain: number) =>
  runTransaction(db, async (tx) => {
    const { hurt } = await import('./rules/npc')
    const ref = doc(db, at(`npcs/${id}`))
    const next = hurt((await tx.get(ref)).data() as NpcT, wounds, strain)
    tx.update(ref, { taken: next.taken, strainTaken: next.strainTaken })
  })
// Lending: one player runs the NPC until the GM takes it back.
export const lendNpc = (id: string, email: string) => updateDoc(doc(db, at(`npcs/${id}`)), { player: email })
export async function handOut(copies: NpcT[]) {
  const batch = writeBatch(db)
  for (const n of copies) batch.set(doc(collection(db, at('npcs'))), n)
  await batch.commit()
}
// Handed-out copies are deleted; lent originals come back as they are, wounds and all.
export async function takeBackNpcs(npcs: Record<string, NpcT>) {
  const batch = writeBatch(db)
  for (const [id, n] of Object.entries(npcs)) {
    if (n.temp) batch.delete(doc(db, at(`npcs/${id}`)))
    else if (n.player) batch.update(doc(db, at(`npcs/${id}`)), { player: '' })
  }
  await batch.commit()
}
export const healNpc = (id: string) => updateDoc(doc(db, at(`npcs/${id}`)), { taken: 0, strainTaken: 0 })

// What players can take without paying. Only the GM may write settings.
export async function setInArmory(who: string, part: 'weapons' | 'gear', name: string, on: boolean) {
  await setDoc(doc(db, at('settings/armory')), { [part]: on ? arrayUnion(name) : arrayRemove(name) }, { merge: true })
  await log(who, on ? `Put ${name} in the armory` : `Took ${name} out of the armory`)
}

// Character creation. A player writes only their own draft; the GM turns it into a character.
type DraftRecordT = import('./useCharacters').DraftRecord
const draftRef = (id: string) => doc(db, at(`drafts/${id}`))
export async function startDraft(owner: string, player: string, draft: import('./rules/creation').Draft) {
  const ref = doc(collection(db, at('drafts')))
  await setDoc(ref, { owner, player, submitted: false, draft } satisfies DraftRecordT)
  return ref.id
}
export const saveDraft = (id: string, draft: import('./rules/creation').Draft) => updateDoc(draftRef(id), { draft })
export const submitDraft = (id: string, submitted: boolean) => updateDoc(draftRef(id), { submitted })
export const deleteDraft = (id: string) => deleteDoc(draftRef(id))

export async function addCharacter(who: string, draftId: string, id: string, bio: import('./model').Bio, sheet: SheetT) {
  await runTransaction(db, async (tx) => {
    const character = doc(db, at(`characters/${id}`))
    const [had, draft] = [await tx.get(character), await tx.get(draftRef(draftId))]
    if (had.exists()) throw new Error('A character with that name was just added. Try again.')
    if (!draft.exists()) throw new Error('This draft is gone. It may already have been added.')
    tx.set(character, bio)
    tx.set(sheetRef(id), sheet)
    tx.delete(draftRef(draftId))
  })
  await log(who, `Added ${bio.name} to the party`)
}
