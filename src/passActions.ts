import { collection, deleteDoc, doc, getDocs, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore'
import { at } from './campaign'
import { db } from './firebase'
import type { Passed } from './rules/passed'

export const passDie = (p: Passed) => setDoc(doc(collection(db, at('passed'))), { ...p, at: serverTimestamp() })
export const dropDie = (id: string) => deleteDoc(doc(db, at(`passed/${id}`)))
// Dice nobody used go when the fight they came from ends, and the rest when any does. At the end of
// a session they all go. Only the GM's app does this.
// `next` takes only those nobody was chosen for, as when a scene is finished.
export async function clearPassed(scene?: string, next = false) {
  const all = await getDocs(collection(db, at('passed')))
  const old = all.docs.filter((d) => (next ? d.get('scene') === scene && !d.get('to') : !scene || !d.get('scene') || d.get('scene') === scene))
  if (!old.length) return
  const batch = writeBatch(db)
  old.forEach((d) => batch.delete(d.ref))
  await batch.commit()
}
