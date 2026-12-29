import type { Toxin } from './poison'
import type { Stance } from './stance'
import type { Effects } from './effects'
import type { Spent } from './turn'
import { heldDefense } from './qualities'
import { charsNow, type Injury } from './crits'
import { addPower, type Committed, type OwnedPower, type PowerInfo, powerPrice } from './forcePower'
import { type Morality, type MoralityStory, thresholds } from './morality'
import { type OwnedSignature, type SignatureInfo, signaturePrice, upgradePrice } from './signature'
import type { Drive } from './drives'
import type { Care } from './medicine'
import { type Dose, drugged, raised, type Under } from './drugs'
import type { Obligation, ObligationChange, ObligationNow, ObligationRequest } from './obligation'
import { dicePool } from './dice'
import type { Die } from './roller'
import { talentDice } from './talentDice'

// Character sheet rules for FFG Star Wars. Every number on the sheet that can be worked out
// is worked out here, with the parts that make it up, so the page can show why it is what it is.
export type CharKey = 'BR' | 'AG' | 'INT' | 'CUN' | 'WIL' | 'PR'
export const CHARACTERISTICS: Record<CharKey, string> = {
  BR: 'Brawn', AG: 'Agility', INT: 'Intellect', CUN: 'Cunning', WIL: 'Willpower', PR: 'Presence',
}
export type StatKey = 'wounds' | 'strain' | 'soak' | 'meleeDefense' | 'rangedDefense' | 'encumbrance' | 'forceRating'

// Game data, loaded from the campaign's database rather than kept in this public repo.
export interface SkillInfo { name: string; char: CharKey; group: 'General' | 'Combat' | 'Knowledge' }
export interface TalentCell {
  key: string; name: string; ranked: boolean; type: string; text: string; cost: number
  effects: Partial<Record<StatKey, number>>
  links: ('up' | 'down' | 'left' | 'right')[]
}
export interface SpecInfo { name: string; universal: boolean; skills: string[]; cells: TalentCell[] } // 20 cells: 5 rows of 4
export interface CareerInfo { name: string; skills: string[]; specs: string[] }

export interface Weapon {
  name: string; skill: string; damage: number | null; addBrawn: boolean; crit: number | null
  range: string; qualities: string; encumbrance: number
  held?: boolean // in hand, for one that adds to defense
}
export interface Gear {
  name: string; quantity: number; encumbrance: number; note: string
  worn: boolean; soak: number; defense: number // soak and defense count only while worn
  link?: string // a page with its full rules
}
export interface Adjustment { stat: StatKey; amount: number; why: string }
export type Request =
  | { id: string; kind: 'skill'; skill: string }
  | { id: string; kind: 'talent'; spec: string; cell: number; char?: CharKey } // char: what Dedication raises
  | { id: string; kind: 'spec'; spec: string }
  | { id: string; kind: 'signature'; ability: string; spec: string } // spec: the tree it attaches to
  | { id: string; kind: 'upgrade'; ability: string; cell: number }
  | { id: string; kind: 'power'; power: string; cell: number } // cell 0: the Force power itself

export interface Sheet {
  owner: string // the player's email; '' until the GM assigns one
  chars: Record<CharKey, number>
  startBrawn: number // thresholds use the values from character creation
  startWillpower: number
  species: { wounds: number; strain: number }
  trueSpecies?: string // when the public bio shows something else: only the player and the GM see this
  forceRating: number
  xpTotal: number
  xpAvailable: number
  credits: number
  career: string
  specs: { key: string; bought: number[] }[]
  signatures?: OwnedSignature[]
  powers?: OwnedPower[] // Force powers
  committed?: Committed[] // Force dice held in ongoing effects
  conflict?: number // from using the dark side; only the GM lowers it
  darkSide?: boolean // a dark side Force user, set by the GM
  morality?: Morality // only for characters who use it; only the GM changes it
  moralityStory?: MoralityStory
  extraCareerSkills: string[] // from talents such as Well Read
  skills: Record<string, number>
  wounds: number
  strain: number
  crits: Injury[]
  weapons: Weapon[]
  gear: Gear[]
  care?: Care // treatment so far; only the GM's app writes it
  stance?: Stance // cover and guarded stance in the current fight
  effects?: Effects // what hits in the current fight did to them
  spent?: Spent // what they've used of their turn
  doses?: Dose[] // drugs taken, until they've fully worn off
  toxins?: Toxin[] // poisons they have yet to resist
  usedTalents?: Record<string, string> // once a session or encounter ones, with when they were used
  used?: string[] // those not back yet: worked out by the app, never saved
  under?: Under[] // what those are doing now: worked out by the app, never saved
  recovered?: number // the scene they last caught their breath after
  adjustments: Adjustment[]
  abilities?: { name: string; text: string }[] // from the species
  background: string
  drives?: Drive[] // duty and motivation
  // Only the GM changes obligations. The player writes the story behind each, by its id.
  obligations?: Obligation[]
  obligationNotes?: Record<string, string>
  obligationLog?: ObligationChange[]
  obligationNow?: ObligationNow | null
  obligationRequests?: ObligationRequest[] // the player's, waiting for the GM
  requests: Request[]
}

