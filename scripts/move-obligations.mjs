// One-time change for campaigns made before obligation had its own page: moves each sheet's
// obligations out of "drives" into the list only the GM can change. Safe to run twice.
//   node scripts/move-obligations.mjs <campaign-id>
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const campaignId = process.argv[2]
if (!campaignId) { console.error('Usage: node scripts/move-obligations.mjs <campaign-id>'); process.exit(1) }
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId: 'demo-iron-aegis' } : { credential: applicationDefault(), projectId: 'star-wars-rpg-e47cd' })
const db = getFirestore()
const sheets = await db.collection(`campaigns/${campaignId}/sheets`).get()
for (const { ref, id } of sheets.docs) {
  const moved = await db.runTransaction(async (tx) => {
    const s = (await tx.get(ref)).data()
    const old = (s.drives ?? []).filter((d) => d.kind === 'obligation')
    if (!old.length || s.obligations?.length) return 0
    const list = old.map((d, i) => ({ ...d, id: `start${i + 1}` }))
    tx.update(ref, {
      drives: s.drives.filter((d) => d.kind !== 'obligation'),
      obligations: list.map(({ id, name, value }) => ({ id, name, value })),
      obligationNotes: Object.fromEntries(list.filter((d) => d.note).map((d) => [d.id, d.note])),
    })
    return old.length
  })
  console.log(id, moved ? `moved ${moved}` : 'nothing to move')
}
