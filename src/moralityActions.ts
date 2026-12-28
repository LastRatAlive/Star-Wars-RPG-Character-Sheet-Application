import { doc, runTransaction, updateDoc } from 'firebase/firestore'
import { at, campaignPath } from './campaign'
import { db } from './firebase'
import type { Sheet } from './rules/character'
import { limit, settle, sideAt, START, unsettle } from './rules/morality'

// All of these are the GM's. Each works on the saved sheet, so Conflict a player takes at the
// same moment isn't lost.
const change = (id: string, fn: (s: Sheet) => Partial<Sheet>) => runTransaction(db, async (tx) => {
  const ref = doc(db, at(`sheets/${id}`)), s = (await tx.get(ref)).data() as Sheet | undefined
  if (!s) throw new Error('That character is gone')
  tx.update(ref, fn(s))
})

// Whether new Force users are made with Morality. Characters who already have one keep it.
export const switchMorality = (on: boolean) => updateDoc(doc(db, campaignPath), { 'modules.morality': on })

export const startMorality = (id: string) => change(id, (s) => (s.morality ? {} : { morality: { value: START, log: [] }, conflict: 0 }))
export const setMorality = (id: string, value: number) => change(id, (s) => {
  if (!s.morality) return {}
  const v = limit(value)
  return { morality: { ...s.morality, value: v }, darkSide: sideAt(v, !!s.darkSide) }
})
export const addConflict = (id: string, by: number) => change(id, (s) => (s.morality ? { conflict: Math.max(0, (s.conflict ?? 0) + by) } : {}))
export const setTriggered = (id: string, triggered: boolean) => change(id, (s) => (s.morality ? { morality: { ...s.morality, triggered } } : {}))
export const undoSession = (id: string) => change(id, unsettle)

export interface SessionEntry { id: string; roll: number; engaged: boolean }
// The whole party's end of session is saved together, or not at all.
export const endSession = (entries: SessionEntry[]) => runTransaction(db, async (tx) => {
  const now = Date.now(), refs = entries.map((e) => doc(db, at(`sheets/${e.id}`)))
  const sheets = await Promise.all(refs.map((r) => tx.get(r)))
  entries.forEach((e, i) => tx.update(refs[i], settle(sheets[i].data() as Sheet, e.roll, e.engaged, now).fields))
})
