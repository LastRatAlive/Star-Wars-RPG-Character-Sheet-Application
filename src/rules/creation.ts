// Character creation. A draft records only the choices; build() works out the whole sheet from
// them each time, so undoing a choice can never leave a stray number behind.
import { type CatalogGear, type CatalogWeapon, addGear, toWeapon } from './catalog'
import {
  applyRequest, requestPrice, type CharKey, CHARACTERISTICS, DEDICATION, type GameData, type Sheet, specPrice, skillPrice, talentPrice,
} from './character'
import { type Drive, type DriveKind, total } from './drives'
import { addPower, forceRating, powerPrice } from './forcePower'
import { type MoralityStory, NO_STORY, sideAt, START } from './morality'

export interface Training { count: number; from: 'career' | 'spec' | 'noncareer' | 'any' | 'General' | 'Combat' | 'Knowledge' }
export interface SpeciesTalent { key: string; name: string; text: string; effects: Partial<Record<'wounds' | 'strain' | 'soak' | 'meleeDefense' | 'rangedDefense' | 'encumbrance' | 'forceRating', number>>; ranks: number }
export interface Grants { skills: Record<string, number>; career: string[]; talents: SpeciesTalent[]; xp: number; training: Training[] }
export interface SpeciesOption extends Grants { key: string; name: string; text: string }
export interface Choice { key: string; name: string; options: SpeciesOption[] }
export interface SubSpecies extends SpeciesOption { choices: Choice[] }
export interface SpeciesInfo extends Grants {
  name: string; chars: Record<CharKey, number>; wounds: number; strain: number
  encumbrance: number; credits: number; noForce: boolean; limits?: Record<string, number> // skills that may start above rank 2
  choices: Choice[]; subs: SubSpecies[]
}
export interface CreationInfo {
  careers: Record<string, { ranks: number; specRanks: number; force: number }>
  specs: Record<string, { skills: string[]; force: number; minForce: number }>
}
export interface Rules { species: Record<string, SpeciesInfo>; creation: CreationInfo; data: GameData; obligation?: boolean; morality?: boolean } // obligation: on unless false; morality: only when true, and only for Force users

export const STARTING_CREDITS = 500
export const MAX_CHAR = 5
export const MAX_RANK = 2

// Extra obligation taken for a bonus. Each can be taken once.
export const BONUSES = {
  xp5: { label: '+5 XP', cost: 5, xp: 5, credits: 0 },
  xp10: { label: '+10 XP', cost: 10, xp: 10, credits: 0 },
  cr1000: { label: '+1,000 credits', cost: 5, xp: 0, credits: 1000 },
  cr2500: { label: '+2,500 credits', cost: 10, xp: 0, credits: 2500 },
} as const
export type BonusKey = keyof typeof BONUSES

// What a Force user gets with their Morality. In a campaign that also uses obligation they start
// at the usual 50 and take extra obligation for bonuses instead.
export const MORAL_STARTS = {
  xp: { label: '+10 XP', xp: 10, credits: 0, value: START },
  credits: { label: '+2,500 credits', xp: 0, credits: 2500, value: START },
  both: { label: '+5 XP and +1,000 credits', xp: 5, credits: 1000, value: START },
  light: { label: 'Start at 71, a light side paragon', xp: 0, credits: 0, value: START + 21 },
  dark: { label: 'Start at 29, on the dark side', xp: 0, credits: 0, value: START - 21 },
} as const
export type MoralStart = keyof typeof MORAL_STARTS
export const choosesStart = (r: Rules) => !!r.morality && r.obligation === false

export type Purchase = { kind: 'weapon'; item: CatalogWeapon; paid: number } | { kind: 'gear'; item: CatalogGear; paid: number }

