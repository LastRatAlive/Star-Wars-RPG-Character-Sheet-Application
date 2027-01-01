// Every change the console makes to the database, in one place. GM actions write under the
// campaign; the access rules decide who may make each one.
import { changeSample, changeSampleSheet, SAMPLE } from './sample'
import {
  addDoc, arrayRemove, arrayUnion, collection, deleteDoc, deleteField, doc, getDoc, getDocs, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore'
import { at, campaignPath } from './campaign'
import { effect, type GmObligation, isD100, isLocked, NO_SECRETS, type Obligation, type ObligationChange, type ObligationRequest, partyTotal, requested, resolve, type SecretObligation, setValue, table } from './rules/obligation'
import { db } from './firebase'
import { breakSystem, critCraft, type CritRow, critShip, healInjury, type Injury, repairCrit } from './rules/crits'
import type { Arc, Craft, Crit, DutyStatus, PowerSpend, Rapport, Ship, ZoneId } from './model'
import { playSound } from './sound'
import { HANGAR_SIZE, movedTo, noDock, type Place, PLACES, placeOf } from './rules/hangar'
import { adjust, endCombat, hitCraft, nextRound, repairZone, startCombat } from './rules/combat'
import { destinyShift } from './rules/morality'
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

export const wakeSystems = (who: string, list: { zone: ZoneId; id: string; name: string }[]) =>
  updateDoc(shipRef(), Object.fromEntries(list.map((s) => [`zones.${s.zone}.systems.${s.id}.online`, true]))).then(() => log(who, `${list.map((s) => s.name).join(', ')} online`))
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
export const rollShipCrit = (who: string, row: CritRow, total: number, zone: ZoneId, arc: Arc) =>
  changeShip((s) => critShip(s, row, total, zone, arc)).then(() => log(who, `Critical hit on ${zone}: ${row.name} (${total})`))
export const breakShipSystem = (who: string, at: number, zone: ZoneId, id: string) =>
  changeShip((s) => breakSystem(s, at, zone, id)).then(() => log(who, `Critical hit took ${id} offline`))
export const addCraftCrit = (who: string, id: string, row: CritRow, total: number, arc: Arc) =>
  changeCraft(who, id, (c) => critCraft(c, row, total, arc), `critical hit, ${row.name} (${total})`)
export const removeCraftCrit = (who: string, id: string, at: number) =>
  changeCraft(who, id, (c) => ({ ...c, crits: (c.crits ?? []).filter((_, i) => i !== at) }), 'critical hit repaired')

export const removeCrit = (who: string, index: number) =>
  changeShip((s) => repairCrit(s, index)).then(() => log(who, 'Critical hit repaired'))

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

export const setRapport = (station: string, team: string, r: Rapport) => updateDoc(doc(db, at(`stations/${station}`)), { [`rapport.${team}`]: r })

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

// Moves one between the hangar, the formation and away, if there's room.
export const moveCraft = (who: string, id: string, place: Place, fleet: string[]) => runTransaction(db, async (tx) => {
  const all = await Promise.all(fleet.map(async (x) => [x, (await tx.get(doc(db, at(`craft/${x}`)))).data() as Craft | undefined] as const))
  const now = Object.fromEntries(all.filter(([, c]) => c)) as Record<string, Craft>
  const size = ((await tx.get(doc(db, at('ship/state')))).data() as Ship).hangar ?? HANGAR_SIZE
  if (!now[id]) throw new Error('That ship is gone')
  const no = place === 'hangar' ? noDock(now, id, size) : ''
  if (no) throw new Error(`${now[id].name} can't dock. ${no}.`)
  tx.set(doc(db, at(`craft/${id}`)), movedTo(now[id], place))
  return now[id].name
}).then((name) => log(who, `${name}: ${PLACES[place].toLowerCase()}`))
export const setHangarSize = (by: number) => changeShip((s) => ({ ...s, hangar: Math.max(1, (s.hangar ?? HANGAR_SIZE) + by) }))
export type CraftDetails = Pick<Craft, 'name' | 'type' | 'pilot' | 'silhouette' | 'speed' | 'handling' | 'armor' | 'hullThreshold' | 'strainThreshold' | 'defense' | 'weapons' | 'notes'> & { berths: number }
export const addCraft = (who: string, c: CraftDetails, place: Place, art = '') => setDoc(doc(collection(db, at('craft'))), { ...c, hullTrauma: 0, systemStrain: 0, destroyed: false, place, launched: place === 'formation', ...(art && { art }) } satisfies Craft).then(() => log(who, `${c.name} added`))
// Giving a ship stats shouldn't make it jump into the hangar, so its place is written down too.
export const editCraft = (id: string, c: CraftDetails) => runTransaction(db, async (tx) => {
  const ref = doc(db, at(`craft/${id}`)), was = (await tx.get(ref)).data() as Craft
  tx.update(ref, { ...c, place: placeOf(was) })
})
// An ally that came for one fight stays on with the crew's ships.
export const keepCraft = (id: string) => updateDoc(doc(db, at(`craft/${id}`)), { visiting: false })
export const removeCraft = (id: string) => deleteDoc(doc(db, at(`craft/${id}`)))

// Messages: one per player, keyed by their email. An empty text clears it.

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
  restore.delete(doc(db, at('combat/ship'))) // a ship fight begun in the drill ends with it
  ;(await getDocs(collection(db, at('gm/shipFight/list')))).forEach((d) => restore.delete(d.ref))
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

export async function removeThread(who: string, id: string, title: string, pickers: string[]) {
  const batch = writeBatch(db)
  batch.delete(doc(db, at(`threads/${id}`)))
  pickers.forEach((e) => batch.delete(doc(db, at(`picks/${e}`))))
  await batch.commit()
  await log(who, `${id}: removed (${title})`)
}

// Backups: the GM downloads the whole campaign, GM records included, as one JSON file.
const BACKUP_PARTS = ['members', 'ship', 'departments', 'crew', 'craft', 'logistics', 'cargo', 'captives', 'threads', 'picks', 'messages', 'chats', 'log', 'characters', 'sheets', 'notes', 'journal', 'sharedNotes', 'npcs', 'npcBios', 'rolls', 'stations', 'drafts', 'settings']

export async function downloadBackup(campaignName: string) {
  const out: Record<string, Record<string, unknown>> = {}
  for (const part of BACKUP_PARTS) {
    const snap = await getDocs(collection(db, at(part)))
    out[part] = {}
    snap.forEach((d) => { out[part][d.id] = d.data() })
  }
  out.gm = {}
  for (const part of ['drill', 'obligation']) {
    const snap = await getDoc(doc(db, at(`gm/${part}`)))
    if (snap.exists()) out.gm[part] = snap.data()
  }
  out.npcBuilds = {}
  ;(await getDocs(collection(db, at('gm/npcBuilds/list')))).forEach((d) => { out.npcBuilds[d.id] = d.data() })
  out.shipyard = {}
  out.scenes = { gm: (await getDoc(doc(db, at('gm/scenes')))).data() ?? {} }
  ;(await getDocs(collection(db, at('gm/shipyard/list')))).forEach((d) => { out.shipyard[d.id] = d.data() })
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
export type OwnFields = Partial<Pick<SheetT, 'wounds' | 'strain' | 'crits' | 'credits' | 'weapons' | 'gear' | 'background' | 'drives' | 'moralityStory'>>
const sheetRef = (id: string) => doc(db, at(`sheets/${id}`))

// Everything a player can do to a sheet goes through here, so the sample is never saved.
const changeSheet = (id: string, fn: (s: SheetT) => Partial<SheetT>): Promise<unknown> => (id === SAMPLE ? changeSampleSheet(fn) : runTransaction(db, async (tx) => {
  tx.update(sheetRef(id), fn((await tx.get(sheetRef(id))).data() as SheetT))
}))

export const updateSheet = (id: string, fields: OwnFields) => (id === SAMPLE ? changeSampleSheet(() => fields) : updateDoc(sheetRef(id), fields))
// Injuries are changed on the saved copy, so the GM and the player can't undo each other's.
type InjuryChange = (list: Injury[]) => Injury[]
export const changeInjuries = (id: string, fn: InjuryChange, strain = 0) => changeSheet(id, (s) => ({ crits: fn(s.crits), ...(strain && { strain: s.strain + strain }) }))
export const changeNpcInjuries = (id: string, fn: InjuryChange, strain = 0) => runTransaction(db, async (tx) => {
  const { hurt } = await import('./rules/npc')
  const ref = doc(db, at(`npcs/${id}`)), n = (await tx.get(ref)).data() as NpcT, next = hurt(n, 0, strain)
  tx.update(ref, { crits: fn(n.crits ?? []), taken: next.taken, strainTaken: next.strainTaken })
})
// Heals the injury that was on screen, even if the list has changed since.
export const healOne = (change: (fn: InjuryChange) => Promise<unknown>, i: number, shown: Injury) =>
  change((list) => {
    const same = (x: Injury | undefined) => !!x && x.name === shown.name && x.roll === shown.roll && !!x.healed === !!shown.healed
    const found = same(list[i]) ? i : list.findIndex(same)
    return found < 0 ? list : healInjury(list, found)
  })
export const updateBio = (id: string, fields: { appearance?: string; background?: string; art?: string }) =>
  (id === SAMPLE ? changeSample((s) => ({ bio: { ...s.bio, ...fields } })) : updateDoc(doc(db, at(`characters/${id}`)), fields))

// Notes. Private ones belong to a player; sharing one moves it to where everyone can read it.
type NoteT = import('./rules/notes').Note
type SharedT = import('./rules/notes').SharedNote
type Words = Pick<NoteT, 'title' | 'text'>
const noteRef = (id: string) => doc(db, at(`journal/${id}`))
const sharedRef = (id: string) => doc(db, at(`sharedNotes/${id}`))
export const saveNote = (id: string, n: NoteT) => setDoc(noteRef(id), n)
export const deleteNote = (id: string) => deleteDoc(noteRef(id))
export const deleteShared = (id: string) => deleteDoc(sharedRef(id))
export async function shareNote(id: string, n: Words, who: string) {
  const batch = writeBatch(db)
  batch.set(sharedRef(id), { author: who, editor: who, title: n.title, text: n.text, at: Date.now(), rev: 1 } satisfies SharedT)
  batch.delete(noteRef(id))
  await batch.commit()
}
export async function unshareNote(id: string, n: Words, email: string) {
  const batch = writeBatch(db)
  batch.set(noteRef(id), { owner: email, title: n.title, text: n.text, at: Date.now() } satisfies NoteT)
  batch.delete(sharedRef(id))
  await batch.commit()
}
// `base` is the version the person started from, or 0 for a new note.
export const saveShared = (id: string, n: Words, base: number, who: string) =>
  runTransaction(db, async (tx) => {
    const now = (await tx.get(sharedRef(id))).data() as SharedT | undefined
    if ((now?.rev ?? 0) !== base) throw new Error('Someone else changed this note first, so yours was not saved over it')
    tx.set(sharedRef(id), { author: now?.author ?? who, editor: who, title: n.title, text: n.text, at: Date.now(), rev: base + 1 } satisfies SharedT)
  })

// Wounds and strain move inside a transaction, so quick clicks all count.
export const bump = (id: string, field: 'wounds' | 'strain', delta: number) =>
  changeSheet(id, (s) => ({ [field]: Math.max(0, s[field] + delta) }))

// An injury that leaves a mark stays on the sheet as healed.
export const treatInjury = (id: string, name: string) => changeSheet(id, (s) => { const at = s.crits.findIndex((c) => c.name === name && !c.healed); return { crits: s.crits.flatMap((c, i) => (i !== at ? [c] : c.lasting ? [{ ...c, healed: true }] : [])) } })

const changeRequests = (id: string, fn: (r: RequestT[]) => RequestT[]) => changeSheet(id, (s) => ({ requests: fn(s.requests) }))
// A second tap on the same talent or ability shouldn't ask twice. Skills can be raised more than once.
const sameThing = (a: RequestT, b: RequestT) => a.kind === b.kind && (['spec', 'cell', 'ability', 'power'] as const).every((k) => (a as unknown as Record<string, unknown>)[k] === (b as unknown as Record<string, unknown>)[k])
export const addRequest = (id: string, r: RequestT) => changeRequests(id, (list) => (r.kind !== 'skill' && list.some((x) => sameThing(x, r)) ? list : [...list, r]))
export const dropRequest = (id: string, requestId: string) => changeRequests(id, (list) => list.filter((r) => r.id !== requestId))

export async function approveRequest(who: string, id: string, requestId: string, what: string, data: import('./rules/character').GameData) {
  const { applyRequest } = await import('./rules/character')
  let cost = 0
  const added = await runTransaction(db, async (tx) => {
    const s = (await tx.get(sheetRef(id))).data() as SheetT
    const r = s.requests.find((x) => x.id === requestId)
    if (!r) throw new Error('That request is gone')
    if ((await tx.get(publicObligation())).data()?.locked) throw new Error('Party obligation is over 100, so nobody can spend XP')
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
const npcCard = (n: NpcT) => ({ name: n.name, role: n.role, blurb: n.blurb, ...(n.art ? { art: n.art } : {}), ...(n.crewId ? { crewId: n.crewId } : {}) })
// Shows an NPC's card to players, or takes it away. `blurb` is left out to keep the one it has.
export const setNpcShared = (id: string, shared: boolean, blurb?: string) => runTransaction(db, async (tx) => {
  const ref = doc(db, at(`npcs/${id}`)), card = doc(db, at(`npcBios/${id}`)), n = (await tx.get(ref)).data() as NpcT | undefined
  if (!n) throw new Error('That NPC has been deleted')
  const next = { ...n, shared, blurb: blurb ?? n.blurb }
  tx.update(ref, { shared, blurb: next.blurb })
  if (shared) tx.set(card, npcCard(next))
  else tx.delete(card)
})
export async function saveNpc(id: string, n: NpcT, notes: string) {
  const batch = writeBatch(db)
  batch.set(doc(db, at(`npcs/${id}`)), n)
  if (notes.trim()) batch.set(npcNote(id), { text: notes })
  else batch.delete(npcNote(id))
  const card = doc(db, at(`npcBios/${id}`))
  if (n.shared) batch.set(card, npcCard(n))
  else batch.delete(card)
  await batch.commit()
}
// NPCs made in the character builder. The builds stay under /gm, so players can never read them.
type NpcBuildT = import('./rules/fullNpc').NpcBuild
const npcBuild = (id: string) => doc(db, at(`gm/npcBuilds/list/${id}`))
export async function startNpcBuild(draft: import('./rules/creation').Draft) {
  const ref = doc(collection(db, at('gm/npcBuilds/list')))
  await setDoc(ref, { draft, made: null } satisfies NpcBuildT)
  return ref.id
}
export const saveNpcBuild = (id: string, draft: import('./rules/creation').Draft) => updateDoc(npcBuild(id), { draft })
export const copyNpcBuild = (id: string, b: NpcBuildT) => setDoc(npcBuild(id), b)
export const deleteNpcBuild = (id: string) => deleteDoc(npcBuild(id))
// Makes the statblock, or brings it up to date without undoing damage or changes made by hand.
export async function applyNpcBuild(id: string, made: import('./rules/fullNpc').Made) {
  const { firstStatblock, refit } = await import('./rules/fullNpc')
  await runTransaction(db, async (tx) => {
    const ref = doc(db, at(`npcs/${id}`)), live = (await tx.get(ref)).data() as NpcT | undefined, was = ((await tx.get(npcBuild(id))).data() as NpcBuildT | undefined)?.made
    const next = live ? refit(live, was ?? made, made) : firstStatblock(made)
    tx.set(ref, next)
    tx.update(npcBuild(id), { made })
    if (next.shared) tx.update(doc(db, at(`npcBios/${id}`)), { name: next.name, role: next.role })
  })
}
export async function removeNpc(id: string) {
  const batch = writeBatch(db)
  batch.delete(npcBuild(id))
  batch.delete(doc(db, at(`npcs/${id}`)))
  batch.delete(npcNote(id))
  batch.delete(doc(db, at(`npcBios/${id}`)))
  await batch.commit()
}
export async function setNpcArt(id: string, art: string) {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, at(`npcs/${id}`)), n = (await tx.get(ref)).data() as NpcT
    tx.update(ref, { art })
    if (n.shared) tx.update(doc(db, at(`npcBios/${id}`)), { art })
  })
}
// Our ship's picture has its own record, so it isn't sent again with every point of damage.
export const setShipArt = (art: string) => setDoc(doc(db, at('ship/art')), { art })
export const setCraftArt = (id: string, art: string) => updateDoc(doc(db, at(`craft/${id}`)), { art })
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
  // A second group for the same player gets a number, so the two can be told apart.
  const names = new Set((await getDocs(collection(db, at('npcs')))).docs.map((d) => d.get('name')))
  const batch = writeBatch(db)
  for (const n of copies) {
    let name = n.name
    for (let i = 2; names.has(name); i++) name = `${n.name} ${i}`
    names.add(name)
    batch.set(doc(collection(db, at('npcs'))), { ...n, name })
  }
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
export const dropOne = (id: string) =>
  runTransaction(db, async (tx) => {
    const { dropMinion } = await import('./rules/npc')
    const ref = doc(db, at(`npcs/${id}`))
    tx.update(ref, { taken: dropMinion((await tx.get(ref)).data() as NpcT).taken })
  })

export const healNpc = async (id: string) => updateDoc(doc(db, at(`npcs/${id}`)), (await import('./rules/npc')).HEALED)

// The most of an item each player character can carry, or null for no limit.
export async function setLimit(who: string, name: string, most: number | null) {
  await setDoc(doc(db, at('settings/armory')), { limits: { [name]: most ?? deleteField() } }, { merge: true })
  await log(who, most === null ? `Removed the limit on ${name}` : `Limited ${name} to ${most} for each player`)
}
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
  await changeObligation(() => ({})) // the party total may have gone up
  await log(who, `Added ${bio.name} to the party`)
}

// Obligation. Every change goes through here, so the XP lock always matches the party's total.
// Secret obligations and the roll stay under /gm; players only learn of the lock and what's shared.
const gmObligation = () => doc(db, at('gm/obligation'))
const publicObligation = () => doc(db, at('settings/obligation'))
export interface PublicObligation { locked?: boolean; session?: string | null }

export async function changeObligation(fn: (sheets: Record<string, SheetT>, gm: GmObligation) => { sheets?: Record<string, Partial<SheetT>>; gm?: Partial<GmObligation>; session?: string | null }) {
  const ids = (await getDocs(collection(db, at('sheets')))).docs.map((d) => d.id)
  await runTransaction(db, async (tx) => {
    const sheets = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, (await tx.get(sheetRef(id))).data() as SheetT] as const)))
    const gm: GmObligation = { ...NO_SECRETS, ...(await tx.get(gmObligation())).data() }
    const on = (await tx.get(doc(db, campaignPath))).data()?.modules?.obligation !== false
    const out = fn(sheets, gm)
    const after = { ...sheets }
    for (const [id, fields] of Object.entries(out.sheets ?? {})) { after[id] = { ...sheets[id], ...fields }; tx.update(sheetRef(id), fields) }
    if (out.gm) tx.set(gmObligation(), { ...gm, ...out.gm })
    const locked = on && isLocked(partyTotal(table(after, out.gm?.secret ?? gm.secret)))
    tx.set(publicObligation(), { locked, ...(out.session === undefined ? {} : { session: out.session }) }, { merge: true })
  })
}

