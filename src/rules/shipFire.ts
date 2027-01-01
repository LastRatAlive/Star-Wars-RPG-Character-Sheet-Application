import type { Arc, Crit, Ship, ZoneId } from '../model'
import { critRow, critTotal, type CritRow, critShip, hullLimit, repairCrit, shieldsNow, speedNow, strainFrom, strainLimit, toShipCrit } from './crits'
import { weaponReady } from './combat'
import { type Foe, type Score, upgradeDifficulty } from './encounter'
import type { Die } from './roller'
import type { Effect, ShipRound } from './shipRound'
import { applyHit, netDefense } from './zones'

// Ship weapons, enemy ships, and what a hit does to either side.
export const ARCS: Arc[] = ['fore', 'port', 'starboard', 'aft']

export interface EnemyGun { name: string; damage: number; crit: number | null; arc: string; range: string; qualities: string; ammo?: number }
// The full record, which only the GM can read.
export interface EnemyShip {
  name: string; silhouette: number; speed: number; handling: number; armor: number
  hullTrauma: number; hullThreshold: number; systemStrain: number; strainThreshold: number
  defense: Record<Arc, number>
  gunners: string // dice, such as yyg
  count: number // more than one for a squadron flying together; the threshold is for each
  weapons: EnemyGun[]; crits: Crit[]; notes: string
  art?: string
  known?: boolean // the crew has looked it up, so players see its weapons and limits
  listed?: { id: string; name: string } // its entry in the GM's ship list, whatever players call it
}
// What players see of it: enough to aim, not how close it is to breaking.
export interface ShownShip extends Foe { known?: { armor: number; hull: number; strain: number; guns: string }; speed?: number; sil?: number; defense?: Record<Arc, number>; art?: string }

const rank = (text: string, name: string) => { const m = new RegExp(`\\b${name}\\b\\s*(\\d+)?`, 'i').exec(text); return m ? +(m[1] ?? 1) : 0 }
export const gunQualities = (text: string) => ({
  breach: rank(text, 'breach'), accurate: rank(text, 'accurate'), inaccurate: rank(text, 'inaccurate'),
  linked: rank(text, 'linked'), slow: rank(text, 'slow-firing'), ion: /\bion\b/i.test(text),
})

// Average within one size either way, Easy against something two or more sizes larger, and from
// two sizes smaller, one harder for each size.
export const sizeDifficulty = (shooter: number, target: number) => {
  const smaller = shooter - target
  return smaller <= -2 ? 1 : smaller <= 1 ? 2 : Math.min(5, smaller + 1)
}

// Difficulty, defense and weapon dice for one shot. `against` holds effects that hinder it.
export function aimDice(shooter: number, target: number, defense: number, qualities: string, against: Effect[] = [], harder = 0): Die[] {
  const q = gunQualities(qualities), sum = (k: 'setback' | 'upgrade') => against.reduce((n, e) => n + e[k], 0)
  return [...Array<Die>(q.accurate).fill('b'), ...upgradeDifficulty(sizeDifficulty(shooter, target), sum('upgrade') + harder), ...Array<Die>(Math.max(0, defense) + q.inaccurate + sum('setback')).fill('s')]
}

// A slow-firing weapon waits that many rounds after each shot.
export const reloading = (fired: Record<string, number> | undefined, id: string, round: number, qualities: string) => {
  const at = fired?.[id], slow = gunQualities(qualities).slow
  return at === undefined || !slow ? 0 : Math.max(0, at + slow + 1 - round)
}

// Why one of our weapons can't fire this round, or nothing if it can.
export const heldFire = (ship: Ship, id: string, round: Pick<ShipRound, 'fired' | 'round'>) => {
  const w = ship.weapons[id]
  return !weaponReady(ship, id) ? (w.ammo === 0 ? 'Out of ammunition' : 'Out of action') : reloading(round.fired, id, round.round, w.qualities) ? 'Reloading' : ''
}
// The weapons a team mans, each with its shots left or what's keeping it from firing.
export const teamWeapons = (ship: Ship, team: string, round: Pick<ShipRound, 'fired' | 'round'>) => Object.entries(ship.weapons).filter(([, w]) => w.team === team).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, w]) => {
  const why = heldFire(ship, id, round)
  const notes = [w.maxAmmo !== null && w.ammo ? `${w.ammo} left` : '', why.toLowerCase()].filter(Boolean).join(', ')
  return { id, why, text: notes ? `${w.name}: ${notes}` : w.name }
})

// What a hit has left to spend. A critical takes a triumph if there is one, or its rating in
// advantage; each extra hit from a linked weapon takes 2 advantage.
export interface Purse { advantage: number; triumph: number }
export const canCrit = (p: Purse, crit: number | null) => (crit ? p.triumph + Math.floor(Math.max(0, p.advantage) / crit) : 0)
export function spend(p: Purse, crits: number, crit: number | null, linked: boolean): Purse {
  const t = Math.min(crits, p.triumph)
  return { triumph: p.triumph - t, advantage: p.advantage - (crits - t) * (crit ?? 0) - (linked ? 2 : 0) }
}

