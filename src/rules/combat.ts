import type { Craft, Ship } from '../model'
import { hullLimit } from './crits'

// Combat rounds. Starting combat or moving to the next round clears the power tokens spent
// (they last one round) and, through resetActed, every team's "acted" flag.
export function startCombat(ship: Ship): Ship {
  return { ...ship, combat: { active: true, round: 1 }, power: { ...ship.power, spent: [] } }
}

export function nextRound(ship: Ship): Ship {
  return { ...ship, combat: { active: true, round: ship.combat.round + 1 }, power: { ...ship.power, spent: [] } }
}

export function endCombat(ship: Ship): Ship {
  return { ...ship, combat: { active: false, round: 0 }, power: { ...ship.power, spent: [] } }
}

// Which ship system each weapon depends on. A weapon fires only if it is marked online,
// its system is online and its zone still has integrity.
const WEAPON_SYSTEM: Record<string, [keyof Ship['zones'], string]> = {
  portTurbolasers: ['port', 'portTurbolasers'],
  starboardTurbolasers: ['starboard', 'starboardTurbolasers'],
  missiles1: ['fore', 'launchers'],
  missiles2: ['fore', 'launchers'],
}

export function weaponReady(ship: Ship, weaponId: string): boolean {
  const w = ship.weapons[weaponId]
  if (!w || !w.online) return false
  if (ship.zones[w.zone]?.integrity === 0) return false
  if (w.maxAmmo !== null && (w.ammo ?? 0) <= 0) return false
  const link = WEAPON_SYSTEM[weaponId]
  return !link || ship.zones[link[0]]?.systems[link[1]]?.online !== false
}

// Repairs restore zone integrity and hull trauma without going past their limits.
export function repairZone(ship: Ship, zoneId: keyof Ship['zones'], amount: number): Ship {
  const z = ship.zones[zoneId]
  const integrity = Math.min(z.maxIntegrity, z.integrity + Math.max(0, amount))
  return { ...ship, zones: { ...ship.zones, [zoneId]: { ...z, integrity } } }
}

export function adjust(value: number, delta: number, max: number) {
  return Math.min(max * 2, Math.max(0, value + delta))
}

// Small craft damage never touches the cruiser. A craft past its hull threshold is destroyed.
export function hitCraft(craft: Craft, damage: number, strain = 0): Craft {
  const hullTrauma = Math.max(0, craft.hullTrauma + damage)
  const systemStrain = Math.max(0, craft.systemStrain + strain)
  return { ...craft, hullTrauma, systemStrain, destroyed: craft.destroyed || hullTrauma > hullLimit(craft) }
}
