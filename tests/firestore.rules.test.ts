// Access rule tests. They run against the local Firestore emulator (needs Java):
//   npm run test:rules
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { readFileSync } from 'node:fs'
import { collection, collectionGroup, deleteDoc, FieldPath, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment

const GM = 'gm@example.com'
const MATT = 'gunner@example.com'
const ENGINEER = 'engineer@example.com'
const CAPTAIN = 'captain@example.com'
const GUEST = 'guest@example.com'
const STRANGER = 'stranger@example.com'

const C = 'campaigns/test'
const OTHER = 'campaigns/other'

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
    await setDoc(doc(db, C), { name: 'Test campaign', modules: { ship: true } })
    await setDoc(doc(db, OTHER), { name: 'Other campaign' })
    await setDoc(doc(db, OTHER, 'members', STRANGER), { role: 'gm', name: 'Other GM' })
    await setDoc(doc(db, OTHER, 'gm', 'notes'), { secret: 'other campaign secret' })
    await setDoc(doc(db, C, 'members', GM), { role: 'gm', name: 'GM' })
    await setDoc(doc(db, C, 'members', MATT), { role: 'player', station: 'gunnery', name: 'H4-M3R' })
    await setDoc(doc(db, C, 'members', ENGINEER), { role: 'player', station: 'engineering', name: 'Lucien' })
    await setDoc(doc(db, C, 'members', CAPTAIN), { role: 'player', station: 'command', name: 'Captain' })
    await setDoc(doc(db, C, 'members', GUEST), { role: 'guest', name: 'Visitor' })
    await setDoc(doc(db, C, 'ship', 'state'), { hullTrauma: 0, power: { pool: 3, spent: [] } })
    await setDoc(doc(db, C, 'stations', 'gunnery'), { actions: [], rapport: {} })
    await setDoc(doc(db, C, 'departments', 'turbolasers'), { station: 'gunnery', acted: false, rank: 2 })
    await setDoc(doc(db, C, 'departments', 'damageControl'), { station: 'engineering', acted: false, rank: 2 })
    await setDoc(doc(db, C, 'gm', 'notes'), { secret: 'sample GM note' })
    await setDoc(doc(db, C, 'gm', 'drill', 'backup', 'state'), { hullTrauma: 0 })
    await setDoc(doc(db, C, 'threads', 'open'), { status: 'OPEN' })
    await setDoc(doc(db, C, 'threads', 'hidden'), { status: 'HIDDEN' })
    await setDoc(doc(db, C, 'messages', MATT), { text: 'Hi Matt' })
    await setDoc(doc(db, C, 'messages', ENGINEER), { text: 'Hi Lucien' })
    await setDoc(doc(db, C, 'log', 'one'), { what: 'hit' })
    await setDoc(doc(db, C, 'logistics', 'state'), { fuel: 95 })
    await setDoc(doc(db, C, 'characters', 'gunner'), { name: 'Gunner', background: '' })
    await setDoc(doc(db, C, 'sheets', 'gunner'), { owner: MATT, wounds: 0, xpAvailable: 10, skills: {}, requests: [] })
    await setDoc(doc(db, C, 'sheets', 'unclaimed'), { owner: '', wounds: 0 })
    await setDoc(doc(db, C, 'npcs', 'officer'), { name: 'Officer', player: '', taken: 0, strainTaken: 0 })
    await setDoc(doc(db, C, 'npcs', 'squad'), { name: 'Squad', player: MATT, soak: 5, taken: 0, strainTaken: 0 })
    await setDoc(doc(db, C, 'gm', 'npcNotes', 'list', 'squad'), { text: 'sample GM note' })
    await setDoc(doc(db, C, 'rolls', 'old'), { at: new Date(), player: 'GM', who: 'GM', what: 'Dice', faces: [], damage: null })
    await setDoc(doc(db, C, 'gm', 'rolls', 'list', 'hidden'), { at: new Date(), what: 'secret roll' })
    await setDoc(doc(db, C, 'npcBios', 'officer'), { name: 'Officer' })
    await setDoc(doc(db, C, 'gm', 'bestiary', 'parts', 'one'), { list: [] })
    await setDoc(doc(db, C, 'notes', 'gunner'), { text: 'private' })
    await setDoc(doc(db, C, 'gamedata', 'skills'), { list: {} })
    await setDoc(doc(db, C, 'captives', 'prisoner'), { name: 'Sample prisoner' })
  })
})

describe('GM secrets', () => {
  it('refuses GM notes, drill backups and the log to players', async () => {
    await assertFails(getDoc(doc(as(MATT), C, 'gm', 'notes')))
    await assertFails(getDoc(doc(as(MATT), C, 'gm', 'drill', 'backup', 'state')))
    await assertFails(getDoc(doc(as(MATT), C, 'log', 'one')))
  })
  it('lets the GM read them', async () => {
    await assertSucceeds(getDoc(doc(as(GM), C, 'gm', 'notes')))
    await assertSucceeds(getDoc(doc(as(GM), C, 'gm', 'drill', 'backup', 'state')))
  })
  it('refuses hidden threads to players but shows open ones', async () => {
    await assertFails(getDoc(doc(as(MATT), C, 'threads', 'hidden')))
    await assertSucceeds(getDoc(doc(as(MATT), C, 'threads', 'open')))
  })
})

describe('who is let in', () => {
  it('refuses anyone not on the members list, and signed-out visitors', async () => {
    await assertFails(getDoc(doc(as(STRANGER), C, 'ship', 'state')))
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), C, 'ship', 'state')))
  })
  it('refuses an unverified email', async () => {
    const db = env.authenticatedContext(MATT, { email: MATT, email_verified: false }).firestore()
    await assertFails(getDoc(doc(db, C, 'ship', 'state')))
  })
  it('stops players from adding themselves or changing their role', async () => {
    await assertFails(setDoc(doc(as(STRANGER), C, 'members', STRANGER), { role: 'gm' }))
    await assertFails(updateDoc(doc(as(MATT), C, 'members', MATT), { role: 'gm' }))
  })
})

describe('separate campaigns', () => {
  it('keeps one campaign\'s GM out of another campaign', async () => {
    await assertFails(getDoc(doc(as(STRANGER), C, 'ship', 'state')))
    await assertFails(getDoc(doc(as(STRANGER), C, 'gm', 'notes')))
    await assertFails(updateDoc(doc(as(STRANGER), C, 'ship', 'state'), { hullTrauma: 30 }))
  })
  it('keeps this campaign\'s GM out of the other campaign', async () => {
    await assertFails(getDoc(doc(as(GM), OTHER, 'gm', 'notes')))
    await assertFails(getDoc(doc(as(GM), OTHER)))
  })
  it('lets members read their own campaign\'s settings', async () => {
    await assertSucceeds(getDoc(doc(as(MATT), C)))
  })
})

describe('player edits', () => {
  it('lets a player mark their own team as acted', async () => {
    await assertSucceeds(updateDoc(doc(as(MATT), C, 'departments', 'turbolasers'), { acted: true }))
  })
  it('refuses another station\'s team, or any other field', async () => {
    await assertFails(updateDoc(doc(as(MATT), C, 'departments', 'damageControl'), { acted: true }))
    await assertFails(updateDoc(doc(as(MATT), C, 'departments', 'turbolasers'), { rank: 5 }))
  })
  it('lets the Engineer spend power tokens but not change the pool or the hull', async () => {
    await assertSucceeds(updateDoc(doc(as(ENGINEER), C, 'ship', 'state'), { 'power.spent': [{ action: 'angleDeflectors', zone: 'port' }] }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'ship', 'state'), { 'power.pool': 9 }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'ship', 'state'), { hullTrauma: 5, 'power.spent': [] }))
  })
  it('refuses power spending by anyone but the Engineer', async () => {
    await assertFails(updateDoc(doc(as(MATT), C, 'ship', 'state'), { 'power.spent': [] }))
  })
  it('lets only the Captain and the GM switch red alert', async () => {
    const ship = (who: string) => doc(as(who), C, 'ship', 'state')
    await assertSucceeds(updateDoc(ship(CAPTAIN), { redAlert: true }))
    await assertSucceeds(updateDoc(ship(GM), { redAlert: false }))
    await assertFails(updateDoc(ship(MATT), { redAlert: true }))
    await assertFails(updateDoc(ship(ENGINEER), { redAlert: true }))
    await assertFails(updateDoc(ship(CAPTAIN), { redAlert: 'yes' }))
    await assertFails(updateDoc(ship(CAPTAIN), { redAlert: true, hullTrauma: 0, armor: 9 }))
  })
  it('refuses ship damage from players', async () => {
    await assertFails(updateDoc(doc(as(MATT), C, 'ship', 'state'), { hullTrauma: 10 }))
    await assertSucceeds(updateDoc(doc(as(GM), C, 'ship', 'state'), { hullTrauma: 10 }))
  })
})

