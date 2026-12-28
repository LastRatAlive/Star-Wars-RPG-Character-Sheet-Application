import { doc, runTransaction, updateDoc } from 'firebase/firestore'
import type { Destiny } from './actions'
import { at } from './campaign'
import { db } from './firebase'
import type { Sheet } from './rules/character'
import { commit } from './rules/forcePower'
import { hurt, type Npc } from './rules/npc'
import { changeSampleSheet, SAMPLE } from './sample'

export type ForceUser = { kind: 'character' | 'npc'; id: string }

// Uses the results that don't come freely: one destiny point flips, and the user takes a strain
// for each. A light side character takes Conflict too. All of it is saved together, or none.
export const giveIn = (who: ForceUser, n: number, dark: boolean, side: 'light' | 'dark', player: string): Promise<unknown> => {
  const price = (s: Sheet): Partial<Sheet> => ({ strain: s.strain + n, ...(!dark && { conflict: (s.conflict ?? 0) + n }) })
  if (who.id === SAMPLE) return changeSampleSheet(price)
  return runTransaction(db, async (tx) => {
    const ref = doc(db, at(`${who.kind === 'npc' ? 'npcs' : 'sheets'}/${who.id}`)), pool = doc(db, at('settings/destiny'))
    const [me, d] = [(await tx.get(ref)).data() as Sheet | Npc, (await tx.get(pool)).data() as Destiny | undefined]
    // A table that isn't using the app's destiny pool flips its own point.
    if (d) {
      if (d[side] < 1) throw new Error(`There are no ${side} side destiny points left to flip`)
      const by = side === 'light' ? -1 : 1
      tx.update(pool, { light: d.light + by, dark: d.dark - by, last: `${player} spent a ${side} side point` })
    }
    if (who.kind === 'npc') { const after = hurt(me as Npc, 0, n); tx.update(ref, { taken: after.taken, strainTaken: after.strainTaken }) }
    else tx.update(ref, price(me as Sheet))
  })
}

export const commitDice = (id: string, name: string, by: number, rating: number): Promise<unknown> => {
  const change = (s: Sheet): Partial<Sheet> => ({ committed: commit(s.committed, name, by, rating) })
  if (id === SAMPLE) return changeSampleSheet(change)
  const ref = doc(db, at(`sheets/${id}`))
  return runTransaction(db, async (tx) => { tx.update(ref, change((await tx.get(ref)).data() as Sheet)) })
}

// The GM's own controls.
export const setConflict = (id: string, conflict: number) => updateDoc(doc(db, at(`sheets/${id}`)), { conflict })
export const setDarkSide = (id: string, darkSide: boolean) => updateDoc(doc(db, at(`sheets/${id}`)), { darkSide })