export interface Draft {
  name: string; rank: string
  party: number // how many player characters there are
  bonuses: BonusKey[]
  drives: Drive[]
  species: string; sub: string
  options: Record<string, string> // species choice -> option
  training: Record<string, string[]> // species skill choice -> skills picked
  career: string; spec: string
  careerRanks: string[]; specRanks: string[]
  raised: Partial<Record<CharKey, number>> // steps bought on each characteristic
  ranks: Record<string, number> // skill ranks bought with XP
  specs: string[] // extra specializations
  talents: { spec: string; cell: number; char?: CharKey }[] // in the order bought; char: what Dedication raises
  powers?: { power: string; cell: number }[] // Force powers and upgrades, in the order bought
  moral?: { start: MoralStart | null; story: MoralityStory }
  items: Purchase[]
  pocket: number | null // the d100 roll for pocket money
  appearance: string; background: string; story: string
  npc?: { xp: number; adversary: number; dark: boolean } // one of the GM's NPCs: extra XP, and none of the limits on new characters
}

export const emptyDraft = (party: number): Draft => ({
  name: '', rank: '', party: Math.max(2, party), bonuses: [], drives: [], species: '', sub: '', options: {}, training: {},
  career: '', spec: '', careerRanks: [], specRanks: [], raised: {}, ranks: {}, specs: [], talents: [], items: [], pocket: null,
  appearance: '', background: '', story: '',
})

export const baseObligation = (party: number) => (party <= 2 ? 20 : party === 3 ? 15 : party <= 5 ? 10 : 5)
export const obligationNeeded = (d: Draft) => baseObligation(d.party) + d.bonuses.reduce((sum, b) => sum + BONUSES[b].cost, 0)

// Changing a big choice clears what depended on it.
export const chooseSpecies = (d: Draft, species: string): Draft => (d.species === species ? d : { ...d, species, sub: '', options: {}, training: {} })
export const chooseSub = (d: Draft, sub: string): Draft => ({ ...d, sub, options: {}, training: {} })
export const chooseCareer = (d: Draft, career: string): Draft => (d.career === career ? d : { ...d, career, spec: '', careerRanks: [], specRanks: [], training: {}, specs: [], talents: [], powers: [] })
export const chooseSpec = (d: Draft, spec: string): Draft => (d.spec === spec ? d : { ...d, spec, specRanks: [], training: {}, specs: d.specs.filter((s) => s !== spec), talents: d.talents.filter((t) => t.spec !== d.spec && t.spec !== spec) })
export const dropSpec = (d: Draft, spec: string): Draft => ({ ...d, specs: d.specs.filter((s) => s !== spec), talents: d.talents.filter((t) => t.spec !== spec) })

export const speciesChoices = (d: Draft, s: SpeciesInfo): Choice[] => [...s.choices, ...(s.subs.find((x) => x.key === d.sub)?.choices ?? [])]

// Everything the species gives, with the choices made so far. A single option needs no choosing.
export function speciesGrants(d: Draft, s: SpeciesInfo): { from: string; grant: Grants; text: string; name: string }[] {
  const sub = s.subs.find((x) => x.key === d.sub)
  const picked = speciesChoices(d, s).flatMap((c) => c.options.find((o) => o.key === (c.options.length === 1 ? c.options[0].key : d.options[c.key])) ?? [])
  return [
    { from: 'species', grant: s, text: '', name: s.name },
    ...(sub ? [{ from: sub.key, grant: sub, text: sub.text, name: sub.name }] : []),
    ...picked.map((o) => ({ from: o.key, grant: o, text: o.text, name: o.name })),
  ]
}

const add = (into: Record<string, number>, skill: string, n = 1) => { into[skill] = (into[skill] ?? 0) + n }

export interface SkillPick { id: string; label: string; count: number; from: string[]; picked: string[] }

