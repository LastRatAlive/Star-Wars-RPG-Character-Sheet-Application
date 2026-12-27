import { useMemo, useState } from 'react'
import * as act from './actions'
import type { Arc, CrewMember, Department, PowerActionId, Ship, StationId } from './model'
import { crewSetback, teamStatus, teamStrength } from './rules/crew'
import { teamRoll } from './rules/dice'
import { describe, parsePool, roll } from './rules/roller'
import { canSpend, POWER_ACTIONS, tokensSpent } from './rules/power'
import { weaponReady } from './rules/combat'
import { netDefense } from './rules/zones'

export const STATIONS: Record<StationId, string> = {
  command: 'Command', xo: 'Executive Officer', science: 'Science & Ops', engineering: 'Engineering', helm: 'Helm & Flight', gunnery: 'Gunnery',
}

// Copy the /oldroll text for the Discord bot, or roll it here. A roll here shows on this
// screen only for now; posting it to Discord is on the design plan's wish list.
function CopyRoll({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  const [result, setResult] = useState('')
  const pool = parsePool(text.match(/input:\s*(\S+)/)?.[1] ?? '')
  return (
    <span className="roll-buttons">
      <button className="copy" title={text} onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200) })}>{done ? 'Copied' : 'Copy roll'}</button>
      <button className="copy" disabled={pool.length === 0} onClick={() => {
        const r = roll(pool)
        setResult(`${r.faces.map((f) => f.die).join('')}: ${describe(r)}${r.succeeded ? '' : ' (fails)'}`)
      }}>Roll</button>
      {result && <span className="roll-result" title="A roll vs no difficulty: add the GM's difficulty dice in Discord for a real check">{result}</span>}
    </span>
  )
}

// One officer's station: their teams with "acted" buttons and rolls, plus station extras.
// `canAct` is true for the station's own player and for the GM.
export function Station({ station, ship, departments, crew, canAct }: {
  station: StationId; ship: Ship; departments: Record<string, Department>; crew: Record<string, CrewMember>; canAct: boolean
}) {
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }

  const teams = useMemo(() => {
    const byTeam: Record<string, CrewMember[]> = {}
    for (const c of Object.values(crew)) if (c.team) (byTeam[c.team] ??= []).push(c)
    return Object.entries(departments)
      .filter(([, d]) => station === 'command' || d.station === station)
      .sort(([, a], [, b]) => a.name.localeCompare(b.name))
      .map(([id, d]) => {
        const s = teamStrength(byTeam[id] ?? [])
        const setback = crewSetback(s.efficiency)
        return { id, d, ...s, setback, status: teamStatus(s.active, s.efficiency), roll: teamRoll(d.name, d.rank, setback) }
      })
  }, [departments, crew, station])

  return (
    <div className="board">
      {error && <div className="panel error-bar">{error}</div>}
      <section className="panel station-teams">
        <h2>{STATIONS[station]} {station === 'command' && <span className="muted">all departments</span>}</h2>
        {teams.map((t) => (
          <div key={t.id} className={`team big ${t.d.acted ? 'acted' : ''}`}>
            <div className="team-head">
              <span>{t.d.name}</span>
              <span className={`status s-${t.status.replace(/ /g, '-').toLowerCase()}`}>{t.status}</span>
            </div>
            <div className="team-line">
              <span>{t.active} / {t.max} crew · {Math.round(t.efficiency * 100)}%</span>
              <span>{t.d.skill} {t.d.rank}{t.setback > 0 && ` · ${t.setback} setback from losses`}</span>
              {t.d.mobile && <span>Now in {t.d.currentZone ?? t.d.zone}</span>}
              <code>{t.roll}</code>
              <CopyRoll text={t.roll} />
              {canAct && station !== 'command' && (
                <button className={t.d.acted ? '' : 'primary'} onClick={() => run(act.setActed(t.id, !t.d.acted))}>{t.d.acted ? 'Undo acted' : 'Mark acted'}</button>
              )}
              {station === 'command' && ship.combat.active && <em className={t.d.acted ? 'ok-text' : 'muted'}>{t.d.acted ? 'ACTED' : 'READY'}</em>}
            </div>
          </div>
        ))}
      </section>
      {station === 'engineering' && <PowerPanel ship={ship} canAct={canAct} run={run} />}
      {station === 'gunnery' && <GunneryPanel ship={ship} />}
    </div>
  )
}

function PowerPanel({ ship, canAct, run }: { ship: Ship; canAct: boolean; run: (p: Promise<unknown>) => void }) {
  const [zone, setZone] = useState<Arc>('fore')
  const left = ship.power.pool - tokensSpent(ship.power.spent)
  return (
    <section className="panel station-power">
      <h2>Power tokens <span>{left} of {ship.power.pool} left</span></h2>
      <div className="row"><label>Zone for zone actions <select value={zone} onChange={(e) => setZone(e.target.value as Arc)}>
        {(['fore', 'port', 'starboard', 'aft'] as Arc[]).map((a) => <option key={a} value={a}>{a} (defense {netDefense(ship, a)})</option>)}
      </select></label></div>
      {(Object.entries(POWER_ACTIONS) as [PowerActionId, (typeof POWER_ACTIONS)[PowerActionId]][]).map(([id, a]) => {
        const spend = a.needsZone ? { action: id, zone } : { action: id }
        return (
          <div key={id} className="row power-row">
            <button disabled={!canAct || !canSpend(ship.power.pool, ship.power.spent, spend)} onClick={() => run(act.spendPower(spend))}>
              {a.label} ({a.cost})
            </button>
            <span className="muted">{a.effect}</span>
          </div>
        )
      })}
      <h3>Spent this round</h3>
      {ship.power.spent.length === 0 ? <p className="muted">Nothing yet.</p> : ship.power.spent.map((s, i) => (
        <div key={i} className="row">
          <span>{POWER_ACTIONS[s.action].label}{s.zone && ` · ${s.zone}`}</span>
          {canAct && <button onClick={() => run(act.undoPower(i))}>Undo</button>}
        </div>
      ))}
    </section>
  )
}

function GunneryPanel({ ship }: { ship: Ship }) {
  return (
    <section className="panel station-guns">
      <h2>Batteries</h2>
      <table>
        <thead><tr><th>Weapon</th><th>Arc</th><th>Dmg</th><th>Crit</th><th>Range</th><th>Ammo</th><th></th></tr></thead>
        <tbody>
          {Object.entries(ship.weapons).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, w]) => (
            <tr key={id} className={weaponReady(ship, id) ? '' : 'offline'}>
              <td>{w.name}<small className="muted">{w.qualities}</small></td><td>{w.arc}</td><td>{w.damage}</td><td>{w.crit}</td><td>{w.range}</td>
              <td>{w.maxAmmo === null ? '—' : `${w.ammo} / ${w.maxAmmo}`}</td>
              <td>{weaponReady(ship, id) ? <em className="ok-text">READY</em> : <em className="bad-text">CAN'T FIRE</em>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