export async function setObligation(who: string, id: string, item: Obligation, value: number, why: string, note?: string) {
  await changeObligation((sheets) => {
    const s = sheets[id]
    const done = setValue(s.obligations ?? [], s.obligationLog ?? [], item, value, why, Date.now(), {})
    return { sheets: { [id]: { obligations: done.list, obligationLog: done.log, ...(note ? { obligationNotes: { ...s.obligationNotes, [item.id]: note } } : {}) } } }
  })
  await log(who, `${id}: ${item.name} obligation set to ${value}${why && `, ${why}`}`)
}

export async function setSecretObligation(who: string, item: SecretObligation, value: number, why: string) {
  await changeObligation((_, gm) => {
    const done = setValue<SecretObligation, ObligationChange & { character: string }>(gm.secret, gm.log, item, value, why, Date.now(), { character: item.character })
    return { gm: { secret: done.list, log: done.log } }
  })
  await log(who, `${item.character}: secret ${item.name} obligation set to ${value}${why && `, ${why}`}`)
}

// Moves a secret obligation onto the character's sheet, where the player can read it.
export async function tellPlayer(who: string, item: SecretObligation) {
  await changeObligation((sheets, gm) => {
    const s = sheets[item.character], o = gm.secret.find((x) => x.id === item.id)
    if (!s || !o) throw new Error('That obligation is gone')
    const done = setValue(s.obligations ?? [], s.obligationLog ?? [], { id: o.id, name: o.name, value: 0 }, o.value, 'Came to light', Date.now(), {})
    return {
      gm: { secret: gm.secret.filter((x) => x.id !== o.id) },
      sheets: { [item.character]: { obligations: done.list, obligationLog: done.log, obligationNotes: { ...s.obligationNotes, [o.id]: o.note } } },
    }
  })
  await log(who, `${item.character}: ${item.name} obligation is no longer secret`)
}