describe('logistics, captives and downtime picks', () => {
  it('lets players read logistics and captives but not change them', async () => {
    await assertSucceeds(getDoc(doc(as(MATT), C, 'logistics', 'state')))
    await assertSucceeds(getDoc(doc(as(MATT), C, 'captives', 'prisoner')))
    await assertFails(updateDoc(doc(as(MATT), C, 'logistics', 'state'), { fuel: 100 }))
    await assertFails(setDoc(doc(as(MATT), C, 'captives', 'prisoner'), { name: 'Freed' }))
    await assertSucceeds(updateDoc(doc(as(GM), C, 'logistics', 'state'), { fuel: 90 }))
  })
  it('lets a player write only their own downtime pick', async () => {
    await assertSucceeds(setDoc(doc(as(MATT), C, 'picks', MATT), { thread: 'open', approach: 'Slice the logs' }))
    await assertFails(setDoc(doc(as(MATT), C, 'picks', ENGINEER), { thread: 'open', approach: 'Forged' }))
    await assertSucceeds(getDoc(doc(as(ENGINEER), C, 'picks', MATT)))
  })
  it('stops players changing thread progress', async () => {
    await assertFails(updateDoc(doc(as(MATT), C, 'threads', 'open'), { filled: 3 }))
  })
})

describe('character sheets', () => {
  it('shows bios to everyone in the campaign, and to nobody else', async () => {
    await assertSucceeds(getDoc(doc(as(ENGINEER), C, 'characters', 'gunner')))
    await assertFails(getDoc(doc(as(STRANGER), C, 'characters', 'gunner')))
  })
  it('shows a full sheet and its notes only to its player and the GM', async () => {
    for (const part of ['sheets', 'notes']) {
      await assertSucceeds(getDoc(doc(as(MATT), C, part, 'gunner')))
      await assertSucceeds(getDoc(doc(as(GM), C, part, 'gunner')))
      await assertFails(getDoc(doc(as(ENGINEER), C, part, 'gunner')))
    }
    await assertFails(getDoc(doc(as(MATT), C, 'sheets', 'unclaimed')))
  })
  it('lets a player list only their own sheets', async () => {
    await assertSucceeds(getDocs(query(collection(as(MATT), C, 'sheets'), where('owner', '==', MATT))))
    await assertFails(getDocs(collection(as(MATT), C, 'sheets')))
    await assertFails(getDocs(query(collection(as(ENGINEER), C, 'sheets'), where('owner', '==', MATT))))
    await assertSucceeds(getDocs(collection(as(GM), C, 'sheets')))
  })
  it('lets a player track wounds and ask for XP purchases, but not grant them', async () => {
    const mine = doc(as(MATT), C, 'sheets', 'gunner')
    await assertSucceeds(updateDoc(mine, { wounds: 3, requests: [{ id: 'a', kind: 'skill', skill: 'GUNN' }] }))
    await assertFails(updateDoc(mine, { xpAvailable: 500 }))
    await assertFails(updateDoc(mine, { 'skills.GUNN': 5 }))
    await assertFails(updateDoc(mine, { owner: ENGINEER }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'sheets', 'gunner'), { wounds: 9 }))
    await assertSucceeds(updateDoc(mine, { stance: { fight: 'f', cover: 1 }, spent: { fight: 'f', round: 1, actions: 1, moves: 0 }, effects: { fight: 'f', on: {} }, recovered: 2, strain: 0 }))
    // Force dice they commit, and Conflict, which only the GM lowers or clears.
    await assertSucceeds(updateDoc(mine, { committed: [{ name: 'Test', dice: 1 }], conflict: 2, strain: 2 }))
    await assertFails(updateDoc(mine, { conflict: 1 }))
    await assertFails(updateDoc(mine, { conflict: 'none' }))
    await assertFails(updateDoc(mine, { committed: 'all' }))
    await assertFails(updateDoc(mine, { darkSide: true }))
    // Morality is the GM's to change; the player writes the story behind it.
    await assertFails(updateDoc(mine, { morality: { value: 90, log: [] } }))
    await assertSucceeds(updateDoc(mine, { moralityStory: { strength: 'Bravery', weakness: 'Anger', note: '' } }))
    await assertFails(updateDoc(mine, { moralityStory: { strength: 'Bravery', value: 90 } }))
    await assertFails(updateDoc(mine, { forceRating: 5 }))
    await assertFails(updateDoc(mine, { powers: [{ key: 'X', bought: [0] }] }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'sheets', 'gunner'), { stance: { fight: 'f', cover: 1 } }))
    await assertSucceeds(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { doses: [{ id: 'a', key: 'k' }] }))
    await assertFails(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { doses: 'lots' }))
    await assertFails(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { doses: Array(41).fill({}) }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'sheets', 'gunner'), { doses: [] }))
    await assertSucceeds(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { usedTalents: { A: 's0' } }))
    await assertFails(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { usedTalents: 'all' }))
    await assertFails(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { usedTalents: Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`k${i}`, 's0'])) }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'sheets', 'gunner'), { usedTalents: {} }))
    await assertFails(updateDoc(doc(as(MATT), C, 'settings', 'medical'), { session: 9 }))
    await assertSucceeds(updateDoc(doc(as(GM), C, 'sheets', 'gunner'), { xpAvailable: 5 }))
  })
  it('lets a player write their own obligation, duty and motivation, and nobody else\'s', async () => {
    const drives = [{ kind: 'duty', name: 'Support', value: 5, note: '' }]
    await assertSucceeds(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { drives }))
    await assertSucceeds(updateDoc(doc(as(GM), C, 'sheets', 'gunner'), { drives: [] }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'sheets', 'gunner'), { drives }))
    await assertFails(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { drives, xpAvailable: 99 }))
  })
  it('lets only the GM set obligation values, while the player writes the story', async () => {
    const mine = doc(as(MATT), C, 'sheets', 'gunner')
    await assertSucceeds(updateDoc(mine, { 'obligationNotes.a': 'Owes the Hutts' }))
    const ask = { obligationRequests: [{ id: 'r', item: 'a', name: 'Debt', value: 0, why: 'Paid' }] }
    await assertSucceeds(updateDoc(mine, ask))
    await assertFails(updateDoc(mine, { ...ask, obligations: [] }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'sheets', 'gunner'), ask))
    await assertFails(updateDoc(mine, { obligations: [{ id: 'a', name: 'Debt', value: 0 }] }))
    await assertFails(updateDoc(mine, { obligationNow: null }))
    await assertFails(updateDoc(mine, { obligationLog: [] }))
    await assertFails(getDoc(doc(as(MATT), C, 'gm', 'obligation')))
    await assertSucceeds(updateDoc(doc(as(GM), C, 'sheets', 'gunner'), { obligations: [{ id: 'a', name: 'Debt', value: 5 }], obligationNow: { strain: 1, mine: false, name: '' } }))
  })
  it('refuses new XP requests while obligation has XP locked, but nothing else', async () => {
    const mine = doc(as(MATT), C, 'sheets', 'gunner')
    const ask = [{ id: 'a', kind: 'skill', skill: 'GUNN' }]
    await assertSucceeds(updateDoc(mine, { requests: ask }))
    await assertFails(setDoc(doc(as(MATT), C, 'settings', 'obligation'), { locked: false }))
    await assertSucceeds(setDoc(doc(as(GM), C, 'settings', 'obligation'), { locked: true }))
    await assertFails(updateDoc(mine, { requests: [...ask, { id: 'b', kind: 'skill', skill: 'GUNN' }] }))
    await assertSucceeds(updateDoc(mine, { wounds: 2 }))
    await assertSucceeds(updateDoc(mine, { requests: [] }))
    await assertSucceeds(setDoc(doc(as(GM), C, 'settings', 'obligation'), { locked: false }))
    await assertSucceeds(updateDoc(mine, { requests: ask }))
  })
  it('lets a player flip one light destiny point and nothing more', async () => {
    const pool = doc(as(MATT), C, 'settings', 'destiny')
    await assertFails(setDoc(pool, { light: 9, dark: 0 }))
    await assertSucceeds(setDoc(doc(as(GM), C, 'settings', 'destiny'), { light: 1, dark: 2, last: '' }))
    const last = 'H4-M3R spent a light side point'
    await assertFails(updateDoc(pool, { light: 2, dark: 1, last }))
    await assertFails(updateDoc(pool, { light: 0, dark: 2, last }))
    await assertFails(updateDoc(pool, { light: 0, dark: 3, last: 'Lucien spent a light side point' }))
    await assertSucceeds(updateDoc(pool, { light: 0, dark: 3, last }))
    await assertFails(updateDoc(pool, { light: -1, dark: 4, last }))
    await assertFails(updateDoc(doc(as(STRANGER), C, 'settings', 'destiny'), { light: 0, dark: 3, last }))
  })
  it('lets each player add one destiny roll while the pool is open', async () => {
    const pool = doc(as(MATT), C, 'settings', 'destiny'), gm = doc(as(GM), C, 'settings', 'destiny')
    const last = 'H4-M3R rolled for destiny', rolled = ['H4-M3R']
    await assertSucceeds(setDoc(gm, { light: 0, dark: 0, last: '', open: true, rolled: [] }))
    await assertFails(updateDoc(pool, { light: 3, last, rolled }))
    await assertFails(updateDoc(pool, { light: 2, dark: 2, last, rolled }))
    await assertFails(updateDoc(pool, { light: 2, last, rolled: [] }))
    await assertFails(updateDoc(pool, { light: 2, last: 'Lucien rolled for destiny', rolled: ['Lucien'] }))
    await assertFails(updateDoc(pool, { open: false }))
    await assertSucceeds(updateDoc(pool, { light: 2, last, rolled }))
    await assertFails(updateDoc(pool, { light: 4, last, rolled: [...rolled, 'H4-M3R'] }))
    await assertSucceeds(updateDoc(gm, { open: false }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'settings', 'destiny'), { dark: 1, last: 'Lucien rolled for destiny', rolled: [...rolled, 'Lucien'] }))
  })
  it('lets a player write only the public parts of their own bio', async () => {
    await assertSucceeds(updateDoc(doc(as(MATT), C, 'characters', 'gunner'), { background: 'A quiet one' }))
    await assertFails(updateDoc(doc(as(MATT), C, 'characters', 'gunner'), { name: 'Admiral' }))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'characters', 'gunner'), { background: 'Forged' }))
  })
  it('lets a player set the picture on their own bio, and only a small picture', async () => {
    const mine = doc(as(MATT), C, 'characters', 'gunner'), art = 'data:image/webp;base64,AAAA'
    await assertSucceeds(updateDoc(mine, { art: `data:image/jpeg;base64,${'A'.repeat(45000)}` }))
    await assertSucceeds(updateDoc(mine, { art }))
    await assertSucceeds(updateDoc(mine, { background: 'Still fine' }))
    await assertSucceeds(updateDoc(mine, { art: '' }))
    for (const bad of ['https://example.com/spy.png', 'data:image/svg+xml;base64,AAAA', `data:image/webp;base64,${'A'.repeat(60000)}`, 7]) await assertFails(updateDoc(mine, { art: bad }))
    for (const who of [ENGINEER, GUEST]) await assertFails(updateDoc(doc(as(who), C, 'characters', 'gunner'), { art }))
  })
  it('lets only the GM set the pictures of ships and NPCs', async () => {
    const art = 'data:image/webp;base64,AAAA'
    await assertSucceeds(setDoc(doc(as(GM), C, 'ship', 'art'), { art }))
    for (const who of [MATT, CAPTAIN, ENGINEER, GUEST]) {
      await assertSucceeds(getDoc(doc(as(who), C, 'ship', 'art')))
      await assertFails(updateDoc(doc(as(who), C, 'ship', 'art'), { art: '' }))
      await assertFails(updateDoc(doc(as(who), C, 'npcBios', 'officer'), { art }))
    }
    await assertFails(updateDoc(doc(as(MATT), C, 'npcs', 'squad'), { art }))
  })
  it('lets a player make only their own draft, and never a finished character', async () => {
    const draft = { owner: MATT, player: 'Matt', submitted: false, draft: { name: 'New' } }
    const mine = doc(as(MATT), C, 'drafts', 'one')
    await assertSucceeds(setDoc(mine, draft))
    await assertSucceeds(updateDoc(mine, { submitted: true, draft: { name: 'Newer' } }))
    await assertFails(updateDoc(mine, { owner: ENGINEER }))
    await assertSucceeds(getDocs(query(collection(as(MATT), C, 'drafts'), where('owner', '==', MATT))))
    await assertFails(getDocs(collection(as(MATT), C, 'drafts')))
    await assertFails(getDoc(doc(as(ENGINEER), C, 'drafts', 'one')))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'drafts', 'one'), { submitted: false }))
    await assertFails(deleteDoc(doc(as(ENGINEER), C, 'drafts', 'one')))
    await assertFails(setDoc(doc(as(ENGINEER), C, 'drafts', 'two'), draft))
    await assertFails(setDoc(doc(as(STRANGER), C, 'drafts', 'three'), { ...draft, owner: STRANGER }))
    await assertFails(setDoc(doc(as(MATT), C, 'sheets', 'new'), { owner: MATT, xpAvailable: 500 }))
    await assertFails(setDoc(doc(as(MATT), C, 'characters', 'new'), { name: 'New' }))
    await assertSucceeds(getDocs(collection(as(GM), C, 'drafts')))
    await assertSucceeds(deleteDoc(doc(as(GM), C, 'drafts', 'one')))
  })
  it('keeps private notes to their owner and the GM', async () => {
    const note = { owner: MATT, title: 'Clues', text: 'x', at: 1 }
    const mine = doc(as(MATT), C, 'journal', 'a')
    await assertSucceeds(setDoc(mine, note))
    await assertSucceeds(updateDoc(mine, { text: 'y', at: 2 }))
    await assertSucceeds(updateDoc(mine, { about: 'character:engineer' }))
    await assertFails(updateDoc(mine, { about: 5 }))
    await assertFails(updateDoc(mine, { extra: 'x' }))
    await assertSucceeds(getDoc(doc(as(GM), C, 'journal', 'a')))
    await assertSucceeds(getDocs(collection(as(GM), C, 'journal')))
    await assertFails(updateDoc(doc(as(GM), C, 'journal', 'a'), { text: 'edited' }))
    await assertFails(getDoc(doc(as(ENGINEER), C, 'journal', 'a')))
    await assertFails(getDocs(collection(as(ENGINEER), C, 'journal')))
    await assertFails(getDocs(query(collection(as(ENGINEER), C, 'journal'), where('owner', '==', MATT))))
    await assertSucceeds(getDocs(query(collection(as(MATT), C, 'journal'), where('owner', '==', MATT))))
    await assertFails(setDoc(doc(as(ENGINEER), C, 'journal', 'a'), { ...note, owner: ENGINEER }))
    await assertFails(setDoc(doc(as(ENGINEER), C, 'journal', 'b'), note))
    await assertFails(deleteDoc(doc(as(ENGINEER), C, 'journal', 'a')))
    await assertFails(updateDoc(mine, { owner: ENGINEER }))
    await assertFails(setDoc(mine, { ...note, text: 'x'.repeat(50001) }))
    await assertFails(getDoc(doc(as(STRANGER), C, 'journal', 'a')))
    // The GM's own notes stay hidden from players.
    await assertSucceeds(setDoc(doc(as(GM), C, 'journal', 'gm'), { ...note, owner: GM }))
    await assertFails(getDoc(doc(as(MATT), C, 'journal', 'gm')))
    await assertSucceeds(deleteDoc(mine))
  })
  it('lets everyone edit shared notes, one version after another', async () => {
    const start = { author: 'H4-M3R', editor: 'H4-M3R', title: 'Plan', text: 'x', at: 1, rev: 1 }
    const mine = doc(as(MATT), C, 'sharedNotes', 'a'), theirs = doc(as(ENGINEER), C, 'sharedNotes', 'a')
    await assertFails(setDoc(theirs, start))
    await assertSucceeds(setDoc(mine, start))
    await assertSucceeds(getDocs(collection(as(ENGINEER), C, 'sharedNotes')))
    await assertFails(getDocs(collection(as(STRANGER), C, 'sharedNotes')))
    await assertFails(updateDoc(theirs, { text: 'y', editor: 'H4-M3R', rev: 2 }))
    await assertSucceeds(updateDoc(theirs, { text: 'y', editor: 'Lucien', rev: 2 }))
    await assertFails(updateDoc(mine, { text: 'old', editor: 'H4-M3R', rev: 2 }))
    await assertFails(updateDoc(theirs, { author: 'Lucien', editor: 'Lucien', rev: 3 }))
    await assertFails(deleteDoc(theirs))
    await assertSucceeds(deleteDoc(mine))
  })
  it('keeps notes writable by the player alone, and game data by the GM alone', async () => {
    await assertSucceeds(setDoc(doc(as(MATT), C, 'notes', 'gunner'), { text: 'new' }))
    await assertFails(setDoc(doc(as(GM), C, 'notes', 'gunner'), { text: 'edited' }))
    await assertSucceeds(getDoc(doc(as(MATT), C, 'gamedata', 'skills')))
    await assertFails(setDoc(doc(as(MATT), C, 'gamedata', 'skills'), { list: {} }))
  })
})

