import type { Arc, Ship, ZoneId } from '../model'
import { POWER_ACTIONS } from './power'

// Net defense in an arc is its base defense plus any Angle Deflectors spent on it this round.
export function netDefense(ship: Pick<Ship, 'baseDefense' | 'power'>, arc: Arc): number {
  const angled = ship.power.spent.filter((s) => s.action === 'angleDeflectors' && s.zone === arc).length
  return ship.baseDefense[arc] + angled * (POWER_ACTIONS.angleDeflectors.defense ?? 0)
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
    shipLost: hullTrauma > ship.hullThreshold,
  }
}