const changeObligationRequests = (id: string, fn: (r: ObligationRequest[]) => ObligationRequest[]) =>
  changeSheet(id, (s) => ({ obligationRequests: fn(s.obligationRequests ?? []) }))
export const askObligation = (id: string, r: ObligationRequest) => changeObligationRequests(id, (list) => [...list, r])
export const dropObligationRequest = (id: string, request: string) => changeObligationRequests(id, (list) => list.filter((r) => r.id !== request))

export async function approveObligation(who: string, id: string, request: string) {
  let what = ''
  await changeObligation((sheets) => {
    const s = sheets[id], waiting = s?.obligationRequests ?? [], r = waiting.find((x) => x.id === request)
    if (!r) throw new Error('That request is gone')
    const { item, problem } = requested(s.obligations ?? [], r)
    if (problem) throw new Error(problem)
    const done = setValue(s.obligations ?? [], s.obligationLog ?? [], { ...item, name: r.name }, r.value, r.why, Date.now(), {})
    what = `${r.name} obligation ${item.value} → ${r.value}`
    return { sheets: { [id]: {
      obligations: done.list, obligationLog: done.log, obligationRequests: waiting.filter((x) => x.id !== request),
      ...(r.item ? {} : { obligationNotes: { ...s.obligationNotes, [item.id]: r.why } }), // a new one starts with the player's story
    } } }
  })
  await log(who, `${id}: approved ${what}`)
}