describe('NPCs', () => {
  it('keeps statblocks and the bestiary from players, one at a time or as a list', async () => {
    await assertFails(getDoc(doc(as(MATT), C, 'npcs', 'officer')))
    await assertFails(getDocs(collection(as(MATT), C, 'npcs')))
    await assertFails(getDocs(collection(as(MATT), C, 'gm', 'bestiary', 'parts')))
    await assertSucceeds(getDocs(collection(as(GM), C, 'npcs')))
    await assertSucceeds(getDocs(collection(as(GM), C, 'gm', 'bestiary', 'parts')))
  })
  it('lets a player see and track damage on an NPC lent to them, and nothing more', async () => {
    const squad = doc(as(MATT), C, 'npcs', 'squad')
    await assertSucceeds(getDoc(squad))
    await assertSucceeds(getDocs(query(collection(as(MATT), C, 'npcs'), where('player', '==', MATT))))
    await assertSucceeds(updateDoc(squad, { taken: 6, strainTaken: 0 }))
    await assertSucceeds(updateDoc(squad, { stance: { fight: 'f', cover: 1, aim: 2 }, spent: { fight: 'f', round: 1, actions: 1, moves: 2, cost: 'strain' } }))
    await assertFails(updateDoc(squad, { spent: { soak: 9 } }))
    await assertSucceeds(updateDoc(squad, { stance: { fight: 'f', dodge: 2, parry: 3, reflect: 3, side: { n: 1, round: 1 }, stand: { n: 1, round: 1 } } }))
    await assertFails(updateDoc(squad, { stance: { fight: 'f', soak: 9 } }))
    await assertFails(updateDoc(squad, { stance: 'hidden' }))
    await assertSucceeds(updateDoc(squad, { effects: { fight: 'f', on: { prone: {} } } }))
    await assertFails(updateDoc(squad, { effects: { fight: 'f', soak: 9 } }))
    await assertSucceeds(updateDoc(squad, { crits: [{ name: 'Stunned', effect: '' }] }))
    await assertFails(updateDoc(squad, { crits: 'none' }))
    await assertFails(updateDoc(squad, { taken: -1 }))
    await assertFails(updateDoc(squad, { soak: 9 }))
    await assertFails(updateDoc(squad, { player: ENGINEER }))
    await assertFails(getDoc(doc(as(MATT), C, 'gm', 'npcNotes', 'list', 'squad')))
    await assertFails(getDoc(doc(as(ENGINEER), C, 'npcs', 'squad')))
    await assertFails(getDocs(query(collection(as(ENGINEER), C, 'npcs'), where('player', '==', MATT))))
  })
  it('stops a player seeing an NPC once the GM takes it back', async () => {
    await assertSucceeds(updateDoc(doc(as(GM), C, 'npcs', 'squad'), { player: '' }))
    await assertFails(getDoc(doc(as(MATT), C, 'npcs', 'squad')))
    await assertFails(updateDoc(doc(as(MATT), C, 'npcs', 'squad'), { taken: 1 }))
  })
  it('refuses to store GM notes on a statblock', async () => {
    await assertFails(updateDoc(doc(as(GM), C, 'npcs', 'squad'), { notes: 'sample GM note' }))
  })
  it('lets players read shared cards but not change them', async () => {
    await assertSucceeds(getDocs(collection(as(MATT), C, 'npcBios')))
    await assertFails(setDoc(doc(as(MATT), C, 'npcBios', 'officer'), { name: 'Forged' }))
    await assertFails(getDoc(doc(as(STRANGER), C, 'npcBios', 'officer')))
  })
})

