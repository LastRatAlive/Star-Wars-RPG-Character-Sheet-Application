import type { CharKey, SkillInfo, Weapon } from './character'
import { charsNow, critRow, critTotal, type CritRow, type Injury, toInjury, untreated } from './crits'
import { dropMinion, hurt, maxWounds, type Npc, standing } from './npc'
import { dicePool } from './dice'
import type { Die, RollResult } from './roller'
import { EFFECTS, type EffectKind, type Effects, effectsNow, type On } from './effects'
import { qualities, type Triggered } from './qualities'
import { defenseNow } from './stance'
import { upgradesFrom, type Wards, wardsNow } from './defend'

// A fight between people. This record is what the whole table sees; enemies appear only once
// the GM reveals them, and only by name, rough condition and the dice they add to attacks.
export interface Score { s: number; a: number } // net successes and advantage on the initiative roll
export interface Foe extends Wards { name: string; state: string; down: boolean; melee: number; ranged: number; adversary: number; prone?: boolean; resist?: string; init?: Score } // resist: dice to resist a Force power, for a nemesis
export interface Turn { who: string; done: boolean; key?: string } // key: who took it
export interface Encounter {
  id: string
  round: number
  out?: string[] // slots to pass over, worked out on each screen and never saved
  init: Record<string, Score & { who: string }> // one player slot for each character or lent NPC, under its key
  turns: Record<string, Turn> // player slots used this round, by slot
  allies?: Record<string, Foe> // lent NPCs with a slot, by NPC id
  foes: Record<string, Foe> // by NPC id
  foeTurns: Record<string, boolean>
}
export const newEncounter = (id: string, foes: Record<string, Foe>): Encounter => ({ id, round: 1, init: {}, turns: {}, foes, foeTurns: {} })

export interface Slot { id: string; side: 'pc' | 'foe'; name: string; score: Score; who: string; key?: string; done: boolean; skip: boolean }

// Highest successes first, then advantage; players win ties. A player slot can be used by any
// player, so it belongs to whoever takes it. A downed enemy's slot is passed over, and so is one
// player slot for each lent NPC that goes down before its turn.
export function slots(e: Encounter): Slot[] {
  const pcs = Object.entries(e.init).map(([id, i]): Slot => ({ id, side: 'pc', name: i.who, score: { s: i.s, a: i.a }, who: e.turns[id]?.who ?? '', key: e.turns[id]?.key, done: !!e.turns[id]?.done, skip: !!e.out?.includes(id) }))
  const foes = Object.entries(e.foes).filter(([, f]) => f.init).map(([id, f]): Slot => ({ id, side: 'foe', name: f.name, score: f.init!, who: f.name, done: !!e.foeTurns[id], skip: f.down }))
  const all = [...pcs, ...foes].sort((x, y) => y.score.s - x.score.s || y.score.a - x.score.a || (x.side === y.side ? x.id.localeCompare(y.id) : x.side === 'pc' ? -1 : 1))
  // Their own slot goes if it's still free, or else the last free one.
  const free = all.filter((s) => s.side === 'pc' && !s.who)
  const fallen = Object.keys(e.init).filter((k) => isDown(e, k) && !hasActed(e, k, e.init[k].who))
  const spare = free.length - Object.keys(e.init).filter((k) => !isDown(e, k) && !hasActed(e, k, e.init[k].who)).length
  const order = [...free.filter((s) => fallen.includes(s.id)), ...free.filter((s) => !fallen.includes(s.id)).reverse()]
  for (const s of order.slice(0, Math.max(0, Math.min(fallen.length, spare)))) s.skip = true
  return all
}
export const keyOf = (p: Person) => `${p.kind}:${p.id}`
export function fromKey(key: string | undefined): Person | null {
  const m = /^(character|npc):(.+)$/.exec(key ?? '')
  return m ? { kind: m[1] as Person['kind'], id: m[2] } : null
}
const isDown = (e: Pick<Encounter, 'allies'>, key: string) => { const p = fromKey(key); return p?.kind === 'npc' && !!e.allies?.[p.id]?.down }
// Whether someone has taken a turn this round, finished or not.
export const hasActed = (e: Pick<Encounter, 'turns'>, key: string, who: string) => Object.values(e.turns).some((t) => (t.key ? t.key === key : t.who === who))
// Those with a slot who can still take a turn this round.
export const stillToAct = (e: Encounter) => Object.entries(e.init).filter(([k, i]) => !isDown(e, k) && !hasActed(e, k, i.who)).map(([key, i]) => ({ key, who: i.who }))
export const currentSlot = (e: Encounter) => slots(e).find((s) => !s.done && !s.skip)
// Whose sheet or statblock a turn belongs to. Player slots record a name, which is either a
// character or an NPC the GM has lent out.
export type Person = { kind: 'character' | 'npc'; id: string }
export function personFor(who: string, bios: Record<string, { name: string }>, npcs: Record<string, Pick<Npc, 'name' | 'player'>>): Person | null {
  const pc = Object.keys(bios).find((id) => bios[id].name === who)
  if (pc) return { kind: 'character', id: pc }
  const same = Object.keys(npcs).filter((id) => npcs[id].name === who)
  const npc = same.find((id) => npcs[id].player) ?? same[0]
  return npc ? { kind: 'npc', id: npc } : null
}
// Changes whenever the turn passes to someone else.
export const turnKey = (e: Encounter) => { const s = currentSlot(e); return `${e.id} ${e.round} ${s ? `${s.side} ${s.id} ${s.key ?? s.who}` : ''}` }
export const nextEncounterRound = (e: Encounter): Pick<Encounter, 'round' | 'turns' | 'foeTurns'> => ({ round: e.round + 1, turns: {}, foeTurns: {} })

