import type { CharKey, SkillInfo, Weapon } from './character'
import { charsNow, type Injury } from './crits'
import { dicePool } from './dice'
import type { Care } from './medicine'
import type { Die } from './roller'
import type { Stance } from './stance'
import type { Effects } from './effects'
import type { Committed, OwnedPower } from './forcePower'
import type { Spent } from './turn'

// NPC statblocks, at the game's three levels of detail:
//   minions   act as a group, with one shared pool of wounds
//   rivals    are single characters; strain they suffer counts as wounds
//   nemeses   track strain separately, like player characters
export type NpcKind = 'minion' | 'rival' | 'nemesis'
export interface NpcTemplate {
  name: string; kind: NpcKind
  chars: Record<CharKey, number>
  skills: Record<string, number> // for minions, the group skills; their rank comes from the group's size
  soak: number
  wounds: number // threshold; per minion for a group
  strain: number // threshold; nemeses only
  meleeDefense: number; rangedDefense: number
  talents: { name: string; text: string }[]
  weapons: Weapon[]
  gear: string
}
export interface Npc extends NpcTemplate {
  group: string; role: string
  crewId: string // the crew member's Service ID, or ''
  count: number // minions in the group
  taken: number // wounds suffered so far
  strainTaken: number
  crits?: Injury[]
  care?: Care
  stance?: Stance
  spent?: Spent
  effects?: Effects
  powers?: OwnedPower[] // Force powers with their upgrades, set by the GM
  committed?: Committed[]
  player: string // email of the player running it for now, or ''
  temp: boolean // a copy handed out for one scene; deleted when the GM takes it back
  shared: boolean // players see a bio card with the name, role and blurb, and nothing else
  blurb: string
  art?: string // players see it only on a shared card, or when lent the NPC
}

// Players don't know this NPC exists: not shared, and nobody has been lent it. Its rolls start out secret.
export const isHidden = (n: Npc) => !n.shared && !n.player
// The GM's list, narrowed to the NPCs players can see or to those they can't.
export type Seen = 'all' | 'seen' | 'hidden'
export const seenAs = (n: Npc, want: Seen) => want === 'all' || isHidden(n) === (want === 'hidden')

// A fresh copy for a player to run in one scene.
export const handout = (n: Npc, email: string, playerName: string): Npc =>
  newNpc(n, { name: `${n.name} (${playerName})`, group: 'Handed out', role: n.role, count: n.count, player: email, temp: true })

export const maxWounds = (n: Npc) => (n.kind === 'minion' ? n.wounds * n.count : n.wounds)

// One minion drops each time the group's wounds pass another minion's threshold.
export function standing(n: Npc) {
  if (n.kind !== 'minion') return n.taken > n.wounds || (n.kind === 'nemesis' && n.strainTaken > n.strain) ? 0 : 1
  if (n.taken <= 0 || n.wounds <= 0) return n.count
  return Math.max(0, n.count - Math.floor((n.taken - 1) / n.wounds))
}

// Wounds stay with an NPC after a fight, so the GM is asked about them before the next one.
export const isHurt = (n: Npc) => n.taken > 0 || n.strainTaken > 0 || !!n.crits?.some((c) => !c.healed)
export const HEALED = { taken: 0, strainTaken: 0, crits: [], care: {} } satisfies Partial<Npc>

// A minion group's rank in its skills is one less than the number still standing, up to 5.
export function npcRank(n: Npc, skill: string) {
  if (!(skill in n.skills)) return 0
  return n.kind === 'minion' ? Math.min(5, Math.max(0, standing(n) - 1)) : n.skills[skill]
}

export function npcDice(n: Npc, skill: string, skills: Record<string, SkillInfo>): Die[] {
  const info = skills[skill]
  if (!info) return []
  const { yellow, green } = dicePool(charsNow(n.chars, n.crits)[info.char], npcRank(n, skill))
  return [...Array<Die>(yellow).fill('y'), ...Array<Die>(green).fill('g')]
}

// A critical injury kills one minion outright.
export const dropMinion = (n: Npc): Npc => ({ ...n, taken: Math.min(maxWounds(n) + 1, n.taken > 0 ? n.taken + n.wounds : n.wounds + 1) })

export function hurt(n: Npc, wounds: number, strain = 0): Npc {
  const asWounds = n.kind === 'nemesis' ? 0 : strain
  return {
    ...n,
    // A minion group stops counting once the last one is down.
    taken: Math.max(0, n.kind === 'minion' ? Math.min(maxWounds(n) + 1, n.taken + wounds + asWounds) : n.taken + wounds + asWounds),
    strainTaken: n.kind === 'nemesis' ? Math.max(0, n.strainTaken + strain) : 0,
  }
}

const BLANK: NpcTemplate = {
  name: '', kind: 'rival', chars: { BR: 2, AG: 2, INT: 2, CUN: 2, WIL: 2, PR: 2 }, skills: {}, soak: 2, wounds: 12, strain: 12,
  meleeDefense: 0, rangedDefense: 0, talents: [], weapons: [], gear: '',
}
export function newNpc(from: NpcTemplate = BLANK, over: Partial<Npc> = {}): Npc {
  return { ...structuredClone(from), group: 'Other', role: '', crewId: '', count: from.kind === 'minion' ? 3 : 1, taken: 0, strainTaken: 0, crits: [], player: '', temp: false, shared: false, blurb: '', ...over }
}