// Every set of free ranks to hand out: career, specialization, then the species' own.
export function skillPicks(d: Draft, r: Rules): SkillPick[] {
  const s = r.species[d.species]
  const career = r.data.careers[d.career]?.skills ?? []
  const spec = r.creation.specs[d.spec]?.skills ?? []
  const info = r.creation.careers[d.career]
  const training = s ? speciesGrants(d, s).flatMap((g) => g.grant.training.map((t, i) => ({ ...t, id: `${g.from}-${i}`, name: g.name }))) : []
  const extra = (from: Training['from']) => training.filter((t) => t.from === from).reduce((sum, t) => sum + t.count, 0)
  const out: SkillPick[] = []
  if (d.career && info) out.push({ id: 'career', label: 'Career skills', count: Math.min(career.length, info.ranks + extra('career')), from: career, picked: d.careerRanks })
  if (d.spec && info) out.push({ id: 'spec', label: 'Specialization skills', count: Math.min(spec.length, info.specRanks + extra('spec')), from: spec, picked: d.specRanks })
  if (d.career && d.spec) for (const t of training) {
    if (t.from === 'career' || t.from === 'spec') continue
    const from = Object.keys(r.data.skills).filter((k) => t.from === 'any' ? true
      : t.from === 'noncareer' ? !career.includes(k) && !spec.includes(k) : r.data.skills[k].group === t.from)
    out.push({ id: t.id, label: `${s.name}: ${t.from === 'noncareer' ? 'non-career skills' : t.from === 'any' ? 'any skill' : `${t.from} skills`}`, count: t.count, from, picked: d.training[t.id] ?? [] })
  }
  return out
}

export function setPick(d: Draft, id: string, picked: string[]): Draft {
  if (id === 'career') return { ...d, careerRanks: picked }
  if (id === 'spec') return { ...d, specRanks: picked }
  return { ...d, training: { ...d.training, [id]: picked } }
}

// Ranks that cost nothing.
export function freeRanks(d: Draft, r: Rules) {
  const out: Record<string, number> = {}
  const s = r.species[d.species]
  if (s) for (const g of speciesGrants(d, s)) for (const [k, n] of Object.entries(g.grant.skills)) add(out, k, n)
  for (const p of skillPicks(d, r)) for (const k of p.picked) add(out, k)
  return out
}

export const maxRank = (d: Draft, r: Rules, skill: string) => (d.npc ? 5 : r.species[d.species]?.limits?.[skill] ?? MAX_RANK)

export const STEPS = ['Concept', 'Obligation', 'Species', 'Career', 'Spend XP', 'Attributes', 'Motivation', 'Gear and looks', 'Review'] as const
// Obligation and Morality share a step, since the book settles both before the species.
export const stepName = (i: number, r: Pick<Rules, 'obligation' | 'morality'>) => (i !== 1 ? STEPS[i] : r.obligation === false ? 'Morality' : r.morality ? 'Obligation and Morality' : STEPS[1])
export interface Problem { step: number; text: string }
export interface Built {
  sheet: Sheet; free: Record<string, number>; xp: { total: number; chars: number; skills: number; talents: number; specs: number; powers: number; left: number }
  credits: { budget: number; spent: number; left: number }; problems: Problem[]
}

