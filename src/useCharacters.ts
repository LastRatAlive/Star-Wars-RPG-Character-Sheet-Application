import type { Poison } from './rules/poison'
import { collection, doc, documentId, getDoc, getDocs, onSnapshot, query, where } from 'firebase/firestore'
import { useEffect, useMemo, useState } from 'react'
import { at } from './campaign'
import { db } from './firebase'
import { type Armory, EMPTY_ARMORY } from './rules/catalog'
import type { CritTables } from './rules/crits'
import { useDoc } from './data'
import { type Drug, withDrugs } from './rules/drugs'
import { CLOCK, type Clock } from './rules/medicine'
import { usedNow } from './rules/usedTalents'
import type { SymbolData } from './Symbols'
import type { CareerInfo, GameData, Sheet, SkillInfo, SpecInfo } from './rules/character'
import type { CreationInfo, Draft, SpeciesInfo } from './rules/creation'
import type { DriveKind } from './rules/drives'
import type { Note, SharedNote } from './rules/notes'
import { ABOUT } from './rules/people'
import type { PowerInfo } from './rules/forcePower'
import type { SignatureInfo } from './rules/signature'
import type { Npc, NpcTemplate } from './rules/npc'

// A character being made. Submitted ones wait for the GM, who adds them to the party.
export interface DraftRecord { owner: string; player: string; submitted: boolean; draft: Draft }

// The GM gets every sheet. A player asks for only their own; asking for more would be refused.
export function useSheets(isGM: boolean, email: string) {
  const [data, setData] = useState<Record<string, Sheet> | undefined>(undefined)
  useEffect(() => {
    const all = collection(db, at('sheets'))
    return onSnapshot(isGM ? all : query(all, where('owner', '==', email)), (s) => {
      setData(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as Sheet])))
    }, () => setData({}))
  }, [isGM, email])
  const clock = useDoc<Clock>(at('settings/medical'))
  return useMemo(() => data && Object.fromEntries(Object.entries(data).map(([id, s]) => { const c = { ...CLOCK, ...clock }; return [id, { ...withDrugs(s, c), used: usedNow(s.usedTalents, c) }] })), [data, clock])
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

// A campaign that hasn't loaded these yet simply has none.
const optional = <T,>(id: string) => load<{ list: Record<string, T> }>(id).then((d) => d.list, (e): Record<string, T> => { if (/is missing/.test(e.message)) return {}; throw e })
const loadSignatures = () => optional<SignatureInfo>('signatures')
const loadPowers = () => optional<PowerInfo>('powers')

export interface MoralityInfo {
  strengths: { name: string; text: string; weakness: string }[]; weaknesses: { name: string; text: string }[]; deeds: { name: string; conflict: number }[]
}
export const loadMorality = () => load<MoralityInfo>('morality')

export const loadCrits = () => load<CritTables>('crits').catch((e) => { if (/is missing/.test(e.message)) return null; throw e })

export const loadSymbols = () => load<SymbolData>('symbols')
export const loadSpec = (key: string) => load<SpecInfo>(`spec-${key}`)

export type SpecIndex = Record<string, { name: string; universal: boolean }>

// Skills, careers, and only the talent trees this sheet needs.
export function useGameData(sheet: Sheet | undefined) {
  const [state, setState] = useState<{ data: GameData; index: SpecIndex } | undefined>(undefined)
  const [error, setError] = useState('')
  const need = sheet ? [...new Set([...sheet.specs.map((s) => s.key), ...sheet.requests.flatMap((r) => ('spec' in r ? [r.spec] : []))])].sort().join(' ') : ''
  const ready = !!sheet
  useEffect(() => {
    if (!ready) return
    let live = true
    const keys = need ? need.split(' ') : []
    Promise.all([
      load<{ list: Record<string, SkillInfo> }>('skills'), load<{ list: Record<string, CareerInfo> }>('careers'), load<{ list: SpecIndex }>('specs'), loadSignatures(), loadPowers(),
      Promise.all(keys.map(loadSpec)),
    ]).then(([skills, careers, specs, signatures, powers, trees]) => {
      if (live) setState({ data: { skills: skills.list, careers: careers.list, signatures, powers, specs: Object.fromEntries(keys.map((k, i) => [k, trees[i]])) }, index: specs.list })
    }).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [need, ready])
  return { ...state, error }
}

// Weapons or gear to pick from, read when someone first opens the list.
export const loadCatalog = <T,>(part: 'weapons' | 'gear') => load<{ list: T[] }>(`catalog-${part}`).then((d) => d.list)

// Official names to suggest while typing an obligation, duty or motivation.
export const loadDriveNames = () => load<Partial<Record<DriveKind, string[]>>>('drives')

// What the character builder needs besides the skills, careers and talent trees.
export function useCreation() {
  const [state, setState] = useState<{ species: Record<string, SpeciesInfo>; creation: CreationInfo; careers: Record<string, CareerInfo> } | undefined>(undefined)
  const [error, setError] = useState('')
  useEffect(() => {
    Promise.all([load<{ list: Record<string, SpeciesInfo> }>('species'), load<CreationInfo>('creation'), load<{ list: Record<string, CareerInfo> }>('careers')])
      .then(([species, creation, careers]) => setState({ species: species.list, creation, careers: careers.list })).catch((e) => setError(e.message))
  }, [])
  return { ...state, error }
}

// Characters being made. The GM sees everyone's; a player sees their own.
export function useDrafts(isGM: boolean, email: string) {
  const [data, setData] = useState<Record<string, DraftRecord> | undefined>(undefined)
  useEffect(() => {
    const all = collection(db, at('drafts'))
    return onSnapshot(isGM ? all : query(all, where('owner', '==', email)), (s) => {
      setData(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as DraftRecord])))
    }, () => setData({}))
  }, [isGM, email])
  return data
}

