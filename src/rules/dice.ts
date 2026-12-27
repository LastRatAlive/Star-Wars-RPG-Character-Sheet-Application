import type { Die } from './roller'

// The higher of characteristic and rank sets the pool size; the lower is upgraded to yellow.
export function dicePool(characteristic: number, rank: number) {
  const yellow = Math.min(characteristic, rank)
  const green = Math.max(characteristic, rank) - yellow
  return { yellow, green }
}

export interface RollOptions {
  boost?: number
  setback?: number
  upgrades?: number
}

// Builds the same /oldroll text the sheets make, for pasting into Discord.
export function oldroll(who: string, what: string, characteristic: number, rank: number, opts: RollOptions = {}) {
  let { yellow, green } = dicePool(characteristic, rank)
  for (let i = 0; i < (opts.upgrades ?? 0); i++) {
    if (green > 0) { green--; yellow++ } else { green++ }
  }
  const dice = 'y'.repeat(yellow) + 'g'.repeat(green) + 'b'.repeat(opts.boost ?? 0) + 's'.repeat(opts.setback ?? 0)
  return `/oldroll input: ${dice} text: ${who} rolls ${what}`
}

// Minion teams roll their skill rank in green dice, plus any setback from crew losses.
// Same text as the master sheet's Roll Macro Format column.
export function teamRoll(name: string, rank: number, setback: number) {
  return `/oldroll input:${'g'.repeat(rank)}${'s'.repeat(setback)} text:${name}`
}

// An officer commanding a team: the team's rank stands in for the characteristic and the
// officer's own rank for the skill. Crew losses and the pair's rapport add their dice.
export function commandDice(teamRank: number, officerRank: number, crewSetback: number, rapport: { boost: number; setback: number } = { boost: 0, setback: 0 }): Die[] {
  const { yellow, green } = dicePool(teamRank, officerRank)
  const many = (d: Die, n: number) => Array<Die>(Math.max(0, n)).fill(d)
  return [...many('y', yellow), ...many('g', green), ...many('b', rapport.boost), ...many('s', crewSetback + rapport.setback)]
}