export function build(d: Draft, r: Rules): Built {
  const problems: Problem[] = []
  const bad = (step: number, text: string) => { problems.push({ step, text }) }
  const s = r.species[d.species]
  const grants = s ? speciesGrants(d, s) : []
  const free = freeRanks(d, r)
  const info = r.creation.careers[d.career]
  const has = d.spec ? [d.spec, ...d.specs] : []
  const force = Math.max(info?.force ?? 0, ...has.map((k) => r.creation.specs[k]?.force ?? 0))
  const talents = grants.flatMap((g) => g.grant.talents)

  if (!d.name.trim()) bad(0, 'Give the character a name')
  const needed = obligationNeeded(d)
  if (r.obligation !== false && total(d.drives, 'obligation') !== needed) bad(1, `Obligation adds up to ${total(d.drives, 'obligation')}, but it should be ${needed}`)
  if (!s) bad(2, 'Choose a species')
  else {
    if (s.subs.length > 0 && !d.sub) bad(2, `Choose which kind of ${s.name}`)
    for (const c of speciesChoices(d, s)) if (c.options.length > 1 && !c.options.some((o) => o.key === d.options[c.key])) bad(2, `Choose one: ${c.options.map((o) => o.name).join(' or ')}`)
  }
  if (!d.career) bad(3, 'Choose a career')
  else if (!d.spec) bad(3, 'Choose a specialization')
  for (const p of skillPicks(d, r)) {
    if (p.picked.length !== p.count || new Set(p.picked).size !== p.picked.length || p.picked.some((k) => !p.from.includes(k))) bad(3, `${p.label}: choose ${p.count} (${p.picked.length} chosen)`)
  }
  for (const [k, n] of Object.entries(free)) if (n > MAX_RANK) bad(3, `${r.data.skills[k]?.name ?? k} has ${n} free ranks. The most is ${MAX_RANK}, so put one somewhere else`)
  if (s?.noForce && force > 0) bad(3, `${s.name}s can't use the Force, so this career or specialization isn't open to them`)
  for (const k of has) if ((r.creation.specs[k]?.minForce ?? 0) > force) bad(k === d.spec ? 3 : 4, `${r.data.specs[k]?.name ?? k} needs Force rating ${r.creation.specs[k].minForce}`)

  const bonuses = r.obligation === false ? [] : d.bonuses
  const story = d.moral?.story ?? NO_STORY, moral = !!r.morality && force > 0
  const start = moral && choosesStart(r) && d.moral?.start ? MORAL_STARTS[d.moral.start] : null
  if (moral && choosesStart(r) && !start) bad(1, 'Choose what their Morality gives them')
  if (moral && !(story.strength.trim() && story.weakness.trim())) bad(1, 'Choose an emotional strength and weakness')
  const xpTotal = grants.reduce((sum, g) => sum + g.grant.xp, 0) + bonuses.reduce((sum, b) => sum + BONUSES[b].xp, 0) + (start?.xp ?? 0) + (d.npc?.xp ?? 0)
  const spent = { chars: 0, skills: 0, talents: 0, specs: 0, powers: 0 }

  // Characteristics first, one step at a time.
  const chars = s ? { ...s.chars } : { BR: 1, AG: 1, INT: 1, CUN: 1, WIL: 1, PR: 1 }
  for (const k of Object.keys(CHARACTERISTICS) as CharKey[]) {
    for (let i = 0; i < (d.raised[k] ?? 0); i++) { chars[k]++; spent.chars += chars[k] * 10 }
    if ((d.raised[k] ?? 0) > 0 && chars[k] > MAX_CHAR) bad(4, `${CHARACTERISTICS[k]} can't go above ${MAX_CHAR} during creation`)
  }

  const abilities = [
    // A skill or XP choice is already counted, so only lasting abilities are listed.
    ...grants.filter((g) => g.text && !g.grant.xp && !g.grant.training.length && !Object.keys(g.grant.skills).length).map((g) => ({ name: g.name, text: g.text })),
    ...talents.map((t) => ({ name: t.ranks > 1 ? `${t.name} ${t.ranks}` : t.name, text: t.text })),
  ]
  const plus: Sheet['adjustments'] = talents.flatMap((t) => Object.entries(t.effects).map(([stat, n]) => ({ stat: stat as keyof typeof t.effects, amount: n * t.ranks, why: `${t.name} (${s.name})` })))
  if (s?.encumbrance) plus.push({ stat: 'encumbrance', amount: s.encumbrance, why: s.name })

  // Plenty of XP while replaying the purchases, so overspending is reported once, at the end.
  const plenty = 1e6
  let sheet: Sheet = {
    owner: '', chars, startBrawn: chars.BR, startWillpower: chars.WIL, species: { wounds: s?.wounds ?? 0, strain: s?.strain ?? 0 },
    forceRating: force, xpTotal, xpAvailable: plenty, credits: 0, career: d.career, specs: d.spec ? [{ key: d.spec, bought: [] }] : [],
    extraCareerSkills: [...new Set(grants.flatMap((g) => g.grant.career))], skills: { ...free }, wounds: 0, strain: 0, crits: [], weapons: [], gear: [],
    adjustments: plus, abilities, background: d.story, drives: d.drives.filter((x) => x.kind !== 'obligation'), requests: [],
    ...obligationsFrom(r.obligation === false ? [] : d.drives),
    ...(moral && { morality: { value: start?.value ?? START, log: [] }, conflict: 0, darkSide: sideAt(start?.value ?? START, false), moralityStory: { strength: story.strength.trim(), weakness: story.weakness.trim(), note: story.note.trim() } }),
  }
  for (const k of d.specs) {
    const price = specPrice(sheet, k, !!r.data.specs[k]?.universal, r.data)
    if (!price.ok) { bad(4, price.why); continue }
    spent.specs += price.cost
    sheet = { ...sheet, specs: [...sheet.specs, { key: k, bought: [] }] }
  }
  for (const [k, n] of Object.entries(d.ranks)) for (let i = 0; i < n; i++) {
    const price = skillPrice(sheet, k, r.data)
    if (!price.ok) { bad(4, price.why); break }
    spent.skills += price.cost
    sheet = { ...sheet, skills: { ...sheet.skills, [k]: (sheet.skills[k] ?? 0) + 1 } }
  }
  for (const k of Object.keys(d.ranks)) if (d.ranks[k] > 0 && sheet.skills[k] > maxRank(d, r, k)) bad(4, `${r.data.skills[k]?.name ?? k} can't go above rank ${maxRank(d, r, k)} during creation`)
  for (const t of d.talents) {
    const cell = r.data.specs[t.spec]?.cells[t.cell]
    const ask = { id: '', kind: 'talent' as const, ...t }
    const price = d.npc ? requestPrice(sheet, ask, r.data) : talentPrice(sheet, t.spec, t.cell, r.data)
    if (!price.ok || !cell || (cell.key === DEDICATION && !d.npc)) { bad(4, `${cell?.name ?? 'A talent'}: ${cell?.key === DEDICATION && !d.npc ? 'ask for this one after creation' : price.ok ? 'unknown talent' : price.why}`); continue }
    const done = applyRequest(sheet, ask, r.data)
    spent.talents += done.cost
    sheet = done.sheet
  }
  // Talents can raise the Force rating, so powers come after them.
  for (const p of d.powers ?? []) {
    const price = powerPrice(sheet, p.power, p.cell, r.data)
    if (!price.ok) { bad(4, `${r.data.powers?.[p.power]?.name ?? 'A Force power'}: ${price.why}`); continue }
    spent.powers += price.cost
    sheet = { ...sheet, powers: addPower(sheet.powers, p.power, p.cell) }
  }
  const left = xpTotal - spent.chars - spent.skills - spent.talents - spent.specs - spent.powers
  if (left < 0) bad(4, `Spent ${-left} XP too many`)

  if (!d.npc && !(d.drives.some((x) => x.kind === 'motivation'))) bad(6, 'Add at least one motivation')

  for (const i of d.items) sheet = i.kind === 'weapon' ? { ...sheet, weapons: [...sheet.weapons, toWeapon(i.item)] } : { ...sheet, gear: addGear(sheet.gear, i.item) }
  const budget = STARTING_CREDITS + bonuses.reduce((sum, b) => sum + BONUSES[b].credits, 0) + (start?.credits ?? 0)
  const paid = d.items.reduce((sum, i) => sum + i.paid, 0)
  if (paid > budget && !d.npc) bad(7, `Spent ${(paid - budget).toLocaleString('en-US')} credits too many`)
  if (d.npc) { /* no pocket money */ } else if (d.pocket === null) bad(7, 'Roll for pocket money')
  else if (!Number.isInteger(d.pocket) || d.pocket < 1 || d.pocket > 100) bad(7, `Pocket money of ${d.pocket} isn't a d100 roll`)
  if (d.items.some((i) => !(i.paid >= 0))) bad(7, 'An item has a price below zero')

  return {
    sheet: { ...sheet, xpAvailable: left, credits: Math.max(d.npc ? 0 : -Infinity, budget - paid) + (d.pocket ?? 0) + (s?.credits ?? 0) },
    free, xp: { total: xpTotal, ...spent, left }, credits: { budget, spent: paid, left: budget - paid }, problems,
  }
}

