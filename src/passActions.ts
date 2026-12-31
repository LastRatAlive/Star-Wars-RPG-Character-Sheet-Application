import { collection, deleteDoc, doc, getDocs, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore'
import { at } from './campaign'
import { db } from './firebase'
import type { Passed } from './rules/passed'

export const passDie = (p: Passed) => setDoc(doc(collection(db, at('passed'))), { ...p, at: serverTimestamp() })
export const dropDie = (id: string) => deleteDoc(doc(db, at(`passed/${id}`)))
// Dice nobody used go when a fight or the session ends. Only the GM's app does this.
export async function clearPassed() {
  const all = await getDocs(collection(db, at('passed')))
  if (all.empty) return
  const batch = writeBatch(db)
  all.forEach((d) => batch.delete(d.ref))
  await batch.commit()
}
