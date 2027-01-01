import { useEffect, useRef, useState } from 'react'
import { at } from './campaign'
import { useCollection } from './data'
import type { Member } from './model'
import { Portrait } from './Portrait'
import { DicePool } from './Rolls'
import { hullLimit, speedNow, strainLimit } from './rules/crits'
import { parsePool } from './rules/roller'
import { ARCS, blankShip, copyShip, type EnemyShip, isDown, mended, shipState } from './rules/shipFire'
import type { ShipRound } from './rules/shipRound'
import { EnemyForm, SendShip } from './ShipFire'
import * as act from './shipRoundActions'
import { usePhone } from './usePhone'

type Editing = { id: string; ship: EnemyShip; isNew: boolean }

// The GM's own list of ships, to build and look after between fights. Players can't load it.
export function Ships({ solo, round, members, onFight }: { solo: boolean; round: ShipRound | null; members: Record<string, Member>; onFight: () => void }) {
  const yard = useCollection<EnemyShip>(at('gm/shipyard/list'))
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  // As with NPCs, a phone shows the list or the ship, and going back keeps your place in the list.
  const phone = usePhone(), reading = !!(editing || (open && yard?.[open])), scrolled = useRef(0)
  useEffect(() => { if (phone) window.scrollTo(0, reading ? 0 : scrolled.current) }, [phone, reading])
  if (!yard) return <p className="loading">Loading ships…</p>

  const list = Object.entries(yard).filter(([, e]) => `${e.name} ${e.notes}`.toLowerCase().includes(filter.toLowerCase())).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const shown = open ? yard[open] : undefined
  const show = (id: string | null) => { if (phone && id) scrolled.current = window.scrollY; setOpen(id); setEditing(null) }
  const start = (ship: EnemyShip) => { if (phone && !reading) scrolled.current = window.scrollY; setEditing({ id: act.newId(), ship, isNew: true }) }
  const save = ({ id, isNew }: Editing, e: EnemyShip) => run((isNew ? act.addToShipyard(id, e) : act.changeListed(id, (now) => ({ ...e, art: now.art ?? '', hullTrauma: now.hullTrauma, systemStrain: now.systemStrain, crits: now.crits }))).then(() => { setOpen(id); setEditing(null) }))
  return (
    <div className="sheet npcs">
      {error && <div className="panel error-bar">{error}</div>}
      <div className="sheet-cols">
        {(!phone || !reading) && <section className="panel">
          <h2>Ships <button className="primary" onClick={() => start(blankShip(''))}>New ship</button></h2>
          <p className="muted small">Only you can see this list.</p>
          <input className="wide-input" aria-label="Search ships" placeholder="Search name or notes" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {!list.length && <p className="muted">No ships found.</p>}
          {list.map(([id, e]) => (
            <button key={id} className={`npc-row ${open === id && !editing ? 'active' : ''}`} onClick={() => show(id)}>
              <span className="with-face">{e.art && <Portrait size="tiny" name={e.name} art={e.art} />}<span>{e.name} <small className="muted inline">silhouette {e.silhouette}</small></span></span>
              <small className={isDown(e) ? 'bad-text' : 'muted inline'}>{shipState(e)}</small>
            </button>))}
        </section>}
        {(!phone || reading) && <div className="sheet-right">
          {phone && !editing && <button className="back" onClick={() => show(null)}>‹ All ships</button>}
          {editing ? <section className="panel"><h2>{editing.isNew ? 'New ship or squadron' : `Edit ${editing.ship.name}`}</h2>
              <EnemyForm key={editing.id} first={editing.ship} label="Save" onSave={(e) => save(editing, e)} onCancel={() => setEditing(null)} /></section>
            : shown && open ? <ShipCard solo={solo} key={open} id={open} e={shown} round={round} members={members} run={run} onFight={onFight}
                onEdit={() => setEditing({ id: open, ship: shown, isNew: false })} onCopy={() => start(copyShip(shown))} onDelete={() => run(act.removeListed(open).then(() => show(null)))} />
            : <section className="panel"><p className="muted">Choose a ship, or build a new one.</p></section>}
        </div>}
      </div>
    </div>
  )
}