export const saveObligationNote = (id: string, obligation: string, text: string) =>
  (id === SAMPLE ? changeSampleSheet((s) => ({ obligationNotes: { ...s.obligationNotes, [obligation]: text } })) : updateDoc(sheetRef(id), { [`obligationNotes.${obligation}`]: text }))

export async function rollObligation(who: string, roll: number) {
  if (!isD100(roll)) throw new Error('A d100 roll is a whole number from 1 to 100')
  await changeObligation((sheets, gm) => {
    if (gm.roll?.shared) throw new Error('End this session\'s obligation before rolling again')
    return { gm: { roll: resolve(roll, table(sheets, gm.secret)) } }
  })
  await log(who, `Rolled ${roll} for obligation`)
}

export async function shareObligation(who: string, message: string) {
  await changeObligation((sheets, gm) => {
    const r = gm.roll
    if (!r?.hit || r.shared) throw new Error('There is nothing to reveal')
    return { gm: { roll: { ...r, shared: true } }, session: message, sheets: Object.fromEntries(Object.keys(sheets).map((id) => [id, { obligationNow: effect(r, id) }])) }
  })
  await log(who, 'Revealed the obligation roll and lowered strain thresholds')
}

const cleared = (sheets: Record<string, SheetT>) => ({
  gm: { roll: null }, session: null,
  sheets: Object.fromEntries(Object.entries(sheets).filter(([, s]) => s.obligationNow).map(([id]) => [id, { obligationNow: null }])),
})
export async function endObligation(who: string) {
  await changeObligation(cleared)
  await log(who, 'Cleared the obligation roll')
}

