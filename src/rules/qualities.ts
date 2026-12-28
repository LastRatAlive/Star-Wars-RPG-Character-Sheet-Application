import type { CharKey, Weapon } from './character'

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