// How an enemy looks from across the room.
export function condition(n: Npc): string {
  const up = standing(n)
  if (!up) return 'down'
  if (n.kind === 'minion') return up === n.count && n.taken === 0 ? 'unhurt' : `${up} of ${n.count} standing`
  return looks(n.taken, n.wounds, n.crits)
}
const looks = (taken: number, most: number, crits: Injury[] = []) =>
  `${taken <= 0 ? 'unhurt' : taken * 2 <= most ? 'hurt' : 'badly hurt'}${crits.some((c) => !c.healed) ? ', critically injured' : ''}`
// The same for a player's character, in words so the others don't learn their numbers.
export interface PcHealth { wounds: number; mostWounds: number; strain: number; mostStrain: number; crits?: Injury[]; effects?: Effects }
export function pcLooks(h: PcHealth, e: Encounter, name: string): { state: string; down: boolean } {
  if (h.wounds > h.mostWounds || h.strain > h.mostStrain) return { state: 'down', down: true }
  const on = effectsNow(h.effects, e, name)
  return { state: [looks(h.wounds, h.mostWounds, h.crits), ...EFFECTS.filter((k) => on[k])].join(', '), down: false }
}
// Strain they can take and stay up. For anyone but a nemesis it comes off their wounds.
export const spareStrain = (n: Npc) => (n.kind === 'nemesis' ? n.strain - n.strainTaken : maxWounds(n) - n.taken)
const resistDice = (n: Npc) => { const { yellow, green } = dicePool(charsNow(n.chars, n.crits).WIL, n.skills.DISC ?? 0); return 'r'.repeat(yellow) + 'p'.repeat(green) }
export const adversaryRank = (n: Pick<Npc, 'talents'>) => Math.max(0, ...n.talents.map((t) => +(/^adversary\s+(\d+)/i.exec(t.name)?.[1] ?? 0)))
// Cover and guarded stance show once the fight they're in is given.
export function foeFrom(n: Npc, was?: Foe, e: Encounter | null = null, id?: string): Foe {
  const d = defenseNow({ melee: n.meleeDefense, ranged: n.rangedDefense }, n.stance, e, n.name, id)
  const up = standing(n) > 0, on = up ? effectsNow(n.effects, e, n.name, id) : {}
  return { name: was?.name || n.name, state: [condition(n), ...EFFECTS.filter((k) => on[k])].join(', '), down: !up, melee: d.melee, ranged: d.ranged, adversary: adversaryRank(n), ...(up && wardsNow(n.stance, e, spareStrain(n), n.name, id)), ...(on.prone && { prone: true }), ...(n.kind === 'nemesis' && { resist: resistDice(n) }), ...(was?.init && { init: was.init }) }
}

// Attacks.
export const BANDS = ['Engaged', 'Short', 'Medium', 'Long', 'Extreme'] as const
export type Band = (typeof BANDS)[number]
const CLOSE = ['BRAWL', 'MELEE', 'LTSABER']
export const isClose = (skill: string) => CLOSE.includes(skill)

