import { Portrait } from './Portrait'
import { currentSlot } from './rules/encounter'
import { angledNow } from './flightNow'
import { ARCS } from './rules/shipFire'
import type { ShipRound } from './rules/shipRound'

// The ships we're fighting, as every player sees them: no hull numbers, weapons or notes.
export function Opposing({ round }: { round: ShipRound }) {
  const now = currentSlot(round)
  const list = Object.entries(round.foes).sort(([, a], [, b]) => +a.down - +b.down || a.name.localeCompare(b.name))
  if (!list.length) return null
  return (
    <section className="panel opposing"><h2>Opposing ships <span className="round">Round {round.round}</span></h2>
      <div className="foe-grid">{list.map(([id, f]) => {
        const acting = now?.side === 'foe' && now.id === id
        return <div key={id} className={`foe-card ${acting ? 'acting' : ''} ${f.down ? 'down' : ''}`}>
          <Portrait name={f.name} art={f.art} />
          <div><b>{f.name}</b>{acting && <em>Acting now</em>}
            <span className={f.down || f.state === 'badly damaged' ? 'bad-text' : f.state === 'undamaged' ? 'ok-text' : 'warn-text'}>{f.state}</span>
            {f.defense && !f.down && <small className="muted">Shields: {ARCS.map((a) => `${a} ${angledNow(round, id, f.defense!)[a]}`).join(', ')}</small>}</div>
        </div>
      })}</div>
    </section>
  )
}
