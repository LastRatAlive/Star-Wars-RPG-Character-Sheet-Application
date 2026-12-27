import type { Arc, Ship, ZoneId } from '../model'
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
