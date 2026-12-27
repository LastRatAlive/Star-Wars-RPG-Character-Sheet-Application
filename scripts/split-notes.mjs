// One-time change for campaigns made before players could keep several notes: copies each
// character's single notes page into its player's own notes. The old page is left in place, and
// a copy that already exists is left alone, so it is safe to run twice.
//   node scripts/split-notes.mjs <campaign-id>
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const campaignId = process.argv[2]
if (!campaignId) { console.error('Usage: node scripts/split-notes.mjs <campaign-id>'); process.exit(1) }
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId: 'demo-iron-aegis' } : { credential: applicationDefault(), projectId: 'star-wars-rpg-e47cd' })
const db = getFirestore(), root = db.doc(`campaigns/${campaignId}`)
for (const d of (await root.collection('notes').get()).docs) {
  const owner = (await root.collection('sheets').doc(d.id).get()).get('owner'), text = d.get('text') ?? ''
  const ref = root.collection('journal').doc(`start-${d.id}`)
  if (!owner || !text.trim()) { console.log(d.id, 'nothing to copy, or no player'); continue }
  if ((await ref.get()).exists) { console.log(d.id, 'already copied'); continue }
  await ref.create({ owner, title: 'Journal', text, at: Date.now() })
  console.log(d.id, 'copied', text.length, 'characters')
}
