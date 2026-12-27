import { useState } from 'react'
import * as act from './actions'
import type { Captive, Logistics as L } from './model'
import { playSound } from './sound'
import { cargoUsed, jumpsLeft, uncounted, type CargoItem } from './rules/logistics'

export function Logistics({ logistics, cargo, captives, isGM, who }: {
  logistics: L | null | undefined; cargo: Record<string, CargoItem>; captives: Record<string, Captive>; isGM: boolean; who: string
}) {
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  if (!logistics) return <p className="loading">{logistics === null ? 'No logistics data yet.' : 'Loading logistics…'}</p>

  const items = Object.entries(cargo).sort(([, a], [, b]) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
  const used = cargoUsed(items.map(([, c]) => c))
  const groups = Object.entries(captives).filter(([, c]) => c.kind === 'group')
  const people = Object.entries(captives).filter(([, c]) => c.kind === 'person')

  return (
    <div className="board">
      {error && <div className="panel error-bar">{error}</div>}
      <section className="panel log-fuel">
        <h2>Hypermatter fuel</h2>
        <div className="vital-head"><span>{logistics.fuel}%</span><b>{jumpsLeft(logistics.fuel, logistics.fuelPerJump)} jumps left</b></div>
        <div className="bar"><div className={`bar-fill ${logistics.fuel > 40 ? 'ok' : logistics.fuel > 15 ? 'warn' : 'bad'}`} style={{ width: `${logistics.fuel}%` }} /></div>
        <small className="muted">{logistics.fuelPerJump}% per jump. {logistics.fuelNote}</small>
        {isGM && <div className="row">
          <button className="primary" onClick={() => run(act.hyperspaceJump(who).then(() => playSound('hyperspace')))}>Jump to lightspeed</button>
          <button onClick={() => run(act.setFuel(who, 100))}>Refuel to 100%</button>
        </div>}
      </section>

      <section className="panel log-supplies">
        <h2>Supplies</h2>
        {logistics.supplies.map((s, i) => (
          <div key={s.name} className="vital">
            <div className="vital-head"><span>{s.name}</span><b>{s.stock} / {s.capacity} {s.unit}</b></div>
            <div className="bar"><div className={`bar-fill ${s.stock / s.capacity > 0.4 ? 'ok' : s.stock / s.capacity > 0.15 ? 'warn' : 'bad'}`} style={{ width: `${(s.stock / s.capacity) * 100}%` }} /></div>
            <small className="muted">{s.note}</small>
            {isGM && <div className="row tight">
              <button onClick={() => run(act.adjustSupply(i, -1))}>−1 day</button><button onClick={() => run(act.adjustSupply(i, -7))}>−7</button>
              <button onClick={() => run(act.adjustSupply(i, s.capacity))}>Restock</button>
            </div>}
          </div>
        ))}
        <h3>Hardpoints</h3>
        <p>{logistics.hardpoints.installed.length} of {logistics.hardpoints.max} used{logistics.hardpoints.installed.length === 0 && ': all slots free for a shipyard refit.'}</p>
        {logistics.hardpoints.installed.map((h) => <p key={h.name}>{h.name} ({h.hp} HP) <span className="muted">{h.note}</span></p>)}
      </section>

      <section className="panel log-cargo">
        <h2>Cargo hold <span>{used} / {logistics.cargoCapacity} encumbrance{uncounted(items.map(([, c]) => c)) > 0 && ` · ${uncounted(items.map(([, c]) => c))} not yet counted`}</span></h2>
        <div className="bar"><div className="bar-fill ok" style={{ width: `${Math.min(100, (used / logistics.cargoCapacity) * 100)}%` }} /></div>
        <table className="cards">
          <thead><tr><th>Item</th><th>Category</th><th>Bay</th><th>Qty</th><th>Enc</th><th>Origin</th>{isGM && <th></th>}</tr></thead>
          <tbody>
            {items.map(([id, c]) => (
              <tr key={id}>
                <td>{c.name}<small className="muted">{c.note}</small></td><td data-label="Type">{c.category}</td><td data-label="Bay">{c.bay}</td>
                <td data-label="Qty">{c.quantity ?? 'TBD'}</td><td data-label="Enc">{c.encumbrance ?? 'TBD'}</td><td className="muted" data-label="From">{c.origin}</td>
                {isGM && <td><CargoEdit id={id} item={c} run={run} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
        {isGM && <NewCargo run={run} />}
      </section>

      <section className="panel log-brig">
        <h2>Brig & passengers</h2>
        <table className="cards">
          <thead><tr><th>Group</th><th>Total</th><th>Aboard</th><th>Elsewhere</th><th>Status</th></tr></thead>
          <tbody>
            {groups.map(([id, g]) => (
              <tr key={id}>
                <td>{g.name}<small className="muted">{g.note}</small></td><td data-label="Total">{g.total}</td>
                <td data-label="Aboard">{isGM ? <span className="row tight">
                  <button onClick={() => run(act.saveCaptive(id, { ...g, aboard: Math.max(0, (g.aboard ?? 0) - 1) }))}>−</button>{g.aboard}
                  <button onClick={() => run(act.saveCaptive(id, { ...g, aboard: (g.aboard ?? 0) + 1 }))}>+</button></span> : g.aboard}</td>
                <td data-label="Elsewhere">{g.elsewhere}{g.elsewhereWith && ` (${g.elsewhereWith})`}</td><td>{g.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Named individuals</h3>
        <table className="cards">
          <tbody>
            {people.map(([id, p]) => (
              <tr key={id}><td><b>{p.name}</b><small className="muted">{p.note}</small></td><td>{p.group}</td><td>{p.location}</td><td>{p.status}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

function CargoEdit({ id, item, run }: { id: string; item: CargoItem; run: (p: Promise<unknown>) => void }) {
  const [open, setOpen] = useState(false)
  const [qty, setQty] = useState(item.quantity ?? 0)
  const [enc, setEnc] = useState(item.encumbrance ?? 0)
  if (!open) return <button onClick={() => setOpen(true)}>Edit</button>
  return (
    <span className="row tight">
      <input type="number" value={qty} title="Quantity" onChange={(e) => setQty(+e.target.value)} />
      <input type="number" value={enc} title="Encumbrance" onChange={(e) => setEnc(+e.target.value)} />
      <button onClick={() => { run(act.saveCargo(id, { ...item, quantity: qty, encumbrance: enc })); setOpen(false) }}>Save</button>
      <button className="danger" onClick={() => { run(act.removeCargo(id)); setOpen(false) }}>Remove</button>
    </span>
  )
}

function NewCargo({ run }: { run: (p: Promise<unknown>) => void }) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState('Recovered Cargo')
  const [enc, setEnc] = useState(0)
  return (
    <div className="row wrap">
      <input placeholder="New cargo item" value={name} onChange={(e) => setName(e.target.value)} />
      <input placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} />
      <input type="number" value={enc} title="Encumbrance" onChange={(e) => setEnc(+e.target.value)} />
      <button disabled={!name} onClick={() => {
        const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)
        run(act.saveCargo(id, { name, category, bay: 'TBD', quantity: 1, encumbrance: enc, origin: '', note: '' }))
        setName('')
      }}>Add</button>
    </div>
  )
}
