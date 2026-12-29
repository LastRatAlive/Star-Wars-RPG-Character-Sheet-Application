import { d100, type CritRow, type Injury } from './crits'
import type { DrugEffect } from './drugs'
import { type Change, type Hit, hitNpc, hitPc, lessStrain } from './encounter'
import type { EffectKind } from './effects'
import { THROUGH } from './forceFight'
import { hurt, type Npc } from './npc'
import type { CheckRoll } from './medicine'

// Poisons: a Resilience check, and what it does to someone who fails. The poisons themselves are
// campaign data, not in this repo.
type If = 'fail' | 'always' | 'threat' | 'threat3' | 'despair'
export interface Poison {
  name: string; items: string[]; text: string; link: string
  dice?: string // what the check is against, as letters. None: it can't be resisted
  more?: string // the same for two or more doses at once
  wounds?: number; strain?: number // on a failure, ignoring soak
  crit?: number // a failure is also a critical injury, with this much added to the roll for each threat
  injury?: Injury // a failure is this injury instead of a roll
  threat?: number; threatOnFail?: boolean // strain for each threat, even on a success unless threatOnFail
  effects?: { if: If; kind: EffectKind; n: number }[] // conditions, in rounds
  lasting?: DrugEffect[] // on a failure, shown on a character's sheet while it lasts
  notes?: { if: If; text: string }[] // for the GM to apply
}
// Waiting on a character's own sheet, so their player can roll. Which poison it is stays with the GM.
export interface Toxin { id: string; name: string; dice: string; roll?: CheckRoll; text?: string }

export const poisonFor = (all: Record<string, Poison>, item: string) => Object.entries(all).find(([, p]) => p.items.includes(item))
export const against = (p: Poison, doses: number, boost = 0, setback = 0) => (doses > 1 && p.more ? p.more : p.dice ?? '') + 'b'.repeat(boost) + 's'.repeat(setback)

export interface Suffered { failed: boolean; wounds: number; strain: number; crit: number | null; injury: Injury | null; effects: { kind: EffectKind; n: number }[]; lasting: DrugEffect[]; notes: string[] }
export function suffer(p: Poison, r: CheckRoll | null): Suffered {
  const failed = !r || r.success <= 0, threat = Math.max(0, -(r?.advantage ?? 0))
  const on = (x: If) => x === 'always' || (x === 'fail' ? failed : x === 'threat' ? threat > 0 && threat < 3 : x === 'threat3' ? threat >= 3 : (r?.despair ?? 0) > 0)
  return {
    failed, wounds: failed ? p.wounds ?? 0 : 0,
    strain: (failed ? p.strain ?? 0 : 0) + (failed || !p.threatOnFail ? threat * (p.threat ?? 0) : 0),
    crit: failed && p.crit !== undefined ? threat * p.crit : null, injury: failed ? p.injury ?? null : null,
    effects: (p.effects ?? []).filter((e) => on(e.if)).map(({ kind, n }) => ({ kind, n })),
    lasting: failed ? p.lasting ?? [] : [], notes: (p.notes ?? []).filter((n) => on(n.if)).map((n) => n.text),
  }
}

export interface Body { wounds: number; strain: number; crits: Injury[] }
const of = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const blow = (s: Suffered, roll: number): Hit => ({ encounter: '', by: '', player: '', attacker: '', weapon: '', kind: 'pc', target: '', damage: s.wounds, pierce: THROUGH, stun: false, crit: s.crit === null ? null : { roll, bonus: s.crit } })
const say = (parts: (string | false)[]) => parts.filter(Boolean).join(', ')

// Soak never helps. Wounds and critical injuries work as they do for a hit.
export function poisonPc(b: Body, s: Suffered, durable: number, rows: CritRow[] | null, roll = d100(), resolve = 0): { body: Body; change: Change; text: string } {
  const o = s.wounds ? hitPc(b, blow(s, roll), 0, durable, rows) : { body: b, change: { wounds: 0, strain: 0, injury: null } as Change }
  const injury = s.injury ?? o.change.injury, strain = lessStrain(o.change.strain + s.strain, resolve)
  return {
    body: { wounds: o.body.wounds, strain: b.strain + strain, crits: s.injury ? [...o.body.crits, s.injury] : o.body.crits },
    change: { wounds: o.change.wounds, strain, injury },
    text: say([o.change.wounds > 0 && of(o.change.wounds, 'wound'), strain > 0 && `${strain} strain`, !!injury && `critical injury: ${injury.name}`]),
  }
}
export function poisonNpc(n: Npc, s: Suffered, rows: CritRow[] | null, roll = d100()): { npc: Npc; change: Change; text: string } {
  const o = s.wounds ? hitNpc(n, { ...blow(s, roll), kind: 'foe' }, rows) : { npc: n, change: { wounds: 0, strain: 0, injury: null } as Change }
  let npc = hurt(o.npc, 0, s.strain), injury = o.change.injury
  if (s.injury && n.kind !== 'minion') { npc = { ...npc, crits: [...(npc.crits ?? []), s.injury] }; injury = s.injury }
  // A minion can't live with a critical injury, so this kills one.
  if (s.injury && n.kind === 'minion') npc = hurt(npc, n.wounds + (npc.taken ? 0 : 1))
  const change = { wounds: npc.taken - n.taken, strain: npc.strainTaken - n.strainTaken, injury }
  return { npc, change, text: say([change.wounds > 0 && of(change.wounds, 'wound'), change.strain > 0 && `${change.strain} strain`, !!injury && `critical injury: ${injury.name}`]) }
}