// Difficulty dice at each range, engaged first. Only engaged shots depend on the weapon. Shooting past a weapon's range is allowed.
const RANGED: Record<string, number[]> = { RANGLT: [2, 1, 2, 3, 4], RANGHVY: [3, 1, 2, 3, 4], GUNN: [0, 1, 2, 3, 4] }
const reach = (range: string) => BANDS.findIndex((b) => b.toLowerCase() === range.trim().toLowerCase())
export const pastRange = (w: Pick<Weapon, 'range'>, band: Band) => reach(w.range) >= 0 && BANDS.indexOf(band) > reach(w.range)

export function bandsFor(w: Pick<Weapon, 'skill'>): Band[] {
  if (isClose(w.skill)) return ['Engaged']
  return w.skill === 'GUNN' ? BANDS.slice(1) : [...BANDS] // Gunnery can't be used on someone in your face
}
export const difficulty = (skill: string, band: Band) => (isClose(skill) ? 2 : (RANGED[skill] ?? RANGED.RANGLT)[BANDS.indexOf(band)])

// Each upgrade turns a difficulty die into a challenge die; with none left, it adds one instead.
export function upgradeDifficulty(purple: number, times: number): Die[] {
  let p = purple, r = 0
  for (let i = 0; i < times; i++) { if (p > 0) { p--; r++ } else p++ }
  return [...Array<Die>(p).fill('p'), ...Array<Die>(r).fill('r')]
}
// Someone prone is easier to hit up close and harder to hit from range.
export interface Defender extends Wards { melee: number; ranged: number; adversary: number; prone?: boolean }
export function against(w: Pick<Weapon, 'skill' | 'qualities'>, band: Band, target: Defender, harder = 0): Die[] {
  const q = qualities(w.qualities)
  return [...upgradeDifficulty(difficulty(w.skill, band) + harder, target.adversary + upgradesFrom(target, isClose(w.skill))),
    ...Array<Die>((isClose(w.skill) ? target.melee : target.ranged) + q.inaccurate).fill('s'), ...Array<Die>(q.accurate).fill('b'), ...(target.prone ? [isClose(w.skill) ? 'b' as const : 's' as const] : [])]
}

// Two weapons at once, one in each hand. The skills these use are the ones a one-handed weapon
// can have; the GM decides the rest.
export const oneHanded = (skill: string) => skill === 'RANGLT' || isClose(skill)
export const pairBands = (a: Pick<Weapon, 'skill'>, b: Pick<Weapon, 'skill'>) => bandsFor(isClose(b.skill) ? b : a)
// The lower skill and the lower characteristic of the two.
export function pairDice(chars: Record<CharKey, number>, rankIn: (skill: string) => number, skills: Record<string, SkillInfo>, a: string, b: string): Die[] {
  const both = [a, b].filter((k) => skills[k])
  if (both.length < 2) return []
  const { yellow, green } = dicePool(Math.min(...both.map((k) => chars[skills[k].char])), Math.min(...both.map(rankIn)))
  return [...Array<Die>(yellow).fill('y'), ...Array<Die>(green).fill('g')]
}
// The harder of the two checks, plus one if they share a skill or two if they don't.
export function pairAgainst(first: Pick<Weapon, 'skill' | 'qualities'>, second: Pick<Weapon, 'skill' | 'qualities'>, band: Band, target: Defender, harder = 0, loads = [0, 0]): Die[] {
  const swap = difficulty(second.skill, band) + loads[1] > difficulty(first.skill, band) + loads[0]
  const main = swap ? second : first, other = qualities((swap ? first : second).qualities)
  return [...against(main, band, target, harder + loads[swap ? 1 : 0] + (first.skill === second.skill ? 1 : 2)), ...Array<Die>(other.inaccurate).fill('s'), ...Array<Die>(other.accurate).fill('b')]
}

// Paying for something extra from what the roll has left: advantage first, or else one triumph.
// Blast on a miss takes advantage only. Null means there isn't enough.
export const EXTRA_COST = 2
export const MISSED_BLAST_COST = 3
export function pay<P extends { advantage: number; triumph: number }>(p: P, cost: number, triumph = true): P | null {
  if (p.advantage >= cost) return { ...p, advantage: p.advantage - cost }
  return triumph && p.triumph > 0 ? { ...p, triumph: p.triumph - 1 } : null
}

// How many times this roll could trigger a critical: once per crit rating in advantage, and
// once per triumph.
export const critTriggers = (r: RollResult, crit: number | null) => (!r.succeeded || !crit ? 0 : Math.floor(Math.max(0, r.advantage) / crit) + r.triumph)

