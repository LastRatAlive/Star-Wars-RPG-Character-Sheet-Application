import { useState, type ReactNode } from 'react'
import { describe, roll, type Die, type RollResult } from './rules/roller'

interface Rolled { id: number; what: string; result: RollResult; damage?: number; text: string }
export type RollIt = (who: string, what: string, dice: Die[], damage?: number) => void

// The dice tray shared by character sheets and NPCs: set the difficulty, then click something to roll.
export function useDiceTray(showWho = false): { rollIt: RollIt; tray: ReactNode } {
  const [extra, setExtra] = useState({ p: 0, r: 0, b: 0, s: 0 })
  const [rolls, setRolls] = useState<Rolled[]>([])
  const [copied, setCopied] = useState(0)

  const rollIt: RollIt = (who, what, dice, damage) => {
    const pool = [...dice, ...(Object.keys(extra) as (keyof typeof extra)[]).flatMap((d) => Array<Die>(extra[d]).fill(d))]
    const text = `/oldroll input: ${pool.join('')} text: ${who} rolls ${what}`
    setRolls((old) => [{ id: (old[0]?.id ?? 0) + 1, what: showWho ? `${who}: ${what}` : what, result: roll(pool), damage, text }, ...old].slice(0, 6))
  }

  const tray = (
    <section className="panel tray">
      <h2>Dice</h2>
      <div className="row wrap">
        {([['p', 'Difficulty'], ['r', 'Challenge'], ['b', 'Boost'], ['s', 'Setback']] as const).map(([d, label]) => (
          <span key={d} className="stepper"><i className={`die die-${d}`} />{label}
            <button aria-label={`Less ${label}`} disabled={extra[d] === 0} onClick={() => setExtra({ ...extra, [d]: extra[d] - 1 })}>−</button><b>{extra[d]}</b>
            <button aria-label={`More ${label}`} disabled={extra[d] === 6} onClick={() => setExtra({ ...extra, [d]: extra[d] + 1 })}>+</button></span>
        ))}
        <button onClick={() => setExtra({ p: 0, r: 0, b: 0, s: 0 })}>Clear</button>
      </div>
      {rolls.length === 0 && <p className="muted">Set the difficulty, then click a skill or weapon to roll it. Rolls show only on this screen for now.</p>}
      <ul className="rolls">
        {rolls.map((r) => (
          <li key={r.id}><b>{r.what}</b> <span className={r.result.succeeded ? 'ok-text' : 'bad-text'}>{r.result.succeeded ? 'Success' : 'Failure'}</span>: {describe(r.result)}
            {r.damage !== undefined && r.result.succeeded && <span> · <b>{r.damage + r.result.success} damage</b></span>}
            <button className="copy" title={r.text} onClick={() => navigator.clipboard.writeText(r.text).then(() => setCopied(r.id), () => {})}>{copied === r.id ? 'Copied' : 'Copy for Discord'}</button></li>
        ))}
      </ul>
    </section>
  )
  return { rollIt, tray }
}

export function DicePool({ dice }: { dice: Die[] }) {
  return <span className="pool" title={dice.join('')}>{dice.map((d, i) => <i key={i} className={`die die-${d}`} />)}</span>
}
