import type { CrewMember } from '../model'

// Max crew counts everyone except KIA and SWAPPED. Active counts only ACTIVE / ON DUTY.
// The match is on the whole value, as in the sheets.
export function teamStrength(crew: Pick<CrewMember, 'dutyStatus'>[]) {
  const max = crew.filter((c) => c.dutyStatus !== 'KIA' && c.dutyStatus !== 'SWAPPED').length
  const active = crew.filter((c) => c.dutyStatus === 'ACTIVE / ON DUTY').length
  const efficiency = max === 0 ? 0 : active / max
  return { max, active, efficiency }
}

// Below 90% a team rolls 1 setback die, below 70% it rolls 2 (decision 7).
export function crewSetback(efficiency: number): number {
  if (efficiency >= 0.9) return 0
  if (efficiency >= 0.7) return 1
  return 2
}

export type TeamStatus = 'FULL STRENGTH' | 'REDUCED' | 'CRITICAL LOSSES' | 'WIPED OUT'

// Labels share the setback cut-offs (decision 8).
export function teamStatus(active: number, efficiency: number): TeamStatus {
  if (active === 0) return 'WIPED OUT'
  if (efficiency < 0.7) return 'CRITICAL LOSSES'
  if (efficiency < 0.9) return 'REDUCED'
  return 'FULL STRENGTH'
}
