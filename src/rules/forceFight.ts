import { dicePool } from './dice'
import type { EffectKind } from './effects'
import { upgradesFrom } from './defend'
import { BANDS, type Band, type Defender, upgradeDifficulty } from './encounter'
import { type OwnedPower, type PowerInfo, upgrades } from './forcePower'
import type { Die, RollResult } from './roller'

// The Force powers the app can work out on a target. Everything else stays with the table.
export const MODES = {
  bind: { label: 'Bind someone', base: 1, from: 1, range: 1, magnitude: 2 },
  heal: { label: 'Heal', base: 1, from: 0, range: 1, magnitude: 2 },
  harm: { label: 'Harm', base: 1, from: 0, range: 1, magnitude: 2 },
  stress: { label: 'Stress a mind', base: 1, from: 0, range: 1, magnitude: 1 },
  hurl: { label: 'Hurl something at them', base: 1, from: 1, range: 1, magnitude: 0 },
  unleash: { label: 'Unleash', base: 2, from: 1, range: 2, magnitude: 1 },
} as const // base: Force points. from: the furthest band it reaches unaided. range, magnitude: points each use of the upgrade costs
export type Mode = keyof typeof MODES
export const isAttack = (m: Mode) => m === 'hurl' || m === 'unleash' // a combat check, against defense

// What someone has bought for one power.
export interface Gift { modes: Mode[]; range: number; magnitude: number; strength: number; has: (key: string) => boolean }
const PREFIX: Record<string, string> = { BIND: 'BIND', HEALHARM: 'HEALHARM', INFLUENCE: 'INFLUENCE', MOVE: 'MOVE', PROTUNL: 'PROTUNL' }
export function gift(power: string, info: PowerInfo, bought: OwnedPower['bought'], dark: boolean): Gift | null {
  const p = PREFIX[power]
  if (!p) return null
  const own = new Map(upgrades(info, bought).map(({ cell, ranks }) => [cell.key, ranks])), rank = (k: string) => own.get(p + k) ?? 0
  const has = (k: string) => own.has(p + k)
  const modes: Mode[] = p === 'BIND' ? ['bind'] : p === 'HEALHARM' ? (dark ? ['harm'] : ['heal', 'harm']) : p === 'INFLUENCE' ? ['stress'] : p === 'MOVE' ? (has('CONTROL1') ? ['hurl'] : []) : ['unleash']
  return modes.length ? { modes, range: rank('RANGE'), magnitude: rank('MAGNITUDE'), strength: rank('STRENGTH'), has } : null
}

export interface Plan { targets: number; band: Band; boosts: number; size: number; extras: number } // boosts: uses of Strength. size: silhouette hurled. extras: other upgrades at a point each
// Force points a plan takes, or why their upgrades can't do it.
export function cost(m: Mode, g: Gift, p: Plan): number | string {
  const mode = MODES[m], far = Math.max(0, BANDS.indexOf(p.band) - mode.from), more = Math.max(0, p.targets - 1)
  if (far && !g.range) return `Only reaches ${BANDS[mode.from].toLowerCase()} range without a Range upgrade`
  if (more && !(mode.magnitude && g.magnitude)) return 'More than one target needs a Magnitude upgrade'
  if (m === 'hurl' && p.size && !g.strength) return 'Anything bigger than silhouette 0 needs a Strength upgrade'
  return mode.base + (far ? Math.ceil(far / g.range) * mode.range : 0) + (more ? Math.ceil(more / g.magnitude) * mode.magnitude : 0) + (m === 'hurl' && p.size ? Math.ceil(p.size / g.strength) : 0) + p.boosts + p.extras
}
export const canBoost = (m: Mode, g: Gift) => g.strength > 0 && (m === 'bind' || m === 'heal' || m === 'harm' || m === 'unleash')

export interface User { will: number; intellect: number; medicine: number }
// Damage, wounds or strain for one target.
export function amount(m: Mode, g: Gift, u: User, p: Plan, r: Pick<RollResult, 'success'>, spent: number): number {
  const extra = p.boosts * g.strength, hits = Math.max(0, r.success)
  if (m === 'heal' || m === 'harm') return u.intellect + (g.has('CONTROL1') ? u.medicine : 0) + extra
  if (m === 'stress') return g.strength ? 2 : 1
  if (m === 'hurl') return (p.size ? p.size * 10 : 5) + hits
  if (m === 'unleash') return u.will + hits + extra
  return spent // Bind, when the dark side was used: a wound for each point
}

// Dice set by who it's used on. An attack faces their defense; anything else only meets
// resistance from a player character or a nemesis, as an opposed Discipline check.
export const resistance = (will: number, rank: number) => { const { yellow, green } = dicePool(will, rank); return 'r'.repeat(yellow) + 'p'.repeat(green) }
export function facing(m: Mode, p: Plan, foes: (Defender & { resist?: string })[]): Die[] {
  if (m === 'heal') return []
  if (isAttack(m)) {
    const t = foes[0]
    return t ? [...upgradeDifficulty(m === 'hurl' ? p.size : 2, t.adversary + upgradesFrom(t, false)), ...Array<Die>(t.ranged).fill('s'), ...(t.prone ? ['s' as const] : [])] : []
  }
  // The strongest one counts when there are several.
  const worth = (s: string) => s.length * 10 + s.split('r').length
  return [...foes.map((f) => f.resist ?? '').sort((a, b) => worth(b) - worth(a))[0] ?? ''] as Die[]
}

// Whether any of the points came from the dark side, which changes what Bind and Harm do.
export const usedDark = (dark: boolean, free: number, used: number) => (dark ? free : used) > 0

// Damage that soak can't stop.
export const THROUGH = 500
export interface Blow { damage: number; pierce: number; crit: number | null; effect?: { kind: EffectKind | 'stun'; n: number } } // crit: added to a critical roll, or null for none
// Everything that lands on one target. `first` is the one a check was made against, and `master`
// means that check succeeded with Bind's Mastery.
export function blows(m: Mode, g: Gift, p: Plan, n: number, spent: number, dark: boolean, crit: number | null, master: boolean, first: boolean): Blow[] {
  const effect = (kind: EffectKind | 'stun', rounds: number): Blow => ({ damage: 0, pierce: 0, crit: null, effect: { kind, n: rounds } })
  if (m === 'heal') return []
  if (m === 'stress') return [effect('stun', n)]
  if (m === 'harm') return [{ damage: n, pierce: THROUGH, crit: null }]
  if (m !== 'bind') return [{ damage: n, pierce: 0, crit }]
  return [effect('immobilized', 1), ...(p.boosts ? [effect('disoriented', p.boosts * g.strength)] : []),
    ...(master && first && !dark ? [effect('staggered', 1)] : []), ...(dark ? [{ damage: spent, pierce: THROUGH, crit: master && first ? spent * 10 : null }] : [])]
}

// Statblocks from the books only name a power, so it's matched to its tree by name.
export function findPower(all: Record<string, PowerInfo>, name: string) {
  const n = name.trim().toLowerCase()
  return Object.keys(all).find((k) => { const full = all[k].name.toLowerCase(); return full === n || full.split('/').includes(n) }) ?? null
}