// The draft keeps obligations with the other drives; on the sheet the GM owns their values.
function obligationsFrom(drives: Drive[]): Pick<Sheet, 'obligations' | 'obligationNotes'> {
  const list = drives.filter((x) => x.kind === 'obligation' && x.value > 0).map((x, i) => ({ ...x, id: `start${i + 1}` }))
  return { obligations: list.map(({ id, name, value }) => ({ id, name, value })), obligationNotes: Object.fromEntries(list.filter((x) => x.note).map((x) => [x.id, x.note])) }
}

// Whether a talent can be taken back: not while another one is only reachable through it.
export function withoutTalent(d: Draft, spec: string, cell: number, r: Rules): Draft | null {
  const next = { ...d, talents: d.talents.filter((t) => t.spec !== spec || t.cell !== cell) }
  // The rest may still connect if bought in another order, such as top to bottom.
  const sorted = { ...next, talents: order(next.talents, r) }
  const broken = (x: Draft) => build(x, r).problems.filter((p) => p.step === 4).length
  return broken(sorted) > broken(d) ? null : sorted
}

// Puts talents in an order where each connects to one already bought, where that's possible.
function order(list: Draft['talents'], r: Rules) {
  const out: Draft['talents'] = []
  let rest = list
  while (rest.length) {
    const next = rest.find((t) => {
      const cells = r.data.specs[t.spec]?.cells
      return !cells || talentPrice({ specs: [...new Set(list.map((x) => x.spec))].map((key) => ({ key, bought: out.filter((x) => x.spec === key).map((x) => x.cell) })) } as Sheet, t.spec, t.cell, r.data).ok
    }) ?? rest[0]
    out.push(next)
    rest = rest.filter((t) => t !== next)
  }
  return out
}