describe('stations', () => {
  it('lets players read special actions but not give themselves rapport', async () => {
    await assertSucceeds(getDoc(doc(as(MATT), C, 'stations', 'gunnery')))
    await assertFails(updateDoc(doc(as(MATT), C, 'stations', 'gunnery'), { 'rapport.turbolasers': { boost: 3, setback: 0 } }))
    await assertSucceeds(updateDoc(doc(as(GM), C, 'stations', 'gunnery'), { 'rapport.turbolasers': { boost: 1, setback: 0 } }))
    await assertFails(getDoc(doc(as(STRANGER), C, 'stations', 'gunnery')))
  })
})

describe('dice rolls', () => {
  const mine = () => ({ at: serverTimestamp(), player: 'H4-M3R', who: 'H4-M3R', what: 'Gunnery', faces: [{ die: 'g', face: 'S' }], damage: null })
  it('shows shared rolls to the campaign and secret ones only to the GM', async () => {
    const feed = (who: string, ...path: string[]) => getDocs(query(collection(as(who), C, ...path), orderBy('at', 'desc'), limit(30)))
    await assertSucceeds(feed(MATT, 'rolls'))
    await assertFails(feed(STRANGER, 'rolls'))
    await assertFails(feed(MATT, 'gm', 'rolls', 'list'))
    await assertSucceeds(feed(GM, 'gm', 'rolls', 'list'))
  })
  it('lets a player add rolls only as themselves', async () => {
    const add = (data: object) => setDoc(doc(as(MATT), C, 'rolls', Math.random().toString(36).slice(2)), data)
    await assertSucceeds(add(mine()))
    await assertFails(add({ ...mine(), by: MATT })) // guests read these, so no emails
    await assertFails(add({ ...mine(), player: 'Lucien' }))
    await assertFails(add({ ...mine(), at: new Date(2030, 1, 1) }))
    await assertFails(add({ ...mine(), extra: 'x' }))
    await assertFails(setDoc(doc(as(STRANGER), C, 'rolls', 'x'), mine()))
  })
  it('stops a player changing or removing a roll', async () => {
    await assertSucceeds(setDoc(doc(as(MATT), C, 'rolls', 'one'), mine()))
    await assertFails(updateDoc(doc(as(MATT), C, 'rolls', 'one'), { faces: [{ die: 'y', face: 'R' }] }))
    await assertFails(setDoc(doc(as(MATT), C, 'rolls', 'one'), mine()))
    await assertFails(deleteDoc(doc(as(MATT), C, 'rolls', 'one')))
  })
})