export interface GameData {
  skills: Record<string, SkillInfo>
  careers: Record<string, CareerInfo>
  specs: Record<string, SpecInfo> // the trees loaded so far
  signatures?: Record<string, SignatureInfo>
  powers?: Record<string, PowerInfo>
}

// Characteristics as they are now, with injuries and drugs counted.
export const nowChars = (s: Pick<Sheet, 'chars' | 'crits' | 'under'>) => raised(charsNow(s.chars, s.crits), s.under)

export interface Derived { value: number; parts: { label: string; amount: number }[] }

export function boughtTalents(sheet: Sheet, specs: Record<string, SpecInfo>) {
  return sheet.specs.flatMap((s) => s.bought.flatMap((i) => specs[s.key]?.cells[i] ?? []))
}

// Bought talents with their ranks. An unranked talent bought in two trees still counts once.
export function talentRanks(sheet: Sheet, specs: Record<string, SpecInfo>) {
  const out = new Map<string, { cell: TalentCell; ranks: number }>()
  for (const cell of boughtTalents(sheet, specs)) {
    const have = out.get(cell.key)
    if (!have) out.set(cell.key, { cell, ranks: 1 })
    else if (cell.ranked) have.ranks++
  }
  return [...out.values()].sort((a, b) => a.cell.name.localeCompare(b.cell.name))
}

// Only one suit of armor counts at a time: the one with the most soak. Something worn that gives
// defense but no soak, such as a personal shield, can go with it.
export const isSuit = (g: Pick<Gear, 'soak'>) => g.soak > 0
export function wornNow(gear: Gear[]): Gear[] {
  const worn = gear.filter((g) => g.worn)
  const suit = worn.filter(isSuit).reduce<Gear | null>((m, g) => (!m || g.soak > m.soak || (g.soak === m.soak && g.defense > m.defense) ? g : m), null)
  return worn.filter((g) => !isSuit(g) || g === suit)
}
// Puts an item on or takes it off. Putting on a suit takes off the one worn before.
export const wear = (gear: Gear[], at: number): Gear[] => {
  const on = !gear[at].worn
  return gear.map((g, i) => (i === at ? { ...g, worn: on } : on && isSuit(gear[at]) && isSuit(g) && g.worn ? { ...g, worn: false } : g))
}