// Private notes. The GM gets everyone's; a player gets their own.
export function useNotes(all: boolean, email: string) {
  const [data, setData] = useState<Record<string, Note> | undefined>(undefined)
  useEffect(() => {
    const list = collection(db, at('journal'))
    return onSnapshot(all ? list : query(list, where('owner', '==', email)), (s) => {
      setData(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as Note])))
    }, () => setData({}))
  }, [all, email])
  return data
}

// The table's shared notes about people, without reading the rest of the shared notes.
export function useTableNotes() {
  const [data, setData] = useState<Record<string, SharedNote> | undefined>(undefined)
  useEffect(() => onSnapshot(query(collection(db, at('sharedNotes')), where(documentId(), '>=', ABOUT), where(documentId(), '<', `${ABOUT}\uf8ff`)),
    (s) => setData(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as SharedNote]))), () => setData({})), [])
  return data
}

// Undefined until it has loaded, so the page doesn't offer the wrong list for a moment.
export function useArmory() {
  const [armory, setArmory] = useState<Armory | undefined>(undefined)
  useEffect(() => onSnapshot(doc(db, at('settings/armory')), (s) => setArmory({ ...EMPTY_ARMORY, ...s.data() }), () => setArmory(EMPTY_ARMORY)), [])
  return armory
}

// What each drug does. A campaign without this data simply has no Use buttons.
export function useDrugs() {
  const [drugs, setDrugs] = useState<Record<string, Drug>>({})
  useEffect(() => { optional<Drug>('drugs').then(setDrugs).catch(() => {}) }, [])
  return drugs
}

export function usePoisons() {
  const [poisons, setPoisons] = useState<Record<string, Poison>>({})
  useEffect(() => { optional<Poison>('poisons').then(setPoisons).catch(() => {}) }, [])
  return poisons
}

// Every Force power's tree, for a statblock that uses them.
export function usePowers(on: boolean) {
  const [powers, setPowers] = useState<Record<string, PowerInfo>>({})
  useEffect(() => { if (on) loadPowers().then(setPowers).catch(() => {}) }, [on])
  return powers
}

export function useSkills() {
  const [skills, setSkills] = useState<Record<string, SkillInfo> | undefined>(undefined)
  const [error, setError] = useState('')
  useEffect(() => { load<{ list: Record<string, SkillInfo> }>('skills').then((d) => setSkills(d.list)).catch((e) => setError(e.message)) }, [])
  return { skills, error }
}

// The GM's bestiary: a few large records, read only when the GM opens the search.
let bestiary: Promise<NpcTemplate[]> | undefined
export function loadBestiary() {
  bestiary ??= getDocs(collection(db, at('gm/bestiary/parts'))).then((s) => s.docs.flatMap((d) => (d.data() as { list: NpcTemplate[] }).list))
  bestiary.catch(() => { bestiary = undefined })
  return bestiary
}

// The GM gets every NPC; a player gets only those lent to them.
export function useNpcs(isGM: boolean, email: string, enabled: boolean) {
  const [data, setData] = useState<Record<string, Npc> | undefined>(undefined)
  useEffect(() => {
    if (!enabled) return
    const all = collection(db, at('npcs'))
    return onSnapshot(isGM ? all : query(all, where('player', '==', email)), (s) => {
      setData(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as Npc])))
    }, () => setData({}))
  }, [isGM, email, enabled])
  return data
}