describe('passed dice', () => {
  const gift = () => ({ at: serverTimestamp(), player: 'H4-M3R', from: 'H4-M3R', to: 'Lucien', die: 'b' })
  const put = (who: string, id: string, data: object) => setDoc(doc(as(who), C, 'passed', id), data)
  it('are given by players under their own name, and only as boost or setback', async () => {
    await assertSucceeds(put(MATT, 'one', gift()))
    await assertSucceeds(put(GM, 'two', { ...gift(), player: 'GM', from: 'Someone', die: 's' }))
    await assertFails(put(MATT, 'x', { ...gift(), player: 'Lucien' }))
    await assertFails(put(MATT, 'x', { ...gift(), die: 'y' }))
    await assertSucceeds(put(MATT, 'four', { ...gift(), scene: 'dock' }))
    await assertFails(put(MATT, 'x', { ...gift(), scene: 5 }))
    await assertSucceeds(put(MATT, 'three', { ...gift(), to: '', side: 'party', turn: 'f 1 pc a' }))
    await assertFails(put(MATT, 'x', { ...gift(), to: '' }))
    await assertFails(put(MATT, 'x', { ...gift(), to: '', side: 'party', turn: '', die: 's' }))
    await assertFails(put(MATT, 'x', { ...gift(), side: 'party', turn: '' }))
    await assertFails(put(MATT, 'x', { ...gift(), by: MATT }))
    await assertFails(put(MATT, 'x', { ...gift(), at: new Date(2030, 1, 1) }))
    await assertFails(put(GUEST, 'x', { ...gift(), player: 'Visitor' }))
    await assertFails(put(STRANGER, 'x', gift()))
  })
  it('are used up by whoever rolls, but never changed', async () => {
    await assertSucceeds(put(MATT, 'one', gift()))
    await assertSucceeds(getDocs(collection(as(GUEST), C, 'passed')))
    await assertFails(getDocs(collection(as(STRANGER), C, 'passed')))
    await assertFails(updateDoc(doc(as(ENGINEER), C, 'passed', 'one'), { die: 's' }))
    await assertFails(deleteDoc(doc(as(GUEST), C, 'passed', 'one')))
    await assertSucceeds(deleteDoc(doc(as(ENGINEER), C, 'passed', 'one')))
    await assertSucceeds(deleteDoc(doc(as(ENGINEER), C, 'passed', 'one'))) // already gone: a roll at the same moment still saves
  })
})

describe('sounds', () => {
  const event = () => ({ sound: 'blaster', at: serverTimestamp() })
  const anyone = () => env.unauthenticatedContext().firestore()
  it('lets the sound player listen without an account, but not look for feeds', async () => {
    await assertSucceeds(getDocs(query(collection(anyone(), C, 'soundFeeds', 'abc', 'events'), orderBy('at', 'desc'), limit(10))))
    await assertFails(getDocs(collection(anyone(), C, 'soundFeeds')))
    await assertFails(getDocs(collectionGroup(anyone(), 'events')))
    await assertFails(getDoc(doc(anyone(), C, 'settings', 'sounds')))
  })
  it('takes only a sound name and the time, from members', async () => {
    const add = (db: ReturnType<typeof as>, data: object) => setDoc(doc(db, C, 'soundFeeds', 'abc', 'events', Math.random().toString(36).slice(2)), data)
    await assertSucceeds(add(as(MATT), event()))
    await assertFails(add(as(STRANGER), event()))
    await assertFails(add(anyone() as ReturnType<typeof as>, event()))
    await assertFails(add(as(MATT), { ...event(), who: 'Matt' }))
    await assertFails(add(as(MATT), { ...event(), sound: 'The admiral is a traitor' }))
    await assertFails(add(as(MATT), { ...event(), at: new Date(2030, 1, 1) }))
  })
  it('lets a tabletop panel read its feed without an account, but not find one or change it', async () => {
    const feed = (db: ReturnType<typeof as>) => doc(db, C, 'tableFeeds', 'abc'), ok = () => ({ data: '{}', at: serverTimestamp() }), out = anyone() as ReturnType<typeof as>
    await assertSucceeds(setDoc(feed(as(GM)), ok()))
    await assertSucceeds(getDoc(feed(out)))
    await assertFails(getDocs(collection(out, C, 'tableFeeds')))
    await assertFails(getDocs(collection(as(MATT), C, 'tableFeeds')))
    await assertFails(getDoc(doc(out, C, 'gm', 'table')))
    await assertFails(getDoc(doc(as(MATT), C, 'gm', 'table')))
    for (const db of [out, as(MATT), as(GUEST), as(STRANGER)]) { await assertFails(setDoc(feed(db), ok())); await assertFails(deleteDoc(feed(db))) }
    await assertFails(setDoc(feed(as(GM)), { ...ok(), email: GM }))
    await assertFails(setDoc(feed(as(GM)), { ...ok(), data: { fight: null } }))
    await assertSucceeds(deleteDoc(feed(as(GM))))
  })
  it('lets only the GM turn sounds on or off', async () => {
    await assertSucceeds(getDoc(doc(as(MATT), C, 'settings', 'sounds')))
    await assertFails(setDoc(doc(as(MATT), C, 'settings', 'sounds'), { feed: 'x' }))
    await assertSucceeds(setDoc(doc(as(GM), C, 'settings', 'sounds'), { feed: 'x' }))
  })
})

describe('private messages', () => {
  const line = (from: string, text = 'Hi') => ({ from, at: new Date(1000), text })
  const pair = (a: string, b: string, from = a) => ({ between: [a, b], list: [line(from)], count: 1, read: { [from]: 1 } })
  const chat = (who: string, id: string) => doc(as(who), C, 'chats', id)
  beforeEach(() => env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, C, 'settings', 'people'), { names: ['H4-M3R', 'Lucien', 'Captain'], who: {} })
    await setDoc(doc(db, C, 'chats', 'two'), pair('H4-M3R', 'Lucien'))
    await setDoc(doc(db, C, 'chats', 'gm'), pair('GM', 'Lucien'))
  }))
  const added = (from: string, text = 'Yes') => ({ ...pair('H4-M3R', 'Lucien'), list: [line('H4-M3R'), line(from, text)], count: 2, read: { 'H4-M3R': 1, [from]: 2 } })

  it('are read by the two people in them and the GM, and nobody else', async () => {
    for (const who of [MATT, ENGINEER, GM]) await assertSucceeds(getDoc(chat(who, 'two')))
    for (const who of [CAPTAIN, GUEST, STRANGER]) await assertFails(getDoc(chat(who, 'two')))
    await assertFails(getDoc(chat(MATT, 'gm')))
    const mine = (who: string, name: string) => getDocs(query(collection(as(who), C, 'chats'), where('between', 'array-contains', name)))
    await assertSucceeds(mine(MATT, 'H4-M3R'))
    await assertFails(mine(MATT, 'Lucien'))
    await assertFails(getDocs(collection(as(MATT), C, 'chats')))
    await assertFails(mine(GUEST, 'Visitor'))
    await assertSucceeds(getDocs(collection(as(GM), C, 'chats')))
  })
  it('start with the GM or another player, as yourself', async () => {
    await assertSucceeds(getDoc(chat(MATT, 'new')))
    await assertSucceeds(setDoc(chat(MATT, 'a'), pair('H4-M3R', 'GM')))
    await assertSucceeds(setDoc(chat(MATT, 'b'), pair('Captain', 'H4-M3R', 'H4-M3R')))
    await assertFails(setDoc(chat(MATT, 'c'), pair('H4-M3R', 'Captain', 'Captain')))
    await assertFails(setDoc(chat(MATT, 'd'), pair('Lucien', 'Captain')))
    await assertFails(setDoc(chat(MATT, 'e'), pair('H4-M3R', 'Nobody')))
    await assertFails(setDoc(chat(MATT, 'f'), pair('H4-M3R', 'H4-M3R')))
    await assertFails(setDoc(chat(MATT, 'g'), { ...pair('H4-M3R', 'GM'), extra: true }))
    await assertFails(setDoc(chat(GUEST, 'h'), pair('Visitor', 'GM')))
  })
  it('take one more message, only from the person sending it', async () => {
    await assertFails(setDoc(chat(ENGINEER, 'two'), added('H4-M3R')))
    await assertFails(setDoc(chat(CAPTAIN, 'two'), added('Captain')))
    await assertFails(setDoc(chat(ENGINEER, 'two'), added('Lucien', '')))
    await assertFails(setDoc(chat(ENGINEER, 'two'), added('Lucien', 'x'.repeat(1001))))
    await assertFails(setDoc(chat(ENGINEER, 'two'), { ...added('Lucien'), count: 5 }))
    await assertSucceeds(setDoc(chat(ENGINEER, 'two'), added('Lucien')))
    await assertSucceeds(setDoc(chat(GM, 'gm'), { ...pair('GM', 'Lucien'), list: [line('GM'), line('GM', 'More')], count: 2 }))
  })
  it('cannot be changed or removed by players', async () => {
    await assertFails(setDoc(chat(ENGINEER, 'two'), { ...added('Lucien'), list: [line('H4-M3R', 'Changed'), line('Lucien', 'Yes')] }))
    await assertFails(updateDoc(chat(MATT, 'two'), { list: [] }))
    await assertFails(updateDoc(chat(MATT, 'two'), { between: ['H4-M3R', 'Captain'] }))
    await assertFails(deleteDoc(chat(MATT, 'two')))
    await assertSucceeds(deleteDoc(chat(GM, 'two')))
  })
  it('note only your own reading', async () => {
    await assertSucceeds(updateDoc(chat(ENGINEER, 'two'), new FieldPath('read', 'Lucien'), 1))
    await assertFails(updateDoc(chat(ENGINEER, 'two'), new FieldPath('read', 'H4-M3R'), 0))
    await assertFails(updateDoc(chat(ENGINEER, 'two'), new FieldPath('read', 'Lucien'), 9))
    await assertFails(updateDoc(chat(CAPTAIN, 'two'), new FieldPath('read', 'Captain'), 1))
  })
  it('drop only the oldest once the record is full', async () => {
    const list = Array.from({ length: 200 }, (_, i) => line('H4-M3R', `m${i}`))
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), C, 'chats', 'full'), { between: ['H4-M3R', 'Lucien'], list, count: 200, read: {} }))
    const next = (l: unknown[]) => ({ between: ['H4-M3R', 'Lucien'], list: l, count: 201, read: { Lucien: 201 } })
    await assertFails(setDoc(chat(ENGINEER, 'full'), next([...list.slice(2), line('Lucien')])))
    await assertFails(setDoc(chat(ENGINEER, 'full'), next([...list, line('Lucien')])))
    await assertSucceeds(setDoc(chat(ENGINEER, 'full'), next([...list.slice(1), line('Lucien')])))
  })
})

