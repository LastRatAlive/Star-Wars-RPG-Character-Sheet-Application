import type { PowerActionId, PowerSpend } from '../model'

// Power token costs, from the Ship_Status list (decision 2).
export const POWER_ACTIONS: Record<PowerActionId, { label: string; cost: number; needsZone: boolean; effect: string; defense?: number }> = {
  angleDeflectors: { label: 'Angle Deflectors', cost: 1, needsZone: true, defense: 1, effect: '+1 defense in one zone' },
  concentrateForwardFirepower: { label: 'Concentrate Forward Firepower', cost: 2, needsZone: false, effect: 'Upgrade one die on all Fore gunnery checks' },
  emergencyContainment: { label: 'Emergency Containment', cost: 1, needsZone: true, effect: 'No breach casualties in one zone for a round' },
  emergencyLifeSupport: { label: 'Emergency Life Support', cost: 2, needsZone: false, effect: 'No strain from Life Support being offline for a round' },
}

export function tokensSpent(spent: PowerSpend[]): number {
  return spent.reduce((sum, s) => sum + POWER_ACTIONS[s.action].cost, 0)
}

export function canSpend(pool: number, spent: PowerSpend[], next: PowerSpend): boolean {
  const action = POWER_ACTIONS[next.action]
  if (action.needsZone && !next.zone) return false
  return tokensSpent(spent) + action.cost <= pool
}
