// Loads a seed file (ship, departments, crew, craft) into Firestore with the admin SDK.
// Uses your gcloud sign-in (gcloud auth application-default login). Campaign data stays
// outside this repo: pass the path to the seed file.
//   node scripts/import.mjs <campaign-id> <seed.json> [--force]
// The seed may also hold "campaign" (name and modules) and "members" ({ email: {role, name, station} }).
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { readFileSync } from 'node:fs'

const [campaignId, path, flag] = process.argv.slice(2)
if (!campaignId || !path) { console.error('Usage: node scripts/import.mjs <campaign-id> <seed.json> [--force]'); process.exit(1) }
const seed = JSON.parse(readFileSync(path, 'utf8'))

// With FIRESTORE_EMULATOR_HOST set, this writes to the local emulator instead.
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST
initializeApp(emulator ? { projectId: 'demo-iron-aegis' } : { credential: applicationDefault(), projectId: 'star-wars-rpg-e47cd' })
const root = getFirestore()
const db = { doc: (p) => root.doc(`campaigns/${campaignId}/${p}`), collection: (p) => root.collection(`campaigns/${campaignId}/${p}`), batch: () => root.batch() }

const existing = await db.doc('ship/state').get()
if (existing.exists && flag !== '--force') {
  console.error('ship/state already exists. Rerun with --force to overwrite the live ship.')
  process.exit(1)
}

if (seed.campaign) await root.doc(`campaigns/${campaignId}`).set(seed.campaign, { merge: true })
const writes = [['members', seed.members ?? {}], ['ship', seed.ship ? { state: seed.ship } : {}], ['departments', seed.departments ?? {}], ['crew', seed.crew ?? {}], ['craft', seed.craft ?? {}]]
let batch = db.batch(), n = 0, total = 0
for (const [collection, docs] of writes) {
  for (const [id, data] of Object.entries(docs)) {
    batch.set(db.collection(collection).doc(id), data)
    if (++n === 400) { await batch.commit(); batch = db.batch(); n = 0 }
    total++
  }
}
await batch.commit()
await db.collection('log').add({ at: new Date(), who: 'import script', what: `Imported ${total} records from ${path.split('/').pop()}` })
console.log(`Imported ${total} records into campaigns/${campaignId}.`)
