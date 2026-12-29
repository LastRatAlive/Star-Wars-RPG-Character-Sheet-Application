import type { Die } from './roller'

// The higher of characteristic and rank sets the pool size; the lower is upgraded to yellow.
export function dicePool(characteristic: number, rank: number) {
  const yellow = Math.min(characteristic, rank)
  const green = Math.max(characteristic, rank) - yellow
  return { yellow, green }
}

// An officer commanding a team: the team's rank stands in for the characteristic and the
// officer's own rank for the skill. Crew losses and the pair's rapport add their dice.
export function commandDice(teamRank: number, officerRank: number, crewSetback: number, rapport: { boost: number; setback: number } = { boost: 0, setback: 0 }): Die[] {
  const { yellow, green } = dicePool(teamRank, officerRank)
  const many = (d: Die, n: number) => Array<Die>(Math.max(0, n)).fill(d)
  return [...many('y', yellow), ...many('g', green), ...many('b', rapport.boost), ...many('s', crewSetback + rapport.setback)]
}
