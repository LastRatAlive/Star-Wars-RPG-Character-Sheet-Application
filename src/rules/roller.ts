// FFG narrative dice (design plan wish list). Letters match the Discord dice bot the group
// uses: y proficiency, g ability, b boost, p difficulty, r challenge, s setback, w Force.
export type RealDie = 'y' | 'g' | 'b' | 'p' | 'r' | 's' | 'w'
// Talents also put marks in a pool: x takes away a setback die and e makes the check one easier.
// They're settled when the dice are rolled or shown, once every other die is in.
export type Die = RealDie | 'x' | 'e'
type Sym = 'S' | 'F' | 'A' | 'T' | 'R' | 'D' | 'L' | 'N' // success, failure, advantage, threat, triumph, despair, light, dark

// Each face is a string of symbols; '' is a blank face.
export const FACES: Record<RealDie, string[]> = {
  b: ['', '', 'S', 'SA', 'AA', 'A'],
  s: ['', '', 'F', 'F', 'T', 'T'],
  g: ['', 'S', 'S', 'SS', 'A', 'A', 'SA', 'AA'],
  p: ['', 'F', 'FF', 'T', 'T', 'T', 'TT', 'FT'],
  y: ['', 'S', 'S', 'SS', 'SS', 'A', 'SA', 'SA', 'SA', 'AA', 'AA', 'R'],
  r: ['', 'F', 'F', 'FF', 'FF', 'T', 'T', 'FT', 'FT', 'TT', 'TT', 'D'],
  w: ['N', 'N', 'N', 'N', 'N', 'N', 'NN', 'L', 'L', 'LL', 'LL', 'LL'],
}

export function parsePool(text: string): RealDie[] {
  return [...text.toLowerCase()].filter((c): c is RealDie => c in FACES)
}

export function settle(pool: Die[]): { dice: RealDie[]; cleared: number; eased: number } {
  const dice = pool.filter((d): d is RealDie => d !== 'x' && d !== 'e')
  let cleared = 0, eased = 0
  const take = (d: RealDie) => { const i = dice.lastIndexOf(d); if (i < 0) return false; dice.splice(i, 1); return true }
  for (const d of pool) {
    if (d === 'x' && take('s')) cleared++
    if (d === 'e' && (take('p') || take('r'))) eased++
  }
  return { dice, cleared, eased }
}

// Upgrading a pool once turns an ability die into a proficiency die, or adds an ability die
// when there is none left to turn.
export function upgrade(pool: Die[]): Die[] {
  const i = pool.indexOf('g')
  return i < 0 ? [...pool, 'g'] : pool.map((d, j) => (j === i ? 'y' : d))
}

export interface RollResult {
  faces: { die: Die; face: string }[]
  success: number // net successes (negative means net failures)
  advantage: number // net advantage (negative means net threat)
  triumph: number
  despair: number
  light: number
  dark: number
  succeeded: boolean
}

// Triumph also counts as a success and despair as a failure; successes cancel failures and
// advantage cancels threat. A check succeeds with at least one net success.
export function tally(faces: { die: Die; face: string }[]): RollResult {
  const n = (sym: Sym) => faces.reduce((sum, f) => sum + [...f.face].filter((c) => c === sym).length, 0)
  const triumph = n('R'), despair = n('D')
  const success = n('S') + triumph - (n('F') + despair)
  const advantage = n('A') - n('T')
  return { faces, success, advantage, triumph, despair, light: n('L'), dark: n('N'), succeeded: success > 0 }
}

export function roll(pool: Die[], random: () => number = Math.random): RollResult {
  return tally(settle(pool).dice.map((die) => ({ die, face: FACES[die][Math.floor(random() * FACES[die].length)] })))
}

export function describe(r: RollResult) {
  const parts: string[] = []
  if (r.success > 0) parts.push(`${r.success} success${r.success > 1 ? 'es' : ''}`)
  else if (r.success < 0) parts.push(`${-r.success} failure${r.success < -1 ? 's' : ''}`)
  else if (r.faces.some((f) => 'gyprbs'.includes(f.die))) parts.push('no net successes')
  if (r.advantage > 0) parts.push(`${r.advantage} advantage`)
  if (r.advantage < 0) parts.push(`${-r.advantage} threat`)
  if (r.triumph) parts.push(`${r.triumph} triumph`)
  if (r.despair) parts.push(`${r.despair} despair`)
  if (r.light || r.dark) parts.push(`${r.light} light, ${r.dark} dark`)
  return parts.join(', ') || 'nothing'
}

// Dice someone added to a pool by hand, or took out of it (below zero). Talent marks stay put.
export type Change = Partial<Record<RealDie, number>>
export function adjust(pool: Die[], change: Change): Die[] {
  const out = [...pool]
  for (const [d, n] of Object.entries(change) as [RealDie, number][]) {
    for (let i = 0; i < n; i++) out.push(d)
    for (let i = 0; i < -n; i++) { const at = out.lastIndexOf(d); if (at >= 0) out.splice(at, 1) }
  }
  return out
}

// Initiative and catching your breath are scores, not something you pass or fail.
export const isScore = (what: string) => /^(Initiative|Catches their breath)\b/.test(what)
export function scoreText(r: RollResult) {
  const s = Math.max(0, r.success), a = r.advantage
  return [`${s} success${s === 1 ? '' : 'es'}`, a < 0 ? `${-a} threat` : `${a} advantage`, r.triumph && `${r.triumph} triumph`, r.despair && `${r.despair} despair`].filter(Boolean).join(', ')
}

// Whether a roll used any of these dice.
export const usesDice = (faces: { die: Die }[], dice: string) => faces.some((f) => dice.includes(f.die))

// One line for the roll feed. Damage is the weapon's, plus one for each net success, on a hit.
// A roll of only Force dice has no success or failure.
export function summary(r: RollResult, damage: number | null, what = '') {
  if (r.faces.length === 0) return '' // a table result: its title says it all
  if (isScore(what)) return scoreText(r)
  if (!usesDice(r.faces, 'gyprbs')) return describe(r)
  return `${r.succeeded ? 'Success' : 'Failure'}: ${describe(r)}${r.succeeded && damage !== null ? ` · ${damage + r.success} damage` : ''}`
}
