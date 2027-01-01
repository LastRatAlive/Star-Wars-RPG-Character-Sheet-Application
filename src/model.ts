// Shapes of the records the console stores (design plan, section 6).

import type { Place } from './rules/hangar'
import type { Gives, Perk } from './rules/shipRound'

export type ZoneId = 'bridge' | 'fore' | 'aft' | 'port' | 'starboard' | 'core'
export type Arc = 'fore' | 'aft' | 'port' | 'starboard'
export type DutyStatus = 'ACTIVE / ON DUTY' | 'WOUNDED' | 'KIA' | 'SWAPPED' | (string & {})
export type StationId = 'command' | 'xo' | 'science' | 'engineering' | 'helm' | 'gunnery'

export interface ShipSystem {
  name: string
  online: boolean
  offlineEffect: string
}

export interface Zone {
  name: string
  integrity: number
  maxIntegrity: number
  systems: Record<string, ShipSystem>
}

export interface Weapon {
  name: string
  team: string
  zone: ZoneId
  arc: string
  damage: number
  crit: number
  range: string
  qualities: string
  maxAmmo: number | null
  ammo: number | null
  online: boolean
}

export interface Crit {
  name: string
  zone: ZoneId
  effect: string
  repair: string
  // Rolled ones also carry the effects the app applies (rules/crits.ts).
  severity?: number; roll?: number; arc?: Arc
  shields?: { here: number; others: number }; shieldsOut?: boolean; speed?: 'slower' | 'stopped'; halved?: boolean
  pick?: boolean // still waiting for the GM to pick a system
  broke?: { zone: ZoneId; id: string } // the system it knocked offline
}

export interface Ship {
  name: string
  hangar?: number // berths
  hullTrauma: number
  hullThreshold: number
  systemStrain: number
  strainThreshold: number
  armor: number
  speed: number
  handling: number
  silhouette: number
  baseDefense: Record<Arc, number>
  zones: Record<ZoneId, Zone>
  weapons: Record<string, Weapon>
  crits: Crit[]
  power: { pool: number; spent: PowerSpend[] }
  combat: { active: boolean; round: number }
  redAlert?: boolean
}

export interface PowerSpend {
  action: PowerActionId
  zone?: ZoneId | Arc
}

export type PowerActionId =
  | 'angleDeflectors'
  | 'concentrateForwardFirepower'
  | 'emergencyContainment'
  | 'emergencyLifeSupport'

export interface Department {
  name: string
  station: StationId
  zone: ZoneId
  mobile: boolean
  currentZone?: ZoneId
  skill: string
  rank: number
  acted: boolean
  commandSkill?: string // key of the skill an officer uses to command them, when it isn't their own
  gives?: Gives // what their success does in a ship fight
}

// One officer's station: special actions, and how well each team works with them.
export interface Rapport { boost: number; setback: number; why?: string } // everyone can read why
export interface StationInfo {
  economy: string
  actions: { name: string; skill: string; effect: string }[]
  rapport: Record<string, Rapport>
  gives?: Record<string, Gives> // what an action's success does, by its place in the list
  help?: { job: string; tips: string[] } // a few lines for whoever plays it
  perks?: Record<string, Perk[]> // what its leftover advantage can buy
}

export interface CrewMember {
  serviceId: string
  name: string
  role: string
  station: string
  zone: ZoneId
  team: string | null
  dutyStatus: DutyStatus
  note?: string
}

export interface Craft {
  art?: string
  name: string
  type: string
  pilot: string
  silhouette: number
  armor: number
  notes: string
  hullTrauma: number
  hullThreshold: number
  systemStrain: number
  strainThreshold: number
  speed: number
  handling: number
  defense: { fore: number; aft: number; port?: number; starboard?: number } | null // big ships have all four
  weapons: string
  launched: boolean
  place?: Place
  berths?: number // hangar space it takes; 0 is too big
  destroyed: boolean
  crits?: Crit[]
  visiting?: boolean // an ally here for one fight; it goes when the fight ends
}

// A captured ship can be on the books before anyone has worked out its stats.
export const hasStats = (c: Craft) => c.hullThreshold > 0

export interface Member {
  role: 'gm' | 'player' | 'guest' // a guest can look around but not change anything
  station?: StationId
  name: string
}

// A campaign's settings. Modules such as the ship console are switched on per campaign.
export interface Campaign {
  name: string
  system: 'ffg-star-wars'
  modules: { ship?: boolean; obligation?: boolean; morality?: boolean } // obligation is on unless switched off, Morality off unless switched on
}

export interface Supply { name: string; capacity: number; stock: number; unit: string; note: string }

export interface Logistics {
  fuel: number
  fuelPerJump: number
  fuelNote: string
  cargoCapacity: number
  supplies: Supply[]
  hardpoints: { max: number; installed: { name: string; hp: number; note: string }[] }
}

export interface Captive {
  kind: 'group' | 'person'
  name: string
  status: string
  note: string
  // groups
  total?: number
  aboard?: number
  elsewhere?: number
  elsewhereWith?: string
  // people
  group?: string
  heldBy?: string
  location?: string
}

export interface Thread {
  code: string
  title: string
  known: string
  ways: string
  type: string
  status: 'OPEN' | 'RESOLVED' | 'HIDDEN'
  filled: number
  needed: number
  order: number
}

export interface Pick { thread: string; approach: string; name: string; at?: unknown }

// The public part of a character: everyone in the campaign can read it.
export interface Bio {
  name: string; rank: string; species: string; career: string; specs: string[]
  appearance: string; background: string; order: number
  art?: string // a small picture, see rules/portrait
}

// What players see of an NPC the GM has shared.
// crewId is their Service ID when they are on the crew roster.
export interface NpcCard { name: string; role: string; blurb: string; crewId?: string; art?: string }
