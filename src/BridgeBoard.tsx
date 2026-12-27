import { useMemo, useState } from 'react'
import type { Arc, Craft, CrewMember, Department, Ship, StationId, ZoneId } from './model'
import { crewSetback, teamStatus, teamStrength } from './rules/crew'
import { teamRoll } from './rules/dice'
import { weaponReady } from './rules/combat'
import { tokensSpent } from './rules/power'
import { netDefense } from './rules/zones'

const ZONE_ORDER: ZoneId[] = ['bridge', 'fore', 'port', 'core', 'starboard', 'aft']
const STATION_LABEL: Record<StationId, string> = {
  command: 'Command', xo: 'Executive Officer', science: 'Science & Ops', engineering: 'Engineering', helm: 'Helm & Flight', gunnery: 'Gunnery',
}

function Bar({ value, max, invert = false }: { value: number; max: number; invert?: boolean }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  const health = invert ? 100 - pct : pct
  const tone = health > 66 ? 'ok' : health > 33 ? 'warn' : 'bad'
  return <div className="bar"><div className={`bar-fill ${tone}`} style={{ width: `${pct}%` }} /></div>
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button className="copy" title={text} onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200) })}>
      {done ? 'Copied' : 'Copy roll'}
    </button>
  )
}

export function BridgeBoard({ ship, departments, crew, craft }: {
  ship: Ship
  departments: Record<string, Department>
  crew: Record<string, CrewMember>
  craft: Record<string, Craft>
}) {
  const teams = useMemo(() => {
    const byTeam: Record<string, CrewMember[]> = {}
    for (const c of Object.values(crew)) if (c.team) (byTeam[c.team] ??= []).push(c)
    return Object.entries(departments).map(([id, d]) => {
      const s = teamStrength(byTeam[id] ?? [])
      const setback = crewSetback(s.efficiency)
      return { id, d, ...s, setback, status: teamStatus(s.active, s.efficiency), roll: teamRoll(d.name, d.rank, setback) }
    })
  }, [departments, crew])

  const stations = (Object.keys(STATION_LABEL) as StationId[]).filter((st) => teams.some((t) => t.d.station === st))
  const hullLeft = ship.hullThreshold - ship.hullTrauma
  const arcs: Arc[] = ['fore', 'port', 'starboard', 'aft']

  return (
    <div className="board">
      <section className="panel vitals">
        <h2>Ship vitals</h2>
        <div className="vital">
          <div className="vital-head"><span>Hull trauma</span><b>{ship.hullTrauma} / {ship.hullThreshold}</b></div>
          <Bar value={ship.hullTrauma} max={ship.hullThreshold} invert />
          <small>{hullLeft > 0 ? `${hullLeft} before the ship is lost` : 'HULL BREACHED: SHIP LOST'}</small>
        </div>
        <div className="vital">
          <div className="vital-head"><span>System strain</span><b>{ship.systemStrain} / {ship.strainThreshold}</b></div>
          <Bar value={ship.systemStrain} max={ship.strainThreshold} invert />
        </div>
        <dl className="stats">
          <div><dt>Speed</dt><dd>{ship.speed}</dd></div>
          <div><dt>Handling</dt><dd>{ship.handling}</dd></div>
          <div><dt>Armor</dt><dd>{ship.armor}</dd></div>
          <div><dt>Silhouette</dt><dd>{ship.silhouette}</dd></div>
        </dl>
      </section>

      <section className="panel defense">
        <h2>Deflector shields</h2>
        <div className="arcs">
          {arcs.map((a) => {
            const net = netDefense(ship, a)
            return (
              <div key={a} className={`arc arc-${a}`}>
                <span>{a}</span>
                <b>{net}</b>
                {net > ship.baseDefense[a] && <small>+{net - ship.baseDefense[a]} angled</small>}
                {net < ship.baseDefense[a] && <small className="bad-text">deflectors down</small>}
              </div>
            )
          })}
          <div className="arc-hull">IRON AEGIS</div>
        </div>
        <div className="power">Power tokens: <b>{ship.power.pool - tokensSpent(ship.power.spent)}</b> of {ship.power.pool} left this round</div>
      </section>

      <section className="panel zones">
        <h2>Zones</h2>
        <div className="zone-grid">
          {ZONE_ORDER.map((id) => {
            const z = ship.zones[id]
            return (
              <div key={id} className={`zone ${z.integrity === 0 ? 'down' : ''}`}>
                <div className="vital-head"><span>{z.name}</span><b>{z.integrity} / {z.maxIntegrity}</b></div>
                <Bar value={z.integrity} max={z.maxIntegrity} />
                <ul>
                  {Object.entries(z.systems).map(([sid, s]) => (
                    <li key={sid} className={s.online ? 'online' : 'offline'} title={s.online ? '' : s.offlineEffect}>
                      <span>{s.name}</span><em>{s.online ? 'ONLINE' : 'OFFLINE'}</em>
                      {!s.online && <small>{s.offlineEffect}</small>}
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      </section>

      <section className="panel weapons">
        <h2>Batteries</h2>
        <table>
          <thead><tr><th>Weapon</th><th>Arc</th><th>Dmg</th><th>Crit</th><th>Range</th><th>Qualities</th><th>Ammo</th><th>Status</th></tr></thead>
          <tbody>
            {Object.entries(ship.weapons).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, w]) => (
              <tr key={id} className={weaponReady(ship, id) ? '' : 'offline'}>
                <td>{w.name}</td><td>{w.arc}</td><td>{w.damage}</td><td>{w.crit}</td><td>{w.range}</td><td>{w.qualities}</td>
                <td>{w.maxAmmo === null ? '—' : `${w.ammo} / ${w.maxAmmo}`}</td>
                <td><em className={weaponReady(ship, id) ? 'ok-text' : 'bad-text'}>{weaponReady(ship, id) ? 'READY' : !w.online || ship.zones[w.zone]?.integrity === 0 ? 'OFFLINE' : w.maxAmmo !== null && !w.ammo ? 'NO AMMO' : 'OFFLINE'}</em></td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Critical hits</h3>
        {ship.crits.length === 0 ? <p className="muted">No active critical hits.</p> : (
          <ul className="crits">{ship.crits.map((c, i) => <li key={i}><b>{c.name}</b> ({c.zone}): {c.effect} <span className="muted">Repair: {c.repair}</span></li>)}</ul>
        )}
      </section>

      <section className="panel craft">
        <h2>Small craft</h2>
        <div className="craft-grid">
          {Object.entries(craft).sort(([a], [b]) => a.localeCompare(b)).map(([id, c]) => (
            <div key={id} className={`craft-card ${c.destroyed ? 'down' : ''}`}>
              <div className="vital-head"><span>{c.name}</span><em className={c.launched ? 'ok-text' : 'muted'}>{c.destroyed ? 'DESTROYED' : c.launched ? 'LAUNCHED' : 'IN HANGAR'}</em></div>
              <small className="muted">{c.pilot}</small>
              <div className="vital-head"><span>Hull</span><b>{c.hullTrauma} / {c.hullThreshold}</b></div>
              <Bar value={c.hullTrauma} max={c.hullThreshold} invert />
              <div className="vital-head"><span>Strain</span><b>{c.systemStrain} / {c.strainThreshold}</b></div>
              <Bar value={c.systemStrain} max={c.strainThreshold} invert />
              <small>Speed {c.speed} · Handling {c.handling} · Armor {c.armor}{c.defense && ` · Def ${c.defense.fore}/${c.defense.aft}`}</small>
              <small className="muted">{c.weapons}</small>
            </div>
          ))}
        </div>
      </section>
      <section className="panel teams">
        <h2>Departments {ship.combat.active && <span className="round">Round {ship.combat.round}</span>}</h2>
        <div className="station-grid">
          {stations.map((st) => (
            <div key={st} className="station">
              <h3>{STATION_LABEL[st]}</h3>
              {teams.filter((t) => t.d.station === st).map((t) => (
                <div key={t.id} className={`team ${t.d.acted ? 'acted' : ''}`}>
                  <div className="team-head">
                    <span>{t.d.name}</span>
                    {ship.combat.active && <em className={t.d.acted ? 'ok-text' : 'muted'}>{t.d.acted ? 'ACTED' : 'READY'}</em>}
                  </div>
                  <div className="team-line">
                    <span>{t.active} / {t.max} crew</span>
                    <span className={`status s-${t.status.replace(/ /g, '-').toLowerCase()}`}>{t.status}</span>
                    <span>{t.d.skill} {t.d.rank}{t.setback > 0 && `, ${t.setback} setback`}</span>
                    <Copy text={t.roll} />
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

    </div>
  )
}