// Takes back one Force power upgrade, or null while another is only reachable through it. Taking
// back the basic power takes back its upgrades too.
export function withoutPower(d: Draft, power: string, cell: number, r: Rules): Draft | null {
  const own = (d.powers ?? []).filter((p) => p.power === power), others = (d.powers ?? []).filter((p) => p.power !== power)
  if (cell === 0) return { ...d, powers: others }
  const cells = r.data.powers?.[power]?.cells ?? [], keep = own.map((p) => p.cell).filter((c) => c !== cell && c !== 0), out = [0]
  // The rest may still connect if bought in another order.
  for (let next: number | undefined; (next = keep.find((c) => !out.includes(c) && cells[c]?.joins.some((j) => out.includes(j)))) !== undefined;) out.push(next)
  return out.length === keep.length + 1 ? { ...d, powers: [...others, ...out.map((c) => ({ power, cell: c }))] } : null
}
export const usesForce = (b: Built, r: Rules) => forceRating(b.sheet, r.data) > 0

export const drivesOf = (d: Draft, kinds: DriveKind[]) => d.drives.filter((x) => kinds.includes(x.kind))

// A record id made from the name, unlike any already used.
export function newCharacterId(name: string, taken: string[]) {
  const base = name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'character'
  for (let i = 1; ; i++) { const id = i === 1 ? base : `${base}-${i}`; if (!taken.includes(id)) return id }
}
