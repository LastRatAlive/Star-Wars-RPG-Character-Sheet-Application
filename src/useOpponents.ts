import { doc, setDoc } from 'firebase/firestore'
import { useEffect, useMemo } from 'react'
import { at } from './campaign'
import { useCollection, useDoc } from './data'
import { db } from './firebase'
import type { Bio } from './model'
import type { Encounter } from './rules/encounter'
import { known, type Opponent, opponents } from './rules/opposed'
import { useNpcs, useSheets, useSkills } from './useCharacters'

// Players can't read other people's skills, so the GM's app shares the dice each known person
// resists with. The GM's own list has everyone in it.
interface Shared { people: string }
const PATH = 'settings/opposed'
export function useKnown(): Record<string, Opponent> {
  const shared = useDoc<Shared>(at(PATH))
  return useMemo(() => { try { return shared ? JSON.parse(shared.people) : {} } catch { return {} } }, [shared])
}

// Only for the GM: players can't read these records.
export function useEveryone() {
  const npcs = useNpcs(true, '', true), sheets = useSheets(true, ''), { skills } = useSkills()
  const bios = useCollection<Bio>(at('characters')), enc = useDoc<Encounter>(at('combat/state'))
  return useMemo(() => (npcs && sheets && bios && skills && enc !== undefined ? opponents(npcs, sheets, bios, enc, skills) : undefined), [npcs, sheets, bios, enc, skills])
}

// Runs in the GM's open app. It writes only when something changed, so two tabs don't answer each other.
export function OpposedEngine() {
  const everyone = useEveryone(), shared = useDoc<Shared>(at(PATH))
  const next = useMemo(() => everyone && JSON.stringify(known(everyone)), [everyone])
  useEffect(() => {
    if (!next || shared === undefined || shared?.people === next) return
    const t = setTimeout(() => { setDoc(doc(db, at(PATH)), { people: next }).catch((e) => console.warn('Opposed dice not shared:', e)) }, 500)
    return () => clearTimeout(t)
  }, [next, shared])
  return null
}