describe('older messages', () => {
  it('shows each player only their own message', async () => {
    await assertSucceeds(getDoc(doc(as(MATT), C, 'messages', MATT)))
    await assertFails(getDoc(doc(as(MATT), C, 'messages', ENGINEER)))
  })
})

describe('a ship fight', () => {
  const state = (db: ReturnType<typeof as>) => doc(db, C, 'combat', 'ship')
  const team = (db: ReturnType<typeof as>, id: string) => doc(db, C, 'departments', id)
  const start = () => setDoc(state(as(GM)), { id: 'r', round: 1, init: { Other: { who: 'Other', s: 1, a: 0 } }, turns: {}, foes: {}, foeTurns: {}, alone: {}, effects: [], due: [] })
  const orders = { turns: { Other: { who: 'H4-M3R', by: 'H4-M3R', station: 'gunnery', done: false, orders: [] } }, effects: [{ id: 'e' }], due: [{ id: 'd' }], alone: { medical: 'x' } }
  it('lets officers give orders, and leaves the rest to the GM', async () => {
    await start()
    await assertSucceeds(updateDoc(state(as(MATT)), orders))
    await assertFails(updateDoc(state(as(MATT)), { 'turns.Nobody': { who: 'x' } }))
    await assertFails(updateDoc(state(as(MATT)), { round: 2 }))
    await assertFails(updateDoc(state(as(MATT)), { 'foes.x': { name: 'x' } }))
    await assertSucceeds(updateDoc(state(as(MATT)), { 'fired.guns': 1 }))
    await assertSucceeds(updateDoc(state(as(MATT)), { 'flight.us': { speed: 2 }, 'gaps.us|x': { band: 'short' }, gains: {}, jump: 2 }))
    await assertFails(updateDoc(state(as(MATT)), { flight: 'fast' }))
    await assertFails(updateDoc(state(as(MATT)), { jump: 'now' }))
    await assertFails(updateDoc(state(as(MATT)), { hazard: 0 }))
    await assertFails(updateDoc(state(as(MATT)), { fired: 'all' }))
    await assertFails(updateDoc(state(as(MATT)), { effects: 'none' }))
    await assertFails(deleteDoc(state(as(MATT))))
    await assertFails(updateDoc(state(as(STRANGER)), orders))
    for (const part of ['shipChanges', 'shipyard', 'shipFight']) {
      await assertFails(getDocs(collection(as(MATT), C, 'gm', part, 'list')))
      await assertSucceeds(getDocs(collection(as(GM), C, 'gm', part, 'list')))
    }
  })
  it('lets each player add their own initiative, once', async () => {
    await start()
    const mine = { who: 'H4-M3R', s: 2, a: 1 }
    await assertFails(updateDoc(state(as(MATT)), { 'init.Other': mine }))
    await assertFails(updateDoc(state(as(MATT)), { 'init.H4-M3R': { ...mine, s: 'lots' } }))
    await assertSucceeds(updateDoc(state(as(MATT)), { 'init.H4-M3R': mine }))
    await assertFails(updateDoc(state(as(MATT)), { 'init.H4-M3R': { ...mine, s: 9 } }))
  })
  it('allows orders only on the ship fight, not a fight between people', async () => {
    await setDoc(doc(as(GM), C, 'combat', 'state'), { id: 'e', round: 1, init: {}, turns: {}, foes: {}, foeTurns: {} })
    await assertFails(updateDoc(doc(as(MATT), C, 'combat', 'state'), { effects: [], due: [], alone: {} }))
  })
  it('lets any officer move a mobile team, only during a ship fight', async () => {
    await setDoc(team(as(GM), 'dc'), { station: 'engineering', mobile: true, zone: 'core', acted: false })
    await setDoc(team(as(GM), 'guns'), { station: 'gunnery', mobile: false, zone: 'port', acted: false })
    await assertFails(updateDoc(team(as(MATT), 'dc'), { currentZone: 'aft' }))
    await start()
    await assertSucceeds(updateDoc(team(as(MATT), 'dc'), { currentZone: 'aft' }))
    await assertFails(updateDoc(team(as(MATT), 'dc'), { currentZone: 'moon' }))
    await assertFails(updateDoc(team(as(MATT), 'dc'), { currentZone: 'aft', rank: 5 }))
    await assertFails(updateDoc(team(as(MATT), 'guns'), { currentZone: 'aft' }))
  })
})

