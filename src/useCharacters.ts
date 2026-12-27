import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { at } from './campaign'
import { db } from './firebase'
import type { CareerInfo, GameData, Sheet, SkillInfo, SpecInfo } from './rules/character'

// The GM gets every sheet. A player asks for only their own; asking for more would be refused.
export function useSheets(isGM: boolean, email: string) {
  const [data, setData] = useState<Record<string, Sheet> | undefined>(undefined)
  useEffect(() => {
    const all = collection(db, at('sheets'))
    return onSnapshot(isGM ? all : query(all, where('owner', '==', email)), (s) => {
      setData(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as Sheet])))
    }, () => setData({}))
  }, [isGM, email])
  return data
}

// Rules data hardly ever changes, so each record is read once per visit and kept.
const loaded = new Map<string, Promise<unknown>>()
function load<T>(id: string): Promise<T> {
  if (!loaded.has(id)) {
    const p = getDoc(doc(db, at(`gamedata/${id}`))).then((s) => { if (!s.exists()) throw new Error(`Rules data "${id}" is missing`); return s.data() })
    p.catch(() => loaded.delete(id))
    loaded.set(id, p)
  }
  return loaded.get(id) as Promise<T>
}

export type SpecIndex = Record<string, { name: string; universal: boolean }>

// Skills, careers, and only the talent trees this sheet needs.
export function useGameData(sheet: Sheet | undefined) {
  const [state, setState] = useState<{ data: GameData; index: SpecIndex } | undefined>(undefined)
  const [error, setError] = useState('')
  const need = sheet ? [...new Set([...sheet.specs.map((s) => s.key), ...sheet.requests.flatMap((r) => (r.kind === 'skill' ? [] : [r.spec]))])].sort().join(' ') : ''
  const ready = !!sheet
  useEffect(() => {
    if (!ready) return
    let live = true
    const keys = need ? need.split(' ') : []
    Promise.all([
      load<{ list: Record<string, SkillInfo> }>('skills'), load<{ list: Record<string, CareerInfo> }>('careers'), load<{ list: SpecIndex }>('specs'),
      Promise.all(keys.map((k) => load<SpecInfo>(`spec-${k}`))),
    ]).then(([skills, careers, specs, trees]) => {
      if (live) setState({ data: { skills: skills.list, careers: careers.list, specs: Object.fromEntries(keys.map((k, i) => [k, trees[i]])) }, index: specs.list })
    }).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [need, ready])
  return { ...state, error }
}
