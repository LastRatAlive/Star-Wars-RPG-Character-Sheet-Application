import type { CharKey, Gear, Sheet } from './character'
import type { Clock } from './medicine'
import { type Die, parsePool, upgrade } from './roller'

// What a drug does, and for how long. The drugs themselves are campaign data, not in this repo.
// scene: until the scene or fight it was taken in ends. after: from then to the end of the
// session. session: from now to the end of the session. day: until the next day.
export interface DrugEffect {
  when: 'scene' | 'after' | 'session' | 'day'
  chars?: CharKey[]; skills?: string[] // the checks it changes: all of them when neither is given
  dice?: string // added to those checks, as letters
  upgrade?: number // times their ability dice are upgraded
  raise?: Partial<Record<CharKey, number>>
  noRecover?: boolean // can't shake off strain when a scene ends
  note?: string // for the table to apply
}
export interface Drug { name: string; items: string[]; text: string; link: string; strain?: number; keeps?: boolean; effects: DrugEffect[] } // keeps: one item holds many doses
export interface Dose { id: string; key: string; name: string; link: string; over: number; session: number; day: number; strain: number; used?: Gear; effects: DrugEffect[] }
export interface Under extends DrugEffect { key: string; name: string }

export const drugFor = (drugs: Record<string, Drug>, item: string) => Object.entries(drugs).find(([, d]) => d.items.includes(item))
const when = (c: Clock) => ({ over: c.over ?? 0, session: c.session ?? 0, day: c.day })

function on(d: Dose, e: DrugEffect, c: Clock) {
  const now = when(c)
  if (e.when === 'day') return now.day === d.day
  if (now.session !== d.session) return false
  return e.when === 'session' || (e.when === 'scene' ? now.over === d.over : now.over > d.over)
}
export const working = (d: Dose, c: Clock) => d.effects.filter((e) => on(d, e, c))
// A dose still counts while any of it is working or yet to come.
export const isOver = (d: Dose, c: Clock) => working(d, c).length === 0

// Another dose of the same drug makes it last longer, not work harder.
export function underNow(doses: Dose[] | undefined, c: Clock): Under[] {
  const seen = new Set<string>()
  return (doses ?? []).flatMap((d) => d.effects.flatMap((e, i) => {
    if (!on(d, e, c) || seen.has(`${d.key} ${i}`)) return []
    seen.add(`${d.key} ${i}`)
    return [{ ...e, key: d.key, name: d.name }]
  }))
}
// The sheet with what they're on worked out. `under` is only for showing and rolling, never saved.
export const withDrugs = (s: Sheet, c: Clock): Sheet => (s.doses?.length ? { ...s, under: underNow(s.doses, c) } : s)

const MOST = 6
export function raised(chars: Record<CharKey, number>, under: Under[] | undefined) {
  const out = { ...chars }
  for (const u of under ?? []) for (const [k, n] of Object.entries(u.raise ?? {}) as [CharKey, number][]) out[k] = Math.max(out[k], Math.min(MOST, out[k] + n))
  return out
}
export function drugged(dice: Die[], under: Under[] | undefined, skill: string, char: CharKey): Die[] {
  const mine = (under ?? []).filter((u) => (!u.chars && !u.skills) || u.chars?.includes(char) || u.skills?.includes(skill))
  const pool = mine.reduce((p, u) => Array.from({ length: u.upgrade ?? 0 }).reduce<Die[]>((q) => upgrade(q), p), dice)
  return [...pool, ...mine.flatMap((u) => parsePool(u.dice ?? ''))]
}
export const dulled = (under: Under[] | undefined) => under?.find((u) => u.noRecover)?.name

// Uses up the item and starts the drug, clearing away doses that have run out.
export function takeDose(s: Pick<Sheet, 'gear' | 'strain' | 'doses'>, id: string, key: string, drug: Drug, item: string, c: Clock): Pick<Sheet, 'gear' | 'strain' | 'doses'> {
  const i = s.gear.findIndex((g) => g.name === item && g.quantity > 0)
  if (i < 0) throw new Error(`No ${item} left`)
  const used = s.gear[i], strain = drug.strain ?? 0
  return {
    gear: drug.keeps ? s.gear : s.gear.flatMap((g, j) => (j !== i ? [g] : g.quantity > 1 ? [{ ...g, quantity: g.quantity - 1 }] : [])),
    strain: s.strain + strain,
    doses: [...(s.doses ?? []).filter((d) => !isOver(d, c)), { id, key, name: drug.name, link: drug.link, ...when(c), strain, ...(!drug.keeps && { used: { ...used, quantity: 1 } }), effects: drug.effects }],
  }
}