// A hit waiting for the GM's app, the only one that knows the target's soak and wounds.
export interface Hit {
  encounter: string; by: string; player: string; attacker: string; weapon: string
  kind: 'foe' | 'pc' | 'ally'; target: string // ally: an NPC lent to a player
  damage: number; pierce: number; stun: boolean
  close?: boolean // from a weapon: up close, or at range. Left out for anything that can't be parried or reflected
  crit: { roll: number; bonus: number } | null
  effect?: { kind: Triggered | 'dodge'; n: number } // a triggered quality instead of a hit. For Burn, damage is what each turn deals
}
// What a hit changed, so that exactly that can be taken back.
export interface Change { wounds: number; strain: number; injury: Injury | null; effect?: { kind: EffectKind; was: On | null } }
export interface Outcome { change: Change; dealt: number; text: string }

export const pastSoak = (h: Pick<Hit, 'damage' | 'pierce'>, soak: number) => Math.max(0, h.damage - Math.max(0, soak - h.pierce))

// "Durable 3" on a statblock.
export const npcDurable = (talents: { name: string }[] = []) => talents.reduce((m, t) => Math.max(m, Number(/^Durable:? (\d+)/i.exec(t.name)?.[1] ?? 0)), 0)
function injure(h: Hit, dealt: number, list: Injury[] | undefined, durable: number, rows: CritRow[] | null): { injury: Injury; row: CritRow; text: string } | null {
  if (!h.crit || !dealt || !rows) return null
  const modifier = h.crit.bonus + untreated(list) * 10 - durable * 10
  const total = critTotal(h.crit.roll, modifier), row = critRow(rows, total)
  const sum = modifier ? `${h.crit.roll} ${modifier < 0 ? '−' : '+'}${Math.abs(modifier)} = ${total}` : `${total}`
  return { injury: toInjury(row, total), row, text: ` Critical injury ${sum}: ${row.name}.` }
}
const blocked = (h: Hit) => (h.crit ? ' No damage gets through, so there is no critical.' : ' No damage gets through.')

export function hitNpc(n: Npc, h: Hit, rows: CritRow[] | null): Outcome & { npc: Npc } {
  const dealt = pastSoak(h, n.soak)
  let npc = dealt ? hurt(n, h.stun ? 0 : dealt, h.stun ? dealt : 0) : n
  let text = dealt ? '' : blocked(h), injury: Injury | null = null
  if (n.kind === 'minion') { if (h.crit && dealt) { npc = dropMinion(npc); text = ' The critical takes one out.' } }
  else {
    const c = injure(h, dealt, n.crits, npcDurable(n.talents), rows)
    if (c) { npc = { ...hurt(npc, 0, c.row.strain ?? 0), crits: [...(n.crits ?? []), c.injury] }; injury = c.injury; text = c.text }
  }
  return { npc, dealt, text: dealt ? `${text} Now ${condition(npc)}.` : text, change: { wounds: npc.taken - n.taken, strain: npc.strainTaken - n.strainTaken, injury } }
}

// Resolve takes some off strain a character didn't choose to suffer, but never the last point.
export const lessStrain = (n: number, resolve: number) => (n > 0 ? Math.max(1, n - resolve) : n)

export interface Body { wounds: number; strain: number; crits: Injury[] }
export function hitPc(b: Body, h: Hit, soak: number, durable: number, rows: CritRow[] | null, resolve = 0): Outcome & { body: Body } {
  const dealt = pastSoak(h, soak), c = injure(h, dealt, b.crits, durable, rows), forced = (h.stun ? dealt : 0) + (c?.row.strain ?? 0)
  const change: Change = { wounds: h.stun ? 0 : dealt, strain: lessStrain(forced, resolve), injury: c?.injury ?? null }
  return { change, dealt, body: { wounds: b.wounds + change.wounds, strain: b.strain + change.strain, crits: c ? [...b.crits, c.injury] : b.crits },
    text: dealt ? `${c?.text ?? ''} ${dealt} ${h.stun ? 'strain' : dealt === 1 ? 'wound' : 'wounds'}${h.pierce > soak && h.pierce >= 100 ? ', ignoring' : ' after'} soak.${change.strain < forced ? ` Resolve stops ${forced - change.strain} strain.` : ''}` : blocked(h) }
}

export function takeBack(b: Body, c: Change): Body {
  const at = c.injury ? b.crits.findLastIndex((x) => x.name === c.injury!.name && x.roll === c.injury!.roll) : -1
  return { wounds: Math.max(0, b.wounds - c.wounds), strain: Math.max(0, b.strain - c.strain), crits: at < 0 ? b.crits : b.crits.filter((_, i) => i !== at) }
}
