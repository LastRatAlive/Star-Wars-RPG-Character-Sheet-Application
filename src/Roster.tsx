import { useMemo, useState } from 'react'
import * as act from './actions'
import type { Bio, CrewMember, Department, DutyStatus } from './model'
import type { Npc } from './rules/npc'
import { Fold } from './Fold'

const STATUSES: DutyStatus[] = ['ACTIVE / ON DUTY', 'WOUNDED', 'KIA', 'SWAPPED']

// Everyone aboard, grouped by team. Players read it; only the GM changes Duty Status.
export function Roster({ crew, departments, isGM, who, npcs, bios, onStatblock }: {
  crew: Record<string, CrewMember>; departments: Record<string, Department>; isGM: boolean; who: string
  npcs: Record<string, Npc>; bios: Record<string, Bio>; onStatblock: (c: CrewMember) => void
}) {
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const groups = useMemo(() => {
    const f = filter.toLowerCase()
    const out: Record<string, CrewMember[]> = {}
    for (const c of Object.values(crew)) {
      if (f && !`${c.name} ${c.role} ${c.serviceId} ${c.dutyStatus}`.toLowerCase().includes(f)) continue
      ;(out[c.team ? departments[c.team]?.name ?? c.team : 'Officers'] ??= []).push(c)
    }
    for (const list of Object.values(out)) list.sort((a, b) => a.serviceId.localeCompare(b.serviceId))
    return Object.entries(out).sort(([a], [b]) => (a === 'Officers' ? -1 : b === 'Officers' ? 1 : a.localeCompare(b)))
  }, [crew, departments, filter])

  const have = new Set(Object.values(npcs).map((n) => n.crewId))
  // Player characters are on the roster too, but they already have full sheets.
  const isPlayer = (c: CrewMember) => Object.values(bios).some((b) => c.name.includes(b.name))

  return (
    <div className="board">
      <section className="panel roster">
        <h2>Crew roster <input placeholder="Search name, role or status" value={filter} onChange={(e) => setFilter(e.target.value)} /></h2>
        {error && <p className="bad-text">{error}</p>}
        {groups.length === 0 && <p className="muted">Nobody matches that search.</p>}
        {groups.map(([name, list]) => (
          <Fold key={name} title={name} open={!!filter} note={`${list.filter((c) => c.dutyStatus === 'ACTIVE / ON DUTY').length} of ${list.length} on duty`}>
            <table className="crew">
              <tbody>
                {list.map((c) => (
                  <tr key={c.serviceId} className={c.dutyStatus === 'ACTIVE / ON DUTY' ? '' : 'offline'}>
                    <td className="muted">{c.serviceId}</td><td>{c.name}</td><td className="muted">{c.role}{c.note && <small>{c.note}</small>}</td><td>{c.station}</td>
                    <td>{isGM
                      ? <select value={STATUSES.includes(c.dutyStatus) ? c.dutyStatus : 'ACTIVE / ON DUTY'} onChange={(e) => act.setDuty(who, c.serviceId, c.name, e.target.value).catch((x) => setError(x.message))}>
                          {STATUSES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      : <em className={c.dutyStatus === 'ACTIVE / ON DUTY' ? 'ok-text' : 'bad-text'}>{c.dutyStatus}</em>}</td>
                    {isGM && <td>{!isPlayer(c) && <button onClick={() => onStatblock(c)}>{have.has(c.serviceId) ? 'Open statblock' : 'Give a statblock'}</button>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Fold>
        ))}
      </section>
    </div>
  )
}
