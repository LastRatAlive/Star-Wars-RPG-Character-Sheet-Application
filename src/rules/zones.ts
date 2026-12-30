import type { Arc, Ship, Zone, ZoneId } from '../model'
import { hullLimit, shieldsNow } from './crits'
import { POWER_ACTIONS } from './power'

// Systems whose loss drops an arc's defense to 0 (Ship_Status debuff reference).
const ARC_DEFLECTORS: Partial<Record<Arc, [ZoneId, string]>> = {
  port: ['port', 'portDeflectors'],
  starboard: ['starboard', 'starboardDeflectors'],
}

function isOffline(ship: Pick<Ship, 'zones'>, zone: ZoneId, system: string) {
  return ship.zones?.[zone]?.systems?.[system]?.online === false
}

// Net defense in an arc is its base defense plus any Angle Deflectors spent on it this round.
// It is 0 if the Shield Generator is offline, or if that arc's deflector grid is offline.
export function netDefense(ship: Pick<Ship, 'baseDefense' | 'power' | 'zones'> & Partial<Pick<Ship, 'crits'>>, arc: Arc): number {
  if (isOffline(ship, 'core', 'shieldGenerator')) return 0
  const grid = ARC_DEFLECTORS[arc]
  if (grid && isOffline(ship, grid[0], grid[1])) return 0
  const angled = ship.power.spent.filter((s) => s.action === 'angleDeflectors' && s.zone === arc).length
  if (ship.crits?.some((c) => c.shieldsOut)) return 0
  return shieldsNow(ship, ship.baseDefense[arc], arc) + angled * (POWER_ACTIONS.angleDeflectors.defense ?? 0)
}

export interface HitResult {
  ship: Ship
  zoneDisabled: boolean
  shipLost: boolean
}

// A hit comes off hull trauma and the zone hit together (decision 1). A zone at 0 integrity
// knocks its systems offline; hull trauma past the threshold loses the ship.
export function applyHit(ship: Ship, zoneId: ZoneId, damage: number): HitResult {
  const dmg = Math.max(0, Math.floor(damage))
  const zone = ship.zones[zoneId]
  const integrity = Math.max(0, zone.integrity - dmg)
  const zoneDisabled = zone.integrity > 0 && integrity === 0
  const systems = integrity === 0
    ? Object.fromEntries(Object.entries(zone.systems).map(([k, s]) => [k, { ...s, online: false }]))
    : zone.systems
  const hullTrauma = ship.hullTrauma + dmg
  return {
    ship: { ...ship, hullTrauma, zones: { ...ship.zones, [zoneId]: { ...zone, integrity, systems } } },
    zoneDisabled,
    shipLost: hullTrauma > hullLimit(ship),
  }
}

// A section's condition in words.
export const zoneState = (z: Pick<Zone, 'integrity' | 'maxIntegrity'>) => `${z.integrity} of ${z.maxIntegrity}${z.integrity <= 0 ? ', knocked out' : ''}`

// The section most in need of repair, or nothing when they are all sound.
export function worstZone(ship: Pick<Ship, 'zones'>): ZoneId | null {
  const share = (id: ZoneId) => ship.zones[id].integrity / ship.zones[id].maxIntegrity
  const hurt = (Object.keys(ship.zones) as ZoneId[]).filter((id) => share(id) < 1).sort((a, b) => share(a) - share(b) || a.localeCompare(b))
  return hurt[0] ?? null
}

// A repair team mends the section it is standing in. Says when it's needed more somewhere else.
export function repairAdvice(ship: Pick<Ship, 'zones'>, at: ZoneId): { text: string; send: ZoneId } | null {
  const worst = worstZone(ship), here = ship.zones[at]
  if (!worst || here.integrity / here.maxIntegrity <= ship.zones[worst].integrity / ship.zones[worst].maxIntegrity) return null
  const there = `${ship.zones[worst].name} is at ${zoneState(ship.zones[worst])}.`
  return { send: worst, text: here.integrity >= here.maxIntegrity ? `They're in ${here.name}, which isn't damaged, so they'd only repair the hull. ${there}` : `They'd repair ${here.name}, at ${zoneState(here)}. ${there}` }
}

// Systems still switched off in sections that have been repaired. Any broken by a critical hit wait for that to be fixed.
export const wakeable = (ship: Pick<Ship, 'zones' | 'crits'>) => (Object.entries(ship.zones) as [ZoneId, Zone][]).flatMap(([zone, z]) => (z.integrity <= 0 ? []
  : Object.entries(z.systems).filter(([id, s]) => !s.online && !ship.crits.some((c) => c.broke?.zone === zone && c.broke.id === id)).map(([id, s]) => ({ zone, id, name: s.name }))))
