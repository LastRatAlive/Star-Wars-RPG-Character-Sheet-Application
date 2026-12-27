// Loads a seed file (ship, departments, crew, craft) into Firestore with the admin SDK.
// Uses your gcloud sign-in (gcloud auth application-default login). Campaign data stays
// outside this repo: pass the path to the seed file.
//   node scripts/import.mjs <campaign-id> <seed.json> [--force | --add=logistics,cargo | --merge=departments]
// --add creates records in only the named parts, and never overwrites one that exists.
// Optional parts: logistics, cargo, captives, threads, characters, sheets, gamedata, npcs, bestiary, stations, settings, notes, enemyShips, samples.
// --merge=departments adds the seed's fields to records that already exist, leaving their other fields alone.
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
const merge = !!flag?.startsWith('--merge=')
const only = merge ? flag.slice(8).split(',') : flag?.startsWith('--add=') ? flag.slice(6).split(',') : null
if (existing.exists && flag !== '--force' && !only) {
  console.error('ship/state already exists. Rerun with --force to overwrite the live ship.')
  process.exit(1)
}

if (seed.campaign && !only) await root.doc(`campaigns/${campaignId}`).set(seed.campaign, { merge: true })
const writes = [['members', seed.members ?? {}], ['ship', { ...(seed.ship && { state: seed.ship }), ...(seed.shipArt && { art: { art: seed.shipArt } }) }], ['departments', seed.departments ?? {}], ['crew', seed.crew ?? {}], ['craft', seed.craft ?? {}],
  ['logistics', seed.logistics ? { state: seed.logistics } : {}], ['cargo', seed.cargo ?? {}], ['captives', seed.captives ?? {}], ['threads', seed.threads ?? {}],
  ['characters', seed.characters ?? {}], ['sheets', seed.sheets ?? {}], ['gamedata', seed.gamedata ?? {}],
  ['stations', seed.stations ?? {}], ['npcs', seed.npcs ?? {}], ['bestiary', seed.bestiary ?? {}], ['settings', seed.settings ?? {}], ['notes', seed.notes ?? {}], ['enemyShips', seed.enemyShips ?? {}], ['samples', seed.samples ?? {}]]
// Parts kept somewhere other than a collection of the same name. Everything under gm/ is GM-only.
const PATHS = { bestiary: 'gm/bestiary/parts', enemyShips: 'gm/shipyard/list' }
const unknown = (only ?? []).filter((c) => !writes.some(([name]) => name === c))
if (unknown.length) { console.error(`Unknown parts: ${unknown.join(', ')}`); process.exit(1) }
let batch = db.batch(), n = 0, total = 0, skipped = 0
for (const [collection, docs] of writes) {
  if (only && !only.includes(collection)) continue
  for (const [id, data] of Object.entries(docs)) {
    const ref = db.collection(PATHS[collection] ?? collection).doc(id)
    if (merge) {
      if (!(await ref.get()).exists) { skipped++; continue }
      batch.update(ref, data)
    } else if (only) {
      if ((await ref.get()).exists) { skipped++; continue }
      batch.create(ref, data)
    } else batch.set(ref, data)
    if (++n === 400 || collection === 'bestiary') { await batch.commit(); batch = db.batch(); n = 0 }
    total++
  }
}
await batch.commit()
await db.collection('log').add({ at: new Date(), who: 'import script', what: `Imported ${total} records from ${path.split('/').pop()}` })
console.log(`Imported ${total} records into campaigns/${campaignId}.${skipped ? ` Left ${skipped} ${merge ? 'missing' : 'existing'} records alone.` : ''}`)
