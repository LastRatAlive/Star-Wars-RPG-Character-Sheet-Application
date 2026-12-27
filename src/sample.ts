import { useEffect, useSyncExternalStore } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { at } from './campaign'
import { db } from './firebase'
import type { Bio } from './model'
import type { Sheet } from './rules/character'

// The made-up character guests can try. Changes stay in this browser tab and are gone on reload.
export const SAMPLE = 'sample'
export interface Sample { bio: Bio; sheet: Sheet }
let now: Sample | null = null
let asked = false
const listeners = new Set<() => void>()
const set = (s: Sample | null) => { now = s; listeners.forEach((f) => f()) }

export async function changeSample(fn: (s: Sample) => Partial<Sample>) {
  if (now) set({ ...now, ...fn(now) })
}
export const changeSampleSheet = (fn: (s: Sheet) => Partial<Sheet>) => changeSample((s) => ({ sheet: { ...s.sheet, ...fn(s.sheet) } }))

export function useSample(enabled: boolean) {
  useEffect(() => {
    if (!enabled || asked) return
    asked = true
    getDoc(doc(db, at(`samples/${SAMPLE}`))).then((s) => set((s.data() as Sample | undefined) ?? null), () => { asked = false })
  }, [enabled])
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => (enabled ? now : null))
}
