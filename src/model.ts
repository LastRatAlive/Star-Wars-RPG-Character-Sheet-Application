// Shapes of the records the console stores (design plan, section 6).

export type ZoneId = 'bridge' | 'fore' | 'aft' | 'port' | 'starboard' | 'core'
export type Arc = 'fore' | 'aft' | 'port' | 'starboard'
export type DutyStatus = 'ACTIVE / ON DUTY' | 'WOUNDED' | 'KIA' | 'SWAPPED' | (string & {})
export type StationId = 'command' | 'xo' | 'science' | 'engineering' | 'helm' | 'gunnery'

export interface Zone {
  name: string
  integrity: number
  maxIntegrity: number
  systems: Record<string, { online: boolean; offlineEffect: string }>
}

export interface Ship {
  name: string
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
  power: { pool: number; spent: PowerSpend[] }
  combat: { active: boolean; round: number }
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
  characteristic: number
  rank: number
  acted: boolean
}

export interface CrewMember {
  serviceId: string
  name: string
  department: string
  zone: ZoneId
  dutyStatus: DutyStatus
}

export interface Craft {
  name: string
  type: string
  pilot: string
  hullTrauma: number
  hullThreshold: number
  systemStrain: number
  strainThreshold: number
  speed: number
  handling: number
  defense: { fore: number; aft: number }
  weapons: string
  launched: boolean
  destroyed: boolean
}

export interface Member {
  role: 'gm' | 'player'
  station?: StationId
  name: string
}
