import { doc, runTransaction } from 'firebase/firestore'
import { at } from './campaign'
import { db } from './firebase'
import type { Sheet } from './rules/character'
import { type Drug, takeDose } from './rules/drugs'
import { CLOCK, type Clock, putBack } from './rules/medicine'

const sheetRef = (id: string) => doc(db, at(`sheets/${id}`))
export const take = (id: string, key: string, drug: Drug, item: string) => runTransaction(db, async (tx) => {
  const c = { ...CLOCK, ...(await tx.get(doc(db, at('settings/medical')))).data() } as Clock, s = (await tx.get(sheetRef(id))).data() as Sheet
  tx.update(sheetRef(id), { ...takeDose(s, Math.random().toString(36).slice(2, 10), key, drug, item, c) })
})
export const undoDose = (id: string, dose: string) => runTransaction(db, async (tx) => {
  const s = (await tx.get(sheetRef(id))).data() as Sheet, d = s.doses?.find((x) => x.id === dose)
  if (d) tx.update(sheetRef(id), { doses: s.doses!.filter((x) => x.id !== dose), strain: Math.max(0, s.strain - d.strain), ...(d.used && { gear: putBack(s.gear, d.used) }) })
})