describe('a fight', () => {
  const state = (db: ReturnType<typeof as>) => doc(db, C, 'combat', 'dock')
  const enemy = { name: 'Bosun', state: 'unhurt', down: false, melee: 0, ranged: 0, adversary: 0 }
  const hit = (over = {}) => ({ at: serverTimestamp(), encounter: 'e', by: MATT, player: 'H4-M3R', attacker: 'H4-M3R', weapon: 'Pistol', kind: 'foe', target: 'officer', damage: 8, pierce: 0, stun: false, crit: { roll: 50, bonus: 10 }, ...over })
  const send = (who: string, h: object) => setDoc(doc(collection(as(who), C, 'combatHits')), h)
  const live = (cast: object, seen: object = {}) => setDoc(doc(as(GM), C, 'scenes', 'live'), { on: 'dock', list: { dock: { name: 'Dock', order: 1, cast } }, seen })
  beforeEach(() => live({ 'character:gunner': '', 'npc:squad': 'Squad', 'npc:officer': 'Bosun' }, { officer: 'Bosun', squad: 'Squad' }))
  beforeEach(() => setDoc(state(as(GM)), { id: 'e', round: 1, init: { Other: { who: 'Other', s: 1, a: 0 } }, turns: {}, foes: { officer: enemy }, foeTurns: {} }))
  it('lets a player make an enemy pay for a dodge, and say whether a hit was up close', async () => {
    const h = { at: serverTimestamp(), encounter: 'e', by: MATT, player: 'H4-M3R', attacker: 'H4-M3R', weapon: 'Rifle', kind: 'foe', target: 'officer', damage: 0, pierce: 0, stun: false, crit: null }
    await assertSucceeds(send(MATT, { ...h, effect: { kind: 'dodge', n: 2 } }))
    await assertSucceeds(send(MATT, { ...h, damage: 8, close: true }))
    await assertFails(send(MATT, { ...h, close: 'yes' }))
    await assertFails(send(MATT, { ...h, kind: 'pc', target: 'gunner', effect: { kind: 'dodge', n: 2 } }))
  })
  it('only lets people in the scene join its fight', async () => {
    const add = () => updateDoc(state(as(MATT)), new FieldPath('init', 'character:gunner'), { who: 'X', s: 2, a: 1 }, 'added', 'character:gunner')
    await live({ 'npc:officer': 'Bosun' })
    await assertFails(add())
    await live({ 'character:gunner': '' })
    await assertSucceeds(add())
  })
  it('shows members the scenes in play, and keeps the rest to the GM', async () => {
    const one = (who: string) => doc(as(who), C, 'scenes', 'live'), mine = (who: string) => doc(as(who), C, 'gm', 'scenes')
    await assertSucceeds(setDoc(mine(GM), { on: '', list: {} }))
    for (const who of [MATT, GUEST]) {
      await assertSucceeds(getDoc(one(who)))
      await assertFails(getDoc(mine(who)))
      await assertFails(updateDoc(one(who), { on: 'x' }))
    }
    await assertFails(getDoc(one(STRANGER)))
    await assertFails(setDoc(mine(MATT), { on: '', list: {} }))
  })
  it('gives a player a slot for each character and NPC they run, and no others', async () => {
    const add = (key: string, over = {}) => updateDoc(state(as(MATT)), new FieldPath('init', key), { who: 'X', s: 2, a: 1, ...over }, 'added', key)
    await assertFails(add('npc:officer'))
    await assertFails(add('character:unclaimed'))
    await assertFails(add('character:missing'))
    await assertFails(add('Someone'))
    await assertFails(add('npc:squad', { s: 'lots' }))
    await assertFails(updateDoc(state(as(MATT)), new FieldPath('init', 'npc:squad'), { who: 'X', s: 2, a: 1 }, 'added', 'character:gunner'))
    await assertSucceeds(add('npc:squad'))
    await assertSucceeds(add('character:gunner'))
    await assertFails(add('npc:squad', { s: 9 }))
    await assertSucceeds(updateDoc(state(as(MATT)), { 'turns.Other': { who: 'X', key: 'npc:squad', done: false } }))
    await assertFails(updateDoc(state(as(MATT)), { allies: { squad: enemy } }))
    await assertFails(send(MATT, hit({ kind: 'ally', target: 'squad' })))
    await assertSucceeds(send(GM, hit({ by: GM, player: 'GM', kind: 'ally', target: 'squad' })))
  })
  it('lets any player use a player slot, and leaves the rest to the GM', async () => {
    await assertSucceeds(updateDoc(state(as(MATT)), { 'turns.Other': { who: 'H4-M3R', done: false } }))
    await assertFails(updateDoc(state(as(MATT)), { 'turns.officer': { who: 'H4-M3R', done: true } }))
    await assertFails(updateDoc(state(as(MATT)), { 'foeTurns.officer': true }))
    await assertFails(updateDoc(state(as(MATT)), { 'foes.officer.down': true }))
    await assertFails(updateDoc(state(as(MATT)), { round: 2 }))
    await assertFails(deleteDoc(state(as(MATT))))
    await assertFails(getDoc(state(as(STRANGER))))
    await assertSucceeds(updateDoc(state(as(GM)), { round: 2, 'foeTurns.officer': true }))
  })
  it('lets a player hit enemies under their own name only', async () => {
    await assertSucceeds(send(MATT, hit()))
    await assertSucceeds(send(MATT, hit({ crit: null })))
    await assertFails(send(MATT, hit({ kind: 'pc', target: 'gunner' })))
    await assertFails(send(MATT, hit({ by: ENGINEER })))
    await assertFails(send(MATT, hit({ player: 'Other' })))
    await assertFails(send(MATT, hit({ damage: -5 })))
    await assertFails(send(MATT, hit({ note: 'x' })))
    await assertSucceeds(send(MATT, hit({ crit: null, effect: { kind: 'burning', n: 3 } })))
    await assertFails(send(MATT, hit({ crit: null, effect: { kind: 'dead', n: 1 } })))
    await assertFails(send(MATT, hit({ crit: null, effect: { kind: 'stun', n: 999 } })))
    await assertFails(send(MATT, hit({ crit: null, kind: 'pc', target: 'gunner', effect: { kind: 'prone', n: 1 } })))
    await assertFails(send(STRANGER, hit({ by: STRANGER })))
    await assertSucceeds(send(GM, hit({ by: GM, player: 'GM', kind: 'pc', target: 'gunner' })))
  })
  it('keeps waiting hits, hidden enemies and the undo list to the GM', async () => {
    await assertFails(getDocs(collection(as(MATT), C, 'combatHits')))
    await assertFails(getDocs(collection(as(MATT), C, 'gm', 'hits', 'list')))
    await assertSucceeds(getDocs(collection(as(GM), C, 'combatHits')))
  })
})

describe('poisons', () => {
  const ask = (over = {}) => ({ at: serverTimestamp(), by: MATT, player: 'H4-M3R', source: 'gunner', item: 'Vial', key: 'k', doses: 1, target: { kind: 'pc', id: 'gunner' }, ...over })
  const one = (who: string, id = 'one') => doc(as(who), C, 'poisonings', id)
  it('lets a player ask to use one their own character carries', async () => {
    await assertSucceeds(setDoc(one(MATT), ask()))
    await assertSucceeds(getDoc(one(MATT)))
    await assertFails(getDoc(one(ENGINEER)))
    await assertFails(setDoc(one(ENGINEER, 'two'), ask({ by: ENGINEER, player: 'Lucien' })))
    await assertFails(setDoc(one(MATT, 'three'), ask({ doses: 0 })))
    await assertFails(setDoc(one(MATT, 'four'), ask({ target: { kind: 'npc', id: 'nobody-knows' } })))
    await assertFails(setDoc(one(MATT, 'five'), ask({ extra: 1 })))
    await assertFails(getDoc(doc(as(MATT), C, 'gm/poisons/list/one')))
  })
  it('keeps the GM\'s full NPC builds from players', async () => {
    const at = 'gm/npcBuilds/list/boss'
    await assertSucceeds(setDoc(doc(as(GM), C, at), { draft: {}, made: null }))
    await assertFails(getDoc(doc(as(MATT), C, at)))
    await assertFails(getDocs(collection(as(MATT), C, 'gm/npcBuilds/list')))
    await assertFails(setDoc(doc(as(MATT), C, at), { draft: {}, made: null }))
  })
  it("doesn't let a player give themself a poison to resist", async () => {
    const mine = doc(as(MATT), C, 'sheets', 'gunner')
    await assertFails(updateDoc(mine, { toxins: [{ id: 'a' }] }))
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), C, 'sheets', 'gunner'), { toxins: [{ id: 'a', name: '', dice: 'pp' }] }))
    await assertSucceeds(updateDoc(mine, { toxins: [{ id: 'a', name: '', dice: 'pp', roll: { success: 1 } }] }))
    await assertSucceeds(updateDoc(mine, { toxins: [] }))
  })
})