// Our defense in an arc, with any shields overclocked this round. Boosting dead shields does nothing.
export function ourDefense(ship: Ship, arc: Arc, effects: Effect[]) {
  const extra = effects.reduce((n, e) => n + (e.zone === arc ? e.defense ?? 0 : 0), 0)
  const dead = ship.zones.core.systems.shieldGenerator?.online === false || ship.crits.some((c) => c.shieldsOut)
  return netDefense(ship, arc) + (dead ? 0 : extra)
}

export interface Shot { damage: number; breach: number; ion: boolean; arc: Arc; crit: { roll: number; bonus: number } | null }
export const pastArmor = (s: Pick<Shot, 'damage' | 'breach'>, armor: number) => Math.max(0, Math.floor(s.damage) - Math.max(0, armor - s.breach))

export function critFor(s: Shot, already: number, rows: CritRow[] | null) {
  if (!s.crit || !rows) return null
  const modifier = s.crit.bonus + already * 10, total = critTotal(s.crit.roll, modifier), row = critRow(rows, total)
  return { row, total, text: ` Critical hit ${modifier ? `${s.crit.roll} +${modifier} = ` : ''}${total}: ${row.name}.` }
}
export const nothing = (s: Shot) => (s.crit ? 'No damage gets past the armor, so there is no critical.' : 'No damage gets past the armor.')

// Enemy ships. In a squadron, each threshold's worth of damage takes out one craft.
export const flying = (e: EnemyShip) => Math.max(0, e.count - Math.floor(Math.max(0, e.hullTrauma - 1) / e.hullThreshold))
export const isDown = (e: EnemyShip) => (e.count > 1 ? flying(e) === 0 : e.hullTrauma > hullLimit(e))
export function shipState(e: EnemyShip) {
  if (e.count > 1) return isDown(e) ? 'destroyed' : `${flying(e)} of ${e.count} flying`
  if (isDown(e)) return 'disabled'
  return e.systemStrain > strainLimit(e) ? 'systems down' : !e.hullTrauma ? 'undamaged' : e.hullTrauma * 2 <= hullLimit(e) ? 'damaged' : 'badly damaged'
}
// Under another name its picture stays with the GM, since it could give the ship away.
export const isDisguised = (e: EnemyShip) => !!e.listed && e.listed.name !== e.name
export const shown = (e: EnemyShip, init?: Score): ShownShip => ({
  name: e.name, state: shipState(e), down: isDown(e), melee: 0, ranged: 0, adversary: 0, sil: e.silhouette, speed: speedNow(e),
  defense: Object.fromEntries(ARCS.map((a) => [a, shieldsNow(e, e.defense[a], a)])) as Record<Arc, number>, ...(init && { init }), ...(e.known && { known: { armor: e.armor, hull: hullLimit(e), strain: strainLimit(e), guns: e.weapons.map((w) => `${w.name} (${w.arc}, ${w.range.toLowerCase()}, damage ${w.damage})`).join('; ') } }), ...(e.art && !isDisguised(e) && { art: e.art }),
})

export interface EnemyChange { hull: number; strain: number; crit: Crit | null }
export function hitEnemy(e: EnemyShip, s: Shot, rows: CritRow[] | null): { ship: EnemyShip; did: EnemyChange; text: string } {
  const dealt = pastArmor(s, e.armor)
  if (!dealt) return { ship: e, did: { hull: 0, strain: 0, crit: null }, text: nothing(s) }
  let ship = { ...e, hullTrauma: e.hullTrauma + (s.ion ? 0 : dealt), systemStrain: e.systemStrain + (s.ion ? dealt : 0) }, crit: Crit | null = null, extra = ''
  if (e.count > 1) {
    if (s.crit && flying(ship)) { ship = { ...ship, hullTrauma: (e.count - flying(ship) + 1) * e.hullThreshold + 1 }; extra = ' The critical takes one out.' }
  } else {
    const c = critFor(s, e.crits.length, rows)
    if (c) {
      crit = { ...toShipCrit(c.row, c.total, null, s.arc), pick: false }
      ship = { ...ship, systemStrain: ship.systemStrain + strainFrom(c.row, Object.values(e.defense).some((d) => d > 0)), crits: [...e.crits, crit], ...(c.row.severity === 0 && { hullTrauma: Math.max(ship.hullTrauma, e.hullThreshold + 1) }) }
      extra = c.text
    }
  }
  return { ship, did: { hull: ship.hullTrauma - e.hullTrauma, strain: ship.systemStrain - e.systemStrain, crit }, text: `${dealt} ${s.ion ? 'system strain' : 'damage'} after armor.${extra} Now ${shipState(ship)}.` }
}
export function unhitEnemy(e: EnemyShip, d: EnemyChange): EnemyShip {
  const at = d.crit ? e.crits.findIndex((c) => c.name === d.crit!.name && c.roll === d.crit!.roll) : -1
  return { ...e, hullTrauma: Math.max(0, e.hullTrauma - d.hull), systemStrain: Math.max(0, e.systemStrain - d.strain), crits: e.crits.filter((_, i) => i !== at) }
}