export function derive(sheet: Sheet, specs: Record<string, SpecInfo>): Record<StatKey, Derived> {
  const shield = heldDefense(sheet.weapons)
  const worn = wornNow(sheet.gear), chars = nowChars(sheet)
  const best = (key: 'soak' | 'defense') => worn.reduce((m, g) => (g[key] > m.amount ? { label: g.name, amount: g[key] } : m), { label: '', amount: 0 })
  const moral = thresholds(sheet), side = sheet.darkSide ? 'Dark side' : 'Light side paragon'
  const base: Record<StatKey, Derived['parts']> = {
    wounds: [{ label: 'Species', amount: sheet.species.wounds }, { label: 'Starting Brawn', amount: sheet.startBrawn }, { label: side, amount: moral.wounds }],
    strain: [{ label: 'Species', amount: sheet.species.strain }, { label: 'Starting Willpower', amount: sheet.startWillpower }, { label: side, amount: moral.strain }, { label: 'Obligation this session', amount: -(sheet.obligationNow?.strain ?? 0) }],
    soak: [{ label: 'Brawn', amount: chars.BR }, best('soak')],
    meleeDefense: [best('defense'), { label: 'In hand', amount: shield.melee }],
    rangedDefense: [best('defense'), { label: 'In hand', amount: shield.ranged }],
    encumbrance: [{ label: 'Base', amount: 5 }, { label: 'Brawn', amount: chars.BR }],
    forceRating: [{ label: 'Base', amount: sheet.forceRating }],
  }
  const talents = talentRanks(sheet, specs)
  const result = {} as Record<StatKey, Derived>
  for (const stat of Object.keys(base) as StatKey[]) {
    const parts = [
      ...base[stat],
      ...talents.map(({ cell, ranks }) => ({ label: ranks > 1 ? `${cell.name} ×${ranks}` : cell.name, amount: (cell.effects[stat] ?? 0) * ranks })),
      ...sheet.adjustments.filter((a) => a.stat === stat).map((a) => ({ label: a.why, amount: a.amount })),
    ].filter((p) => p.amount !== 0)
    result[stat] = { value: parts.reduce((sum, p) => sum + p.amount, 0), parts }
  }
  return result
}

// Worn armor counts as 3 encumbrance less.
export function carried(sheet: Sheet) {
  const worn = wornNow(sheet.gear)
  const gear = sheet.gear.reduce((sum, g) => sum + (worn.includes(g) ? Math.max(0, g.encumbrance - 3) + g.encumbrance * (g.quantity - 1) : g.encumbrance * g.quantity), 0)
  return gear + sheet.weapons.reduce((sum, w) => sum + w.encumbrance, 0)
}

export function careerSkills(sheet: Sheet, data: GameData) {
  return new Set([
    ...(data.careers[sheet.career]?.skills ?? []),
    ...sheet.specs.flatMap((s) => data.specs[s.key]?.skills ?? []),
    ...sheet.extraCareerSkills,
  ])
}

// `plain` leaves talents out, for a roll where the player picks them.
export function skillDice(sheet: Sheet, skill: string, data: GameData, plain = false): Die[] {
  const info = data.skills[skill]
  if (!info) return []
  const { yellow, green } = dicePool(nowChars(sheet)[info.char], sheet.skills[skill] ?? 0)
  return [...drugged([...Array<Die>(yellow).fill('y'), ...Array<Die>(green).fill('g')], sheet.under, skill, info.char), ...(plain ? [] : talentDice(talentRanks(sheet, data.specs), skill))]
}

// Spending XP. Each function gives the cost, or the reason it isn't allowed.
export type Price = { ok: true; cost: number } | { ok: false; why: string }
const no = (why: string): Price => ({ ok: false, why })

export function skillPrice(sheet: Sheet, skill: string, data: GameData): Price {
  if (!data.skills[skill]) return no('Unknown skill')
  const next = (sheet.skills[skill] ?? 0) + 1
  if (next > 5) return no('Already at rank 5')
  return { ok: true, cost: next * 5 + (careerSkills(sheet, data).has(skill) ? 0 : 5) }
}

// The cells joined to this one. The link counts if either cell draws it.
export function neighbors(cells: TalentCell[], i: number) {
  const sides = [
    { ok: i >= 4, to: i - 4, mine: 'up', theirs: 'down' },
    { ok: i + 4 < cells.length, to: i + 4, mine: 'down', theirs: 'up' },
    { ok: i % 4 > 0, to: i - 1, mine: 'left', theirs: 'right' },
    { ok: i % 4 < 3, to: i + 1, mine: 'right', theirs: 'left' },
  ] as const
  return sides.filter((s) => s.ok && (cells[i].links.includes(s.mine) || cells[s.to].links.includes(s.theirs))).map((s) => s.to)
}

