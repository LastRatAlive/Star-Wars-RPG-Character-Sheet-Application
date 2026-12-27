import { useMemo, useState } from 'react'
import * as act from './actions'
import type { CrewMember, Department, DutyStatus } from './model'

const STATUSES: DutyStatus[] = ['ACTIVE / ON DUTY', 'WOUNDED', 'KIA', 'SWAPPED']

// Everyone aboard, grouped by team. Players read it; only the GM changes Duty Status.
export function Roster({ crew, departments, isGM, who }: {
  crew: Record<string, CrewMember>; departments: Record<string, Department>; isGM: boolean; who: string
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

  return (
    <div className="board">
      <section className="panel roster">
        <h2>Crew roster <input placeholder="Search name, role or status" value={filter} onChange={(e) => setFilter(e.target.value)} /></h2>
        {error && <p className="bad-text">{error}</p>}
        {groups.map(([name, list]) => (
          <div key={name}>
            <h3>{name}</h3>
            <table>
              <tbody>
                {list.map((c) => (
                  <tr key={c.serviceId} className={c.dutyStatus === 'ACTIVE / ON DUTY' ? '' : 'offline'}>
                    <td className="muted">{c.serviceId}</td><td>{c.name}</td><td className="muted">{c.role}</td><td>{c.station}</td>
                    <td>{isGM
                      ? <select value={STATUSES.includes(c.dutyStatus) ? c.dutyStatus : 'ACTIVE / ON DUTY'} onChange={(e) => act.setDuty(who, c.serviceId, c.name, e.target.value).catch((x) => setError(x.message))}>
                          {STATUSES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      : <em className={c.dutyStatus === 'ACTIVE / ON DUTY' ? 'ok-text' : 'bad-text'}>{c.dutyStatus}</em>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
    </div>
  )
}