describe('treatments', () => {
  const t = (over: object = {}) => ({ at: serverTimestamp(), state: 'asked', by: MATT, player: 'H4-M3R', healer: { kind: 'pc', id: 'gunner' }, patient: { kind: 'pc', id: 'gunner' }, method: 'medicine', kit: 'basic', steady: false, ...over })
  const one = (who: string, id = 'one') => doc(as(who), C, 'treatments', id)
  const roll = { success: 2, advantage: 0, triumph: 0, despair: 0 }
  const put = (id: string, data: object) => env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), C, 'treatments', id), data))
  it('come only from someone the player runs, in their own name', async () => {
    await assertSucceeds(setDoc(one(MATT), t()))
    await assertSucceeds(setDoc(one(MATT, 'two'), t({ healer: { kind: 'npc', id: 'squad' } })))
    await assertFails(setDoc(one(MATT, 'x'), t({ healer: { kind: 'pc', id: 'unclaimed' } })))
    await assertFails(setDoc(one(MATT, 'x'), t({ healer: { kind: 'npc', id: 'officer' } })))
    await assertFails(setDoc(one(MATT, 'x'), t({ by: ENGINEER })))
    await assertFails(setDoc(one(MATT, 'x'), t({ state: 'rolled', roll, pick: 'wounds' })))
    await assertFails(setDoc(one(GUEST, 'x'), t({ by: GUEST, player: 'Visitor' })))
  })
  it('can heal with the Force, within reason', async () => {
    const f = (force: object, method = 'stimpack') => t({ method, kit: 'none', force })
    await assertSucceeds(setDoc(one(MATT), f({ wounds: 6, strain: true })))
    await assertFails(setDoc(one(MATT, 'x'), f({ wounds: 6, strain: true }, 'medicine')))
    await assertFails(setDoc(one(MATT, 'x'), f({ wounds: 500, strain: true })))
    await assertFails(setDoc(one(MATT, 'x'), f({ wounds: 6, strain: true, crits: 1 })))
    await assertSucceeds(updateDoc(doc(as(MATT), C, 'npcs', 'squad'), { committed: [{ name: 'Sense', dice: 1 }] }))
    await assertFails(updateDoc(doc(as(MATT), C, 'npcs', 'squad'), { powers: [{ key: 'MOVE', bought: [0] }] }))
  })
  it('reach only people the player knows about', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), C, 'npcs', 'secret'), { name: 'Secret', player: '' }) })
    await assertFails(setDoc(one(MATT), t({ patient: { kind: 'npc', id: 'secret' } })))
    await assertSucceeds(setDoc(one(GM), t({ by: GM, player: 'GM', patient: { kind: 'npc', id: 'secret' } })))
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), C, 'scenes', 'live'), { on: '', list: {}, seen: { secret: 'X' } }) })
    await assertSucceeds(setDoc(one(MATT, 'two'), t({ patient: { kind: 'npc', id: 'secret' } })))
  })
  it('take one roll from the player, only once the GM has answered', async () => {
    await put('one', t({ at: new Date() }))
    await assertFails(updateDoc(one(MATT), { state: 'rolled', pick: 'wounds', roll }))
    await put('one', t({ at: new Date(), state: 'ready', options: [] }))
    await assertFails(updateDoc(one(ENGINEER), { state: 'rolled', pick: 'wounds', roll }))
    await assertFails(updateDoc(one(MATT), { state: 'done', ok: true }))
    await assertFails(updateDoc(one(MATT), { state: 'rolled', pick: 'wounds', roll, options: [{ id: 'wounds', difficulty: 0 }] }))
    await assertSucceeds(updateDoc(one(MATT), { state: 'rolled', pick: 'wounds', roll }))
    await assertFails(updateDoc(one(MATT), { state: 'rolled', pick: 'wounds', roll: { ...roll, success: 9 } }))
  })
  it('are private, and players cannot change the calendar or their own limits', async () => {
    await put('one', t({ at: new Date() }))
    await assertSucceeds(getDoc(one(MATT)))
    await assertFails(getDoc(one(ENGINEER)))
    await assertFails(getDocs(collection(as(MATT), C, 'treatments')))
    await assertFails(getDoc(doc(as(MATT), C, 'gm', 'care', 'list', 'one')))
    await assertFails(setDoc(doc(as(MATT), C, 'settings', 'medical'), { day: 9, scene: 9 }))
    await assertFails(updateDoc(doc(as(MATT), C, 'sheets', 'gunner'), { care: {} }))
    await assertSucceeds(deleteDoc(one(MATT)))
  })
})

describe('guests', () => {
  beforeEach(() => env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, C, 'samples', 'sample'), { bio: {}, sheet: {} })
    await setDoc(doc(db, C, 'settings', 'sounds'), { feed: 'abc' })
    await setDoc(doc(db, C, 'settings', 'destiny'), { light: 2, dark: 1, last: '', open: true, rolled: [] })
    await setDoc(doc(db, C, 'picks', MATT), { thread: 'open' })
    await setDoc(doc(db, C, 'journal', 'mine'), { owner: MATT, title: '', text: 'private', at: 1 })
    await setDoc(doc(db, C, 'sharedNotes', 'plan'), { author: 'H4-M3R', editor: 'H4-M3R', title: 'Plan', text: '', at: 1, rev: 1 })
    await setDoc(doc(db, C, 'combat', 'state'), { init: {}, turns: {}, foes: {} })
    await setDoc(doc(db, C, 'combat', 'ship'), { init: {}, turns: {}, foes: {}, effects: [], due: [], alone: {} })
    await setDoc(doc(db, C, 'departments', 'drone'), { mobile: true, currentZone: 'fore' })
  }))
  const g = (...path: string[]) => doc(as(GUEST), C, ...path)
  it('see what players share', async () => {
    for (const path of [['ship', 'state'], ['departments', 'turbolasers'], ['logistics', 'state'], ['captives', 'prisoner'], ['characters', 'gunner'], ['npcBios', 'officer'], ['threads', 'open'],
      ['sharedNotes', 'plan'], ['combat', 'state'], ['settings', 'destiny'], ['gamedata', 'skills'], ['samples', 'sample']]) await assertSucceeds(getDoc(g(...path)))
    await assertSucceeds(getDocs(query(collection(as(GUEST), C, 'rolls'), orderBy('at', 'desc'), limit(30))))
  })
  it('see nothing private: GM material, sheets, notes, picks, messages, emails or the sound feed', async () => {
    for (const path of [['gm', 'notes'], ['gm', 'rolls', 'list', 'hidden'], ['gm', 'bestiary', 'parts', 'one'], ['log', 'one'], ['threads', 'hidden'], ['sheets', 'gunner'], ['sheets', 'unclaimed'], ['notes', 'gunner'],
      ['journal', 'mine'], ['picks', MATT], ['messages', MATT], ['members', MATT], ['npcs', 'officer'], ['npcs', 'squad'], ['settings', 'sounds']]) await assertFails(getDoc(g(...path)))
    for (const part of ['members', 'picks', 'sheets', 'npcs', 'journal', 'drafts', 'threads']) await assertFails(getDocs(collection(as(GUEST), C, part)))
  })
  it('change nothing', async () => {
    const roll = { at: serverTimestamp(), player: 'Visitor', who: 'Visitor', what: 'Dice', faces: [], damage: null }
    const note = { title: 'Hi', text: '', at: 1 }
    await assertFails(setDoc(g('rolls', 'x'), roll))
    await assertFails(setDoc(g('soundFeeds', 'abc', 'events', 'x'), { sound: 'blaster', at: serverTimestamp() }))
    await assertFails(setDoc(g('sharedNotes', 'x'), { ...note, author: 'Visitor', editor: 'Visitor', rev: 1 }))
    await assertFails(updateDoc(g('sharedNotes', 'plan'), { editor: 'Visitor', text: 'mine now', rev: 2 }))
    await assertFails(setDoc(g('journal', 'x'), { ...note, owner: GUEST }))
    await assertFails(setDoc(g('picks', GUEST), { thread: 'open' }))
    await assertFails(setDoc(g('drafts', 'x'), { owner: GUEST, draft: {}, submitted: false }))
    await assertFails(updateDoc(g('settings', 'destiny'), { light: 1, dark: 2, last: 'Visitor spent a light side point' }))
    await assertFails(updateDoc(g('settings', 'destiny'), { light: 3, last: 'Visitor rolled for destiny', rolled: ['Visitor'] }))
    await assertFails(updateDoc(g('combat', 'state'), { 'init.Visitor': { who: 'Visitor', s: 1, a: 0 } }))
    await assertFails(updateDoc(g('combat', 'ship'), { effects: [{ id: 'x' }] }))
    await assertFails(updateDoc(g('departments', 'drone'), { currentZone: 'aft' }))
    await assertFails(setDoc(g('combatHits', 'x'), { at: serverTimestamp(), encounter: 'e', by: GUEST, player: 'Visitor', attacker: 'V', weapon: 'P', kind: 'foe', target: 'officer', damage: 8, pierce: 0, stun: false, crit: null }))
    await assertFails(updateDoc(g('samples', 'sample'), { sheet: { wounds: 1 } }))
    await assertFails(updateDoc(g('members', GUEST), { role: 'player' }))
  })
  it('keeps the sample away from players', async () => {
    await assertFails(getDoc(doc(as(MATT), C, 'samples', 'sample')))
    await assertSucceeds(getDoc(doc(as(GM), C, 'samples', 'sample')))
  })
})