export function talentPrice(sheet: Sheet, spec: string, i: number, data: GameData): Price {
  const mine = sheet.specs.find((s) => s.key === spec)
  const cells = data.specs[spec]?.cells
  if (!mine || !cells?.[i]) return no('Not one of your specializations')
  if (mine.bought.includes(i)) return no('Already bought')
  if (i >= 4 && !neighbors(cells, i).some((n) => mine.bought.includes(n))) return no('Buy a connected talent first')
  // An unranked talent already owned from another tree is filled in for free.
  const owned = !cells[i].ranked && cells[i].key !== DEDICATION && boughtTalents(sheet, data.specs).some((c) => c.key === cells[i].key)
  return { ok: true, cost: owned ? 0 : cells[i].cost }
}

export function specPrice(sheet: Sheet, spec: string, universal: boolean, data: GameData): Price {
  if (sheet.specs.some((s) => s.key === spec)) return no('Already have this specialization')
  const inCareer = universal || !!data.careers[sheet.career]?.specs.includes(spec)
  return { ok: true, cost: 10 * (sheet.specs.length + 1) + (inCareer ? 0 : 10) }
}

export const DEDICATION = 'DEDI'

export function requestPrice(sheet: Sheet, r: Request, data: GameData): Price {
  if (r.kind === 'skill') return skillPrice(sheet, r.skill, data)
  if (r.kind === 'spec') return data.specs[r.spec] ? specPrice(sheet, r.spec, data.specs[r.spec].universal, data) : no('Unknown specialization')
  if (r.kind === 'signature') return signaturePrice(sheet, r.ability, r.spec, data)
  if (r.kind === 'upgrade') return upgradePrice(sheet, r.ability, r.cell, data)
  if (r.kind === 'power') return powerPrice(sheet, r.power, r.cell, data)
  const price = talentPrice(sheet, r.spec, r.cell, data)
  if (price.ok && data.specs[r.spec].cells[r.cell].key === DEDICATION) {
    if (!r.char) return no('Choose a characteristic to raise')
    if (sheet.chars[r.char] >= 6) return no('A characteristic can\'t go above 6')
  }
  return price
}

// Buys what was asked for. The price is worked out again here, never taken from the request.
export function applyRequest(sheet: Sheet, r: Request, data: GameData): { sheet: Sheet; cost: number } {
  const price = requestPrice(sheet, r, data)
  if (!price.ok) throw new Error(price.why)
  if (price.cost > sheet.xpAvailable) throw new Error(`Costs ${price.cost} XP, but only ${sheet.xpAvailable} is available`)
  const next: Sheet = { ...sheet, xpAvailable: sheet.xpAvailable - price.cost, requests: sheet.requests.filter((x) => x.id !== r.id) }
  if (r.kind === 'skill') next.skills = { ...sheet.skills, [r.skill]: (sheet.skills[r.skill] ?? 0) + 1 }
  if (r.kind === 'spec') next.specs = [...sheet.specs, { key: r.spec, bought: [] }]
  if (r.kind === 'power') next.powers = addPower(sheet.powers, r.power, r.cell)
  if (r.kind === 'signature') next.signatures = [...(sheet.signatures ?? []), { key: r.ability, spec: r.spec, bought: [] }]
  if (r.kind === 'upgrade') next.signatures = (sheet.signatures ?? []).map((s) => (s.key === r.ability ? { ...s, bought: [...s.bought, r.cell].sort((a, b) => a - b) } : s))
  if (r.kind === 'talent') {
    next.specs = sheet.specs.map((s) => (s.key === r.spec ? { ...s, bought: [...s.bought, r.cell].sort((a, b) => a - b) } : s))
    if (r.char && data.specs[r.spec].cells[r.cell].key === DEDICATION) next.chars = { ...sheet.chars, [r.char]: sheet.chars[r.char] + 1 }
  }
  return { sheet: next, cost: price.cost }
}

// The sheet as it would be with every waiting request approved, in order. A request that no
// longer works is listed with the reason.
export function preview(sheet: Sheet, data: GameData) {
  let after = sheet
  const lines = sheet.requests.map((r) => {
    try {
      const done = applyRequest(after, r, data)
      after = done.sheet
      return { request: r, cost: done.cost, problem: '' }
    } catch (e) {
      return { request: r, cost: 0, problem: (e as Error).message }
    }
  })
  return { after, lines }
}