function ShipCard({ solo, id, e, round, members, run, onFight, onEdit, onCopy, onDelete }: {
  solo: boolean; id: string; e: EnemyShip; round: ShipRound | null; members: Record<string, Member>; run: (p: Promise<unknown>) => void; onFight: () => void; onEdit: () => void; onCopy: () => void; onDelete: () => void
}) {
  const [sure, setSure] = useState(false)
  const [sent, setSent] = useState('')
  const change = (fn: (x: EnemyShip) => EnemyShip) => run(act.changeListed(id, fn))
  const meter = (label: string, k: 'hullTrauma' | 'systemStrain', max: number) => <span className="stepper">{label} <button aria-label={`${label} down`} disabled={!e[k]} onClick={() => change((x) => ({ ...x, [k]: Math.max(0, x[k] - 1) }))}>−</button><b>{e[k]}/{max}</b><button aria-label={`${label} up`} onClick={() => change((x) => ({ ...x, [k]: x[k] + 1 }))}>+</button></span>
  return <>
    <section className="panel">
      <div className="npc-head"><Portrait name={e.name} art={e.art} onChange={(art) => act.changeListed(id, (x) => ({ ...x, art }))} note="Players see it once the ship is in a fight under its own name." />
        <h2>{e.name} <span className="muted">{shipState(e)}</span></h2></div>
      <div className="row wrap">{meter('Hull', 'hullTrauma', e.count > 1 ? e.count * e.hullThreshold : hullLimit(e))}{meter('Strain', 'systemStrain', strainLimit(e))}
        <button disabled={!e.hullTrauma && !e.systemStrain && !e.crits.length} onClick={() => change(mended)}>Repair everything</button></div>
      <p className="muted">Armor {e.armor} · silhouette {e.silhouette} · speed {speedNow(e)} · handling {e.handling} · defense {ARCS.map((a) => `${a} ${e.defense[a]}`).join(', ')}{e.count > 1 && ` · ${e.count} craft, ${e.hullThreshold} hull each`}</p>
      {e.crits.map((c, i) => <div key={i} className="row item"><span><b>{c.name}</b> {c.effect}</span><button onClick={() => change((x) => ({ ...x, crits: x.crits.filter((_, n) => n !== i) }))}>Repaired</button></div>)}
      <h3>Weapons</h3>
      <p>Gunners roll <DicePool dice={parsePool(e.gunners)} /></p>
      {!e.weapons.length && <p className="muted">No weapons listed.</p>}
      {e.weapons.map((g, i) => <div key={i} className="item"><b>{g.name}</b> <small className="muted">{[g.arc, `damage ${g.damage}`, g.crit && `crit ${g.crit}`, g.range, g.qualities, g.ammo !== undefined && `${g.ammo} shots`].filter(Boolean).join(' · ')}</small></div>)}
      {e.notes && <><h3>Notes</h3><p className="pre">{e.notes}</p></>}
      <div className="row wrap"><button onClick={onEdit}>Edit</button><button onClick={onCopy}>Copy</button>
        {sure ? <><span>Delete {e.name} for good?</span><button className="danger" onClick={onDelete}>Delete</button><button onClick={() => setSure(false)}>Keep</button></> : <button onClick={() => setSure(true)}>Delete…</button>}</div>
    </section>
    <section className="panel"><h2>Send to the fight</h2>
      {round ? <><SendShip solo={solo} ship={e} listed={{ id, name: e.name }} round={round} members={members} run={run} onSent={setSent} />
          {sent && <p className="row wrap" role="status"><span className="ok-text">{sent} is in the turn order.</span><button onClick={onFight}>Go to the fight</button></p>}
          <p className="muted small">The fight uses its own copy, so changes here don't reach a ship that's already in it.</p></>
        : <p className="row wrap"><span className="muted">There's no ship battle on. Start one from a scene, where you can also line this ship up beforehand.</span><button onClick={onFight}>Go to Scenes</button></p>}
    </section>
  </>
}
