// Access rule tests. They run against the local Firestore emulator (needs Java):
//   npm run test:rules
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { readFileSync } from 'node:fs'
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment

const GM = 'gm@example.com'
const MATT = 'gunner@example.com'
const ENGINEER = 'engineer@example.com'
const STRANGER = 'stranger@example.com'

const as = (email: string) =>
  env.authenticatedContext(email, { email, email_verified: true }).firestore()

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-iron-aegis',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  })
})
afterAll(() => env.cleanup())

beforeEach(async () => {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'members', GM), { role: 'gm', name: 'GM' })
    await setDoc(doc(db, 'members', MATT), { role: 'player', station: 'gunnery', name: 'H4-M3R' })
    await setDoc(doc(db, 'members', ENGINEER), { role: 'player', station: 'engineering', name: 'Lucien' })
    await setDoc(doc(db, 'ship', 'state'), { hullTrauma: 0, power: { pool: 3, spent: [] } })
    await setDoc(doc(db, 'departments', 'turbolasers'), { station: 'gunnery', acted: false, rank: 2 })
    await setDoc(doc(db, 'departments', 'damageControl'), { station: 'engineering', acted: false, rank: 2 })
    await setDoc(doc(db, 'gm', 'notes'), { secret: 'sample GM note' })
    await setDoc(doc(db, 'gm', 'drill', 'backup', 'state'), { hullTrauma: 0 })
    await setDoc(doc(db, 'threads', 'open'), { status: 'OPEN' })
    await setDoc(doc(db, 'threads', 'hidden'), { status: 'HIDDEN' })
    await setDoc(doc(db, 'messages', MATT), { text: 'Hi Matt' })
    await setDoc(doc(db, 'messages', ENGINEER), { text: 'Hi Lucien' })
    await setDoc(doc(db, 'log', 'one'), { what: 'hit' })
  })
})

describe('GM secrets', () => {
  it('refuses GM notes, drill backups and the log to players', async () => {
    await assertFails(getDoc(doc(as(MATT), 'gm', 'notes')))
    await assertFails(getDoc(doc(as(MATT), 'gm', 'drill', 'backup', 'state')))
    await assertFails(getDoc(doc(as(MATT), 'log', 'one')))
  })
  it('lets the GM read them', async () => {
    await assertSucceeds(getDoc(doc(as(GM), 'gm', 'notes')))
    await assertSucceeds(getDoc(doc(as(GM), 'gm', 'drill', 'backup', 'state')))
  })
  it('refuses hidden threads to players but shows open ones', async () => {
    await assertFails(getDoc(doc(as(MATT), 'threads', 'hidden')))
    await assertSucceeds(getDoc(doc(as(MATT), 'threads', 'open')))
  })
})

describe('who is let in', () => {
  it('refuses anyone not on the members list, and signed-out visitors', async () => {
    await assertFails(getDoc(doc(as(STRANGER), 'ship', 'state')))
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'ship', 'state')))
  })
  it('refuses an unverified email', async () => {
    const db = env.authenticatedContext(MATT, { email: MATT, email_verified: false }).firestore()
    await assertFails(getDoc(doc(db, 'ship', 'state')))
  })
  it('stops players from adding themselves or changing their role', async () => {
    await assertFails(setDoc(doc(as(STRANGER), 'members', STRANGER), { role: 'gm' }))
    await assertFails(updateDoc(doc(as(MATT), 'members', MATT), { role: 'gm' }))
  })
})

describe('player edits', () => {
  it('lets a player mark their own team as acted', async () => {
    await assertSucceeds(updateDoc(doc(as(MATT), 'departments', 'turbolasers'), { acted: true }))
  })
  it('refuses another station\'s team, or any other field', async () => {
    await assertFails(updateDoc(doc(as(MATT), 'departments', 'damageControl'), { acted: true }))
    await assertFails(updateDoc(doc(as(MATT), 'departments', 'turbolasers'), { rank: 5 }))
  })
  it('lets the Engineer spend power tokens but not change the pool or the hull', async () => {
    await assertSucceeds(updateDoc(doc(as(ENGINEER), 'ship', 'state'), { 'power.spent': [{ action: 'angleDeflectors', zone: 'port' }] }))
    await assertFails(updateDoc(doc(as(ENGINEER), 'ship', 'state'), { 'power.pool': 9 }))
    await assertFails(updateDoc(doc(as(ENGINEER), 'ship', 'state'), { hullTrauma: 5, 'power.spent': [] }))
  })
  it('refuses power spending by anyone but the Engineer', async () => {
    await assertFails(updateDoc(doc(as(MATT), 'ship', 'state'), { 'power.spent': [] }))
  })
  it('refuses ship damage from players', async () => {
    await assertFails(updateDoc(doc(as(MATT), 'ship', 'state'), { hullTrauma: 10 }))
    await assertSucceeds(updateDoc(doc(as(GM), 'ship', 'state'), { hullTrauma: 10 }))
  })
})

describe('messages', () => {
  it('shows each player only their own message', async () => {
    await assertSucceeds(getDoc(doc(as(MATT), 'messages', MATT)))
    await assertFails(getDoc(doc(as(MATT), 'messages', ENGINEER)))
  })
})
