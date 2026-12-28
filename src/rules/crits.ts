import type { Arc, Craft, Crit, Ship, ZoneId } from '../model'
import type { CharKey } from './character'

// One row of a critical injury or ship critical hit table. The tables themselves are campaign
// data; the optional fields are effects the app applies by itself.
export interface CritRow {
  from: number; to: number; name: string; text: string
  severity: number // difficulty dice to heal or repair it; 0 when it can't be
  strain?: number
  char?: boolean; lasting?: boolean // people: lowers a random characteristic; stays after healing
  shields?: [here: number, others: number]; shieldsOut?: boolean; bareStrain?: number
  speed?: 'slower' | 'stopped'; halved?: boolean
  system?: string; pick?: boolean // knocks this system offline; the GM picks one
}
export interface CritTables { injuries: CritRow[]; hits: CritRow[] }

// Injuries typed in by hand have only a name.
export interface Injury { name: string; effect: string; severity?: number; roll?: number; char?: CharKey; lasting?: boolean; healed?: boolean; tried?: number /* the day someone last tried to heal it */ }

export const SEVERITY = ['', 'Easy', 'Average', 'Hard', 'Daunting']
export const d100 = (random: () => number = Math.random) => Math.floor(random() * 100) + 1
export const critRow = (rows: CritRow[], total: number) => rows.find((r) => total >= r.from && total <= r.to) ?? rows[rows.length - 1]

// Every injury still being suffered makes the next one worse. A result never drops below 1.
export const untreated = (injuries: Injury[] | undefined) => (injuries ?? []).filter((i) => !i.healed).length
export const critTotal = (rolled: number, modifier: number) => Math.max(1, rolled + modifier)

const RANDOM_CHAR: CharKey[] = ['BR', 'BR', 'BR', 'AG', 'AG', 'AG', 'INT', 'CUN', 'PR', 'WIL']

export function toInjury(row: CritRow, total: number, random: () => number = Math.random): Injury {
  return {
    name: row.name, effect: row.text, severity: row.severity, roll: total,
    ...(row.char && { char: RANDOM_CHAR[Math.floor(random() * 10)] }), ...(row.lasting && { lasting: true }),
  }
}

// Healing removes an injury, unless its effect is permanent: then it only stops counting toward the next roll.
export const healInjury = (list: Injury[], at: number): Injury[] =>
  list.flatMap((x, i) => (i !== at ? [x] : x.lasting && !x.healed ? [{ ...x, healed: true }] : []))

// Characteristics as they are now, with injuries counted.
export function charsNow(chars: Record<CharKey, number>, injuries: Injury[] | undefined): Record<CharKey, number> {
  const out = { ...chars }
  for (const i of injuries ?? []) if (i.char) out[i.char] = Math.max(1, out[i.char] - 1)
  return out
}

// Ships and small craft.
type Damaged = { crits?: Crit[] }
const crits = (s: Damaged) => s.crits ?? []

export function toShipCrit(row: CritRow, total: number, zone: ZoneId | null, arc: Arc): Crit {
  return {
    name: row.name, effect: row.text, repair: row.severity ? `${SEVERITY[row.severity]} Mechanics` : 'None', severity: row.severity, roll: total, zone: zone ?? arc, arc,
    ...(row.shields && { shields: { here: row.shields[0], others: row.shields[1] } }), ...(row.shieldsOut && { shieldsOut: true }),
    ...(row.speed && { speed: row.speed }), ...(row.halved && { halved: true }), ...(row.pick && { pick: true }),
  }
}

export const speedNow = (s: Damaged & { speed: number }) =>
  crits(s).some((c) => c.speed === 'stopped') ? 0 : crits(s).reduce((v, c) => (c.speed === 'slower' ? Math.max(Math.min(v, 1), v - 1) : v), s.speed)
const half = (n: number, s: Damaged) => (crits(s).some((c) => c.halved) ? Math.ceil(n / 2) : n)
export const hullLimit = (s: Damaged & { hullThreshold: number }) => half(s.hullThreshold, s)
export const strainLimit = (s: Damaged & { strainThreshold: number }) => half(s.strainThreshold, s)

// An arc's defense before any angled deflectors.
export const shieldsNow = (s: Damaged, base: number, arc: Arc) => crits(s).some((c) => c.shieldsOut) ? 0
  : Math.max(0, crits(s).reduce((v, c) => v + (c.shields ? (c.arc === arc ? c.shields.here : c.shields.others) : 0), base))

export const strainFrom = (row: CritRow, shielded: boolean) => (row.strain ?? 0) + (shielded ? 0 : row.bareStrain ?? 0)

export function critShip(ship: Ship, row: CritRow, total: number, zone: ZoneId, arc: Arc): Ship {
  const crit = toShipCrit(row, total, zone, arc)
  const at = row.system && (Object.keys(ship.zones) as ZoneId[]).find((z) => row.system! in ship.zones[z].systems)
  const next = { ...ship, systemStrain: ship.systemStrain + strainFrom(row, Object.values(ship.baseDefense).some((d) => d > 0)), crits: [...ship.crits, crit] }
  return at ? breakSystem(next, next.crits.length - 1, at, row.system!) : next
}

const setOnline = (ship: Ship, zone: ZoneId, id: string, online: boolean): Ship => ({
  ...ship, zones: { ...ship.zones, [zone]: { ...ship.zones[zone], systems: { ...ship.zones[zone].systems, [id]: { ...ship.zones[zone].systems[id], online } } } },
})

// Takes a system offline because of this critical hit, so repairing the hit brings it back.
export function breakSystem(ship: Ship, at: number, zone: ZoneId, id: string): Ship {
  const list = ship.crits.map((c, i) => (i === at ? { ...c, pick: false, broke: { zone, id } } : c))
  return setOnline({ ...ship, crits: list }, zone, id, false)
}

export function repairCrit(ship: Ship, at: number): Ship {
  const gone = ship.crits[at], left = { ...ship, crits: ship.crits.filter((_, i) => i !== at) }
  if (!gone?.broke) return left
  const { zone, id } = gone.broke
  const stillDown = ship.zones[zone].integrity === 0 || left.crits.some((c) => c.broke?.zone === zone && c.broke.id === id)
  return stillDown ? left : setOnline(left, zone, id, true)
}

export function critCraft(craft: Craft, row: CritRow, total: number, arc: Arc): Craft {
  const shielded = !!craft.defense && craft.defense.fore + craft.defense.aft > 0
  return { ...craft, systemStrain: craft.systemStrain + strainFrom(row, shielded), crits: [...crits(craft), { ...toShipCrit(row, total, null, arc), pick: false }], destroyed: craft.destroyed || row.severity === 0 }
}