// Our own ship. The zone loses integrity as well, and at 0 its systems go down.
export interface OurChange { hull: number; strain: number; zone: ZoneId; integrity: number; offline: string[]; crit: { name: string; roll: number } | null }
export function hitUs(ship: Ship, zone: ZoneId, s: Shot, rows: CritRow[] | null): { ship: Ship; did: OurChange; text: string } {
  const dealt = pastArmor(s, ship.armor)
  if (!dealt) return { ship, did: { hull: 0, strain: 0, zone, integrity: 0, offline: [], crit: null }, text: nothing(s) }
  const r = s.ion ? { ship: { ...ship, systemStrain: ship.systemStrain + dealt }, zoneDisabled: false, shipLost: false } : applyHit(ship, zone, dealt)
  const was = ship.zones[zone], now = r.ship.zones[zone]
  const offline = Object.keys(was.systems).filter((k) => was.systems[k].online && !now.systems[k].online)
  const c = critFor(s, ship.crits.length, rows)
  const after = c ? critShip(r.ship, c.row, c.total, zone, s.arc) : r.ship
  const lost = after.hullTrauma > hullLimit(after), name = was.name
  return {
    ship: after,
    did: { hull: after.hullTrauma - ship.hullTrauma, strain: after.systemStrain - ship.systemStrain, zone, integrity: was.integrity - now.integrity, offline, crit: c && { name: c.row.name, roll: c.total } },
    text: `${name} takes ${dealt} ${s.ion ? 'system strain' : 'damage'} after armor.${r.zoneDisabled ? ` ${name} is knocked out and its systems are offline.` : ''}${c?.text ?? ''}${lost ? ' Hull trauma is past its limit!' : ''}`,
  }
}
// Repairs and later hits may have landed since, so this takes back only this hit's share.
export function unhitUs(ship: Ship, d: OurChange): Ship {
  const at = d.crit ? ship.crits.findIndex((c) => c.name === d.crit!.name && c.roll === d.crit!.roll) : -1
  const s = at >= 0 ? repairCrit(ship, at) : ship, z = s.zones[d.zone]
  const integrity = Math.min(z.maxIntegrity, z.integrity + d.integrity)
  const systems = Object.fromEntries(Object.entries(z.systems).map(([k, x]) => [k, d.offline.includes(k) && integrity > 0 && !s.crits.some((c) => c.broke?.zone === d.zone && c.broke.id === k) ? { ...x, online: true } : x]))
  // Bringing the zone back can also free the system the critical had knocked out.
  return { ...s, hullTrauma: Math.max(0, s.hullTrauma - d.hull), systemStrain: Math.max(0, s.systemStrain - d.strain), zones: { ...s.zones, [d.zone]: { ...z, integrity, systems } } }
}

// Weapons typed by the GM, one to a line: name; damage; critical; arc; range; qualities; ammo
export const gunLines = (w: EnemyGun[]) => w.map((g) => [g.name, g.damage, g.crit ?? '-', g.arc, g.range, g.qualities, g.ammo ?? ''].join('; ').replace(/[; ]+$/, '')).join('\n')
export const parseGuns = (text: string): EnemyGun[] => text.split('\n').filter((l) => l.trim()).map((l) => {
  const [name, damage, crit, arc, range, qualities, ammo] = l.split(';').map((x) => x.trim())
  return { name, damage: Math.max(0, parseInt(damage) || 0), crit: parseInt(crit) || null, arc: arc || 'All', range: range || 'Close', qualities: qualities ?? '', ...(ammo && !isNaN(+ammo) && { ammo: Math.max(0, +ammo) }) }
})
export const blankShip = (name: string): EnemyShip => ({ name, silhouette: 5, speed: 3, handling: 0, armor: 4, hullTrauma: 0, hullThreshold: 30, systemStrain: 0, strainThreshold: 20, defense: { fore: 1, port: 1, starboard: 1, aft: 1 }, gunners: 'yyg', count: 1, weapons: [], crits: [], notes: '' })
export const mended = (e: EnemyShip): EnemyShip => ({ ...e, hullTrauma: 0, systemStrain: 0, crits: [] })
export const copyShip = (e: EnemyShip): EnemyShip => ({ ...mended(e), name: `${e.name} (copy)` })
