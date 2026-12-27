// Obligation (Edge of the Empire): everyone's obligations form one d100 table. When the roll
// lands on one, it comes up this session and the whole party's strain thresholds drop.
export interface Obligation { id: string; name: string; value: number }
export interface SecretObligation extends Obligation { character: string; note: string } // only the GM knows of it
export interface ObligationChange { at: number; name: string; from: number; to: number; why: string }
// What a player asks the GM for: a new name or value for one of theirs (item is its id), or a new one (item is '').
export interface ObligationRequest { id: string; item: string; name: string; value: number; why: string }
export interface ObligationNow { strain: number; mine: boolean; name: string } // this session's effect on one character
export interface ObligationRoll { roll: number; double: boolean; hit: { character: string; name: string; secret: boolean } | null; shared: boolean }
export interface GmObligation { secret: SecretObligation[]; log: (ObligationChange & { character: string })[]; roll: ObligationRoll | null }
export const NO_SECRETS: GmObligation = { secret: [], log: [], roll: null }

export interface Row extends Obligation { character: string; secret: boolean; from: number; to: number }
type Party = Record<string, { obligations?: Obligation[] }>

// The biggest obligation comes first. Ranges past 100 can't be rolled but still count toward the total.
export function table(party: Party, secrets: SecretObligation[]): Row[] {
  const all = [
    ...Object.entries(party).flatMap(([character, s]) => (s.obligations ?? []).map((o) => ({ ...o, character, secret: false }))),
    ...secrets.filter((o) => party[o.character]).map(({ id, name, value, character }) => ({ id, name, value, character, secret: true })),
  ].filter((o) => o.value > 0).sort((a, b) => b.value - a.value || a.character.localeCompare(b.character) || a.name.localeCompare(b.name))
  let at = 0
  return all.map((o) => { const from = at + 1; at += o.value; return { ...o, from, to: at } })
}

export const partyTotal = (rows: Row[]) => rows.reduce((sum, r) => sum + r.value, 0)
export const LIMIT = 100
export const isLocked = (total: number) => total > LIMIT // nobody can spend XP

export const isD100 = (n: number) => Number.isInteger(n) && n >= 1 && n <= 100
export const isDouble = (roll: number) => roll === 100 || roll % 11 === 0 // 100 is read as 00

export function resolve(roll: number, rows: Row[]): ObligationRoll {
  const row = rows.find((r) => roll >= r.from && roll <= r.to)
  return { roll, double: isDouble(roll), hit: row ? { character: row.character, name: row.name, secret: row.secret } : null, shared: false }
}

// What one character feels: 2 off the strain threshold if it's theirs, 1 otherwise, doubled on doubles.
// A secret obligation is never named on the player's sheet.
export function effect(r: ObligationRoll, character: string): ObligationNow | null {
  if (!r.hit) return null
  const mine = r.hit.character === character
  return { strain: (mine ? 2 : 1) * (r.double ? 2 : 1), mine, name: mine && !r.hit.secret ? r.hit.name : '' }
}

// The obligation a request is about, or why it can't be approved any more.
export function requested(list: Obligation[], r: ObligationRequest): { item: Obligation; problem: string } {
  const item = r.item ? list.find((o) => o.id === r.item) : { id: r.id, name: r.name, value: 0 }
  // A new one may not reuse an existing ID, or approving it would replace that obligation.
  const problem = !item ? 'That obligation is gone' : !r.item && list.some((o) => o.id === r.id) ? 'That one is already on the sheet' : !Number.isInteger(r.value) || r.value < 0 ? "That isn't a usable value" : !r.name.trim() ? 'Give it a name' : item.value === r.value && (item.name === r.name || r.value === 0) ? `It's already ${r.value}` : ''
  return { item: item ?? { id: r.item, name: r.name, value: 0 }, problem }
}

const HISTORY = 100
// Changes one obligation and notes it in the history. At 0 it's paid off and leaves the list.
export function setValue<T extends Obligation, H extends ObligationChange>(list: T[], log: H[], item: T, value: number, why: string, at: number, more: Omit<H, keyof ObligationChange>): { list: T[]; log: H[] } {
  const to = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
  const old = list.find((o) => o.id === item.id)
  const from = old?.value ?? 0
  const name = old && old.name !== item.name ? `${old.name} → ${item.name}` : item.name
  const next = { ...item, value: to }
  const rest = list.some((o) => o.id === item.id) ? list.map((o) => (o.id === item.id ? next : o)) : [...list, next]
  return { list: rest.filter((o) => o.value > 0), log: [{ at, name, from, to, why: why.trim(), ...more } as H, ...log].slice(0, HISTORY) }
}
