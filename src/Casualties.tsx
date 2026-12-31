import { useMemo, useState } from 'react'
import * as act from './actions'
import type { Run } from './Encounter'
import type { CrewMember, Department, Ship, ZoneId } from './model'
import { suggestCasualties } from './rules/casualties'

// After a zone is hit: the GM says how many are hurt, and this suggests who.
export function Casualties({ ship, zone, departments, crew, run, who }: { ship: Ship; zone: ZoneId; departments: Record<string, Department>; crew: Record<string, CrewMember>; run: Run; who: string }) {
  const [count, setCount] = useState(1)
  const [found, setFound] = useState<{ zone: ZoneId; list: CrewMember[] } | null>(null)
  const suggested = found?.zone === zone ? found.list : []
  const drop = (c: CrewMember) => setFound((f) => f && { ...f, list: f.list.filter((x) => x !== c) })
  // Mobile teams are hit where they are now, not where they're based.
  const whereNow = useMemo(() => (c: CrewMember) => {
    const d = c.team ? departments[c.team] : undefined
    return d?.mobile && d.currentZone ? d.currentZone : c.zone
  }, [departments])
  const contained = ship.power.spent.some((s) => s.action === 'emergencyContainment' && s.zone === zone)
  return (
    <div className="casualty-pick">
      <h3>Casualties in {ship.zones[zone].name}</h3>
      {contained && <p className="ok-text">Emergency Containment is on here: no breach casualties this round.</p>}
      <div className="row">
        <label>How many <input type="number" min={0} value={count} onChange={(e) => setCount(+e.target.value)} /></label>
        <button onClick={() => setFound({ zone, list: suggestCasualties(Object.values(crew).filter((c) => c.team), zone, count, whereNow) })}>Suggest who</button>
      </div>
      {suggested.length > 0 && (
        <ul className="casualties">
          {suggested.map((c) => (
            <li key={c.serviceId}>
              <span>{c.name} <small className="muted">{c.role} · {c.team && departments[c.team]?.name}</small></span>
              <button onClick={() => run(act.setDuty(who, c.serviceId, c.name, 'WOUNDED').then(() => drop(c)))}>Wounded</button>
              <button className="danger" onClick={() => run(act.setDuty(who, c.serviceId, c.name, 'KIA').then(() => drop(c)))}>KIA</button>
              <button onClick={() => drop(c)}>Skip</button>
            </li>
          ))}
        </ul>
      )}
      {suggested.length === 0 && count > 0 && <p className="muted">Suggestions come only from on-duty crew in this zone, including mobile teams sent here.</p>}
    </div>
  )
}
