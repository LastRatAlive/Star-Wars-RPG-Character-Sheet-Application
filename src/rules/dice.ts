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