export async function switchObligation(who: string, on: boolean) {
  await updateDoc(doc(db, campaignPath), { 'modules.obligation': on })
  await changeObligation(on ? () => ({}) : cleared)
  await log(who, `Obligation switched ${on ? 'on' : 'off'}`)
}

// Destiny pool, shared by the table. The GM opens it, each player adds one Force die, and
// spending a point flips it to the other side. A player may only add their own roll once and flip
// light to dark; the access rules check the arithmetic.
export interface Destiny { light: number; dark: number; last: string; open: boolean; rolled: string[] }
const destinyRef = () => doc(db, at('settings/destiny'))
const changeDestiny = (fn: (d: Destiny) => Partial<Destiny>) =>
  runTransaction(db, async (tx) => {
    const d = (await tx.get(destinyRef())).data() as Destiny | undefined
    if (!d) throw new Error('The GM hasn\'t started a destiny pool yet')
    tx.update(destinyRef(), fn(d))
  })
// Light side paragons in the party start the pool with a point, and dark side users turn one dark
// once everyone has rolled. The note doesn't say whose doing it was.
const shift = async () => destinyShift((await getDocs(collection(db, at('sheets')))).docs.map((d) => d.data() as SheetT))
export const openDestiny = async () => { const { light } = await shift(); await setDoc(destinyRef(), { light, dark: 0, last: light ? `New session, starting with ${light} light` : 'New session', open: true, rolled: [] } satisfies Destiny) }
// Between sessions the pool is empty and closed, which shows as just the button to start it.
export const clearDestiny = () => setDoc(destinyRef(), { light: 0, dark: 0, last: '', open: false, rolled: [] } satisfies Destiny)
export const joinDestiny = (player: string, light: number, dark: number) => changeDestiny((d) => {
  if (!d.open || d.rolled.includes(player)) throw new Error('You already rolled, or the GM closed the pool')
  return { light: d.light + light, dark: d.dark + dark, rolled: [...d.rolled, player], last: `${player} rolled for destiny` }
})
export const closeDestiny = async (light: number, dark: number) => {
  const { dark: users } = await shift()
  await changeDestiny((d) => {
    const turned = d.open ? Math.min(users, d.light + light) : 0
    return { light: d.light + light - turned, dark: d.dark + dark + turned, open: false, ...(turned && { last: `${turned} light side ${turned === 1 ? 'point' : 'points'} turned dark` }) }
  })
}
export const adjustDestiny = (side: 'light' | 'dark', by: number) => changeDestiny((d) => ({ [side]: Math.max(0, d[side] + by), last: 'Changed by the GM' }))
export const spendDestiny = (side: 'light' | 'dark', player: string) => changeDestiny((d) => {
  if (d[side] < 1) throw new Error(`There are no ${side} side points left`)
  const by = side === 'light' ? -1 : 1
  return { light: d.light + by, dark: d.dark - by, last: `${player} spent a ${side} side point` }
})
