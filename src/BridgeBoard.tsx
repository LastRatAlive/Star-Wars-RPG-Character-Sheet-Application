import { useMemo, useState } from 'react'
import { byName } from './rules/order'
import type { Arc, Craft, CrewMember, Department, Ship, StationId, ZoneId } from './model'
import { crewSetback, teamStatus, teamStrength } from './rules/crew'
import { teamRoll } from './rules/dice'
import { weaponReady } from './rules/combat'
import { tokensSpent } from './rules/power'
import { CritLine } from './Crits'
import { hullLimit, speedNow, strainLimit } from './rules/crits'
import { netDefense } from './rules/zones'
import { Bar } from './Bar'
import { Hangar } from './Hangar'
import { Opposing } from './Opposing'
import type { ShipRound } from './rules/shipRound'
import { Fold, WideOnly } from './Fold'
import { usePhone } from './usePhone'
import { Portrait } from './Portrait'
import { useDoc } from './data'
import { at } from './campaign'
import * as act from './actions'

const ZONE_ORDER: ZoneId[] = ['bridge', 'fore', 'port', 'core', 'starboard', 'aft']
const STATION_LABEL: Record<StationId, string> = {
  command: 'Command', xo: 'Executive Officer', science: 'Science & Ops', engineering: 'Engineering', helm: 'Helm & Flight', gunnery: 'Gunnery',
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <WideOnly><button className="copy" title={text} onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1200) })}>
      {done ? 'Copied' : 'Copy roll'}
    </button></WideOnly>
  )
}

// On a phone the teams are folded away, so say up front if any have losses.
function teamNote(teams: { status: string }[]) {
  const hurt = teams.filter((t) => t.status !== 'FULL STRENGTH').length
  return hurt ? <em className="warn-text">{hurt} of {teams.length} with losses</em> : `${teams.length} ${teams.length === 1 ? 'team' : 'teams'}, full strength`
}

export function BridgeBoard({ ship, departments, crew, craft, round, isGM, who }: {
  isGM: boolean; who: string
  ship: Ship
  departments: Record<string, Department>
  crew: Record<string, CrewMember>
  craft: Record<string, Craft>
  round: ShipRound | null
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
  const phone = usePhone()
  const picture = useDoc<{ art: string }>(at('ship/art'))
  const hullMax = hullLimit(ship), strainMax = strainLimit(ship)
  const hullLeft = hullMax - ship.hullTrauma
  const arcs: Arc[] = ['fore', 'port', 'starboard', 'aft']

  return (
    <div className="board">
      {round && <Opposing round={round} />}
      <section className="panel vitals">
        <h2>Ship vitals</h2>
        {(isGM || picture?.art) && <div className="ship-face"><Portrait size="large" name={ship.name} art={picture?.art} onChange={isGM ? act.setShipArt : undefined} note="Everyone in the campaign can see it." /><b>{ship.name}</b></div>}
        <div className="vital">
          <div className="vital-head"><span>Hull trauma</span><b>{ship.hullTrauma} / {hullMax}</b></div>
          <Bar value={ship.hullTrauma} max={hullMax} invert />
          <small>{hullLeft > 0 ? `${hullLeft} before the ship is lost` : 'HULL BREACHED: SHIP LOST'}</small>
        </div>
        <div className="vital">
          <div className="vital-head"><span>System strain</span><b>{ship.systemStrain} / {strainMax}</b></div>
          <Bar value={ship.systemStrain} max={strainMax} invert />
        </div>
        <dl className="stats">
          <div><dt>Speed</dt><dd className={speedNow(ship) < ship.speed ? 'bad-text' : ''} title={`Undamaged: ${ship.speed}`}>{speedNow(ship)}</dd></div>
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
                {net < ship.baseDefense[a] && <small className="bad-text">{net ? 'weakened' : 'deflectors down'}</small>}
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
                  {phone && Object.values(z.systems).some((s) => s.online) && <li className="online"><em>{Object.values(z.systems).filter((s) => s.online).length} ONLINE</em></li>}
                  {byName(z.systems).filter(([, s]) => !phone || !s.online).map(([sid, s]) => (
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
        <table className="cards">
          <thead><tr><th>Weapon</th><th>Arc</th><th>Dmg</th><th>Crit</th><th>Range</th><th>Qualities</th><th>Ammo</th><th>Status</th></tr></thead>
          <tbody>
            {byName(ship.weapons).map(([id, w]) => (
              <tr key={id} className={weaponReady(ship, id) ? '' : 'offline'}>
                <td>{w.name}</td><td data-label="Arc">{w.arc}</td><td data-label="Dmg">{w.damage}</td><td data-label="Crit">{w.crit}</td><td data-label="Range">{w.range}</td><td className="wide-cell">{w.qualities}</td>
                <td data-label="Ammo">{w.maxAmmo === null ? '—' : `${w.ammo} / ${w.maxAmmo}`}</td>
                <td><em className={weaponReady(ship, id) ? 'ok-text' : 'bad-text'}>{weaponReady(ship, id) ? 'READY' : !w.online || ship.zones[w.zone]?.integrity === 0 ? 'OFFLINE' : w.maxAmmo !== null && !w.ammo ? 'NO AMMO' : 'OFFLINE'}</em></td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Critical hits</h3>
        {ship.crits.length === 0 ? <p className="muted">No active critical hits.</p> : (
          <ul className="crits">{ship.crits.map((c, i) => <li key={i}><CritLine c={c} ship={ship} /></li>)}</ul>
        )}
      </section>

      <Hangar craft={craft} size={ship.hangar} isGM={isGM} who={who} />
      <section className="panel teams">
        <h2>Departments {ship.combat.active && <span className="round">Round {ship.combat.round}</span>}</h2>
        <div className="station-grid">
          {stations.map((st) => (
            <div key={st} className="station"><Fold title={STATION_LABEL[st]} note={teamNote(teams.filter((t) => t.d.station === st))}>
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
            </Fold></div>
          ))}
        </div>
      </section>

    </div>
  )
}
