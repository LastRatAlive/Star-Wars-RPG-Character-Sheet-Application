import type { CharKey, Weapon } from './character'
import type { EffectKind } from './effects'

// Anyone can fight with their bare hands, unless they carry something that already covers it.
export const UNARMED: Weapon = { name: 'Unarmed', skill: 'BRAWL', damage: 0, addBrawn: true, crit: 5, range: 'Engaged', qualities: 'Disorient 1, Knockdown, Stun setting', encumbrance: 0 }
export const withUnarmed = (weapons: Weapon[]): Weapon[] => (weapons.some((w) => /\bunarmed\b|\bfists?\b/i.test(w.name)) ? weapons : [...weapons, UNARMED])

// What a weapon's qualities do, read from its text.
const rank = (text: string, name: string) => { const m = new RegExp(`\\b${name}\\b\\s*(\\d+)?`, 'i').exec(text); return m ? +(m[1] ?? 1) : 0 }
export function qualities(text: string) {
  return {
    pierce: rank(text, 'pierce') + rank(text, 'breach') * 10,
    blast: /\bblast\s*[-–]/i.test(text) ? 0 : rank(text, 'blast'),
    cumbersome: rank(text, 'cumbersome'), unwieldy: rank(text, 'unwieldy'), defensive: rank(text, 'defensive'), deflection: rank(text, 'deflection'),
    vicious: rank(text, 'vicious'), accurate: rank(text, 'accurate'), inaccurate: rank(text, 'inn?acc?urate'),
    stunOnly: /\bstun damage\b/i.test(text), canStun: /\bstun setting\b/i.test(text), linked: rank(text, 'linked'), auto: /\bauto-?fire\b/i.test(text), autoOnly: /\bauto-?fire\s*\(only\)/i.test(text),
  }
}

// One harder for each point of Brawn or Agility the weapon needs and its wielder lacks.
export function burden(w: Pick<Weapon, 'qualities'>, chars: Record<CharKey, number>) {
  const q = qualities(w.qualities)
  return Math.max(0, q.cumbersome - chars.BR) + Math.max(0, q.unwieldy - chars.AG)
}

// The advantage a Superior weapon always adds, or the threat from an Inferior one. Their change
// to damage isn't here, because the damage printed for a weapon already counts it.
export const edge = (text: string) => (/\bsuperior\b/i.test(text) ? 1 : 0) - (/\binferior\b/i.test(text) ? 1 : 0)
export const edgeText = (n: number) => (n ? ` (${n > 0 ? `+${n} advantage, Superior` : `+${-n} threat, Inferior`})` : '')

// Defense from weapons and shields in hand. It adds to other defense.
export function heldDefense(weapons: Pick<Weapon, 'qualities' | 'held'>[] = []) {
  const all = weapons.filter((w) => w.held).map((w) => qualities(w.qualities))
  return { melee: all.reduce((n, q) => n + q.defensive, 0), ranged: all.reduce((n, q) => n + q.deflection, 0) }
}

// Qualities that go off after a hit, for advantage. `n` is rounds, or strain for Stun. Stun needs
// its number, which tells it apart from a stun setting and stun damage.
export type Triggered = EffectKind | 'stun' | 'sunder'
export interface Trigger { label: string; kind: Triggered; n: number; cost: number; does: string }
export function triggers(text: string): Trigger[] {
  const rounds = (n: number) => `${n} round${n === 1 ? '' : 's'}`
  const list: [string, Triggered, number, number, (n: number) => string][] = [
    ['Burn', 'burning', rank(text, 'burn'), 2, (n) => `the weapon's damage again at the start of their turn, for ${rounds(n)}`],
    ['Concussive', 'staggered', rank(text, 'concussive'), 2, (n) => `staggered, so no actions, for ${rounds(n)}`],
    ['Disorient', 'disoriented', rank(text, 'disorient'), 2, (n) => `a setback on their checks for ${rounds(n)}`],
    ['Ensnare', 'immobilized', rank(text, 'ensnare'), 2, (n) => `immobilized, so no maneuvers, for ${rounds(n)}`],
    ['Knockdown', 'prone', rank(text, 'knockdown') && 1, 2, () => 'knocked prone'],
    ['Stun', 'stun', +(/\bstun\s+(\d+)/i.exec(text)?.[1] ?? 0), 2, (n) => `${n} strain, whatever their soak`],
    ['Sunder', 'sunder', rank(text, 'sunder') && 1, 1, () => 'damages one item they have in hand by a step'],
  ]
  return list.filter(([, , n]) => n > 0).map(([name, kind, n, cost, does]) => ({ label: kind === 'prone' || kind === 'sunder' ? name : `${name} ${n}`, kind, n, cost, does: does(n) }))
}
