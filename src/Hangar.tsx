import { useState } from 'react'
import { at as path } from './campaign'
import { useCollection } from './data'
import * as act from './actions'
import { Bar } from './Bar'
import { BottomSheet } from './BottomSheet'
import { CritLine } from './Crits'
import { type Craft, hasStats } from './model'
import { Portrait } from './Portrait'
import { hullLimit, shieldsNow, speedNow, strainLimit } from './rules/crits'
import { ARCS, type EnemyShip, gunLines } from './rules/shipFire'
import { at, berthsForSize, berthsOf, berthsUsed, HANGAR_SIZE, lost, noDock, type Place, PLACES, placeOf } from './rules/hangar'

type Fleet = Record<string, Craft>
type Run = (p: Promise<unknown>) => void
const berths = (n: number) => `${n} ${n === 1 ? 'berth' : 'berths'}`

export function Hangar({ craft, size = HANGAR_SIZE, isGM, who }: { craft: Fleet; size?: number; isGM: boolean; who: string }) {
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const inside = at(craft, 'hangar'), out = at(craft, 'formation'), away = at(craft, 'away'), gone = lost(craft), used = berthsUsed(craft)
  const move = (id: string, place: Place) => run(act.moveCraft(who, id, place, Object.keys(craft)))
  const face = (id: string, c: Craft) => (isGM || c.art) && <Portrait name={c.name} art={c.art} onChange={isGM ? (art) => act.setCraftArt(id, art) : undefined} note="Everyone in the campaign can see it." />
  const dock = (id: string) => { const no = noDock(craft, id, size); return <button disabled={!!no} title={no} onClick={() => move(id, 'hangar')}>Dock</button> }
  const rows = (title: string, list: [string, Craft][]) => list.length > 0 && <><h3>{title}</h3>
    {list.map(([id, c]) => <div key={id} className="row item"><span className="with-face">{face(id, c)}<span>{c.name}<small className="muted">{[c.type, c.pilot, c.notes].filter(Boolean).join(' · ')}</small></span></span><button onClick={() => setOpen(id)}>Details</button></div>)}</>
  return (
    <section className="panel craft">
      <h2>Hangar bay <span className={used > size ? 'bad-text' : 'round'}>{used} of {berths(size)}</span></h2>
      {error && <p className="bad-text" role="alert">{error}</p>}
      {used > size && <p className="warn-text small">There's more in here than fits.</p>}
      <div className="bays">
        {inside.map(([id, c]) => (
          <div key={id} className={`bay ${berthsOf(c) > 1 ? 'wide' : ''}`}>
            {face(id, c)}<b>{c.name}</b><small className="muted">{c.pilot}</small>
            {hasStats(c) && <><small>Hull {c.hullTrauma} / {hullLimit(c)}</small><Bar value={c.hullTrauma} max={hullLimit(c)} invert /></>}
            <span className="row tight">{isGM && <button className="primary" onClick={() => move(id, 'formation')}>Launch</button>}<button onClick={() => setOpen(id)}>Details</button></span>
          </div>))}
        {Array.from({ length: Math.max(0, size - used) }, (_, i) => <div key={i} className="bay free"><span className="muted">Free berth</span></div>)}
      </div>
      {isGM && <div className="row wrap"><span className="stepper">Berths <button aria-label="Fewer berths" disabled={size <= 1} onClick={() => run(act.setHangarSize(-1))}>−</button><b>{size}</b><button aria-label="More berths" onClick={() => run(act.setHangarSize(1))}>+</button></span><button onClick={() => setAdding(true)}>Add a ship…</button></div>}

      <h3>In formation</h3>
      {out.length === 0 && <p className="muted">Nothing is flying with the cruiser.</p>}
      <div className="craft-grid">
        {out.map(([id, c]) => (
          <div key={id} className="craft-card">
            <div className="vital-head"><span className="with-face">{face(id, c)}<span>{c.name}<small className="muted">{c.pilot}</small></span></span></div>
            <Stats c={c} />
            {isGM && c.visiting && <small className="warn-text">Leaves when the fight ends <button onClick={() => run(act.keepCraft(id))}>Keep it</button></small>}
            <span className="row tight">{isGM && berthsOf(c) > 0 && dock(id)}<button onClick={() => setOpen(id)}>Details</button></span>
            {isGM && berthsOf(c) > 0 && noDock(craft, id, size) && <small className="muted">{noDock(craft, id, size)}</small>}
          </div>))}
      </div>
      {rows('Away', away)}{rows('Destroyed', gone)}
      {open && craft[open] && <Details id={open} c={craft[open]} isGM={isGM} docking={noDock(craft, open, size)} run={run} error={error} onMove={(p) => move(open, p)} onClose={() => setOpen(null)} />}
      {adding && <BottomSheet title="Add a ship" onClose={() => setAdding(false)}><AddShip onSave={(c, place, art) => { run(act.addCraft(who, c, place, art)); setAdding(false) }} onCancel={() => setAdding(false)} /></BottomSheet>}
    </section>
  )
}

function Stats({ c }: { c: Craft }) {
  if (!hasStats(c)) return <small className="muted">No stats yet</small>
  return <>
    <div className="vital-head"><span>Hull</span><b>{c.hullTrauma} / {hullLimit(c)}</b></div>
    <Bar value={c.hullTrauma} max={hullLimit(c)} invert />
    <div className="vital-head"><span>Strain</span><b>{c.systemStrain} / {strainLimit(c)}</b></div>
    <Bar value={c.systemStrain} max={strainLimit(c)} invert />
    <small>Speed {speedNow(c)} · Handling {c.handling} · Armor {c.armor}{c.defense && ` · Defense ${ARCS.filter((a) => c.defense![a] !== undefined).map((a) => `${a} ${shieldsNow(c, c.defense![a]!, a)}`).join(', ')}`}</small>
    <small className="muted pre">{c.weapons}</small>
    {(c.crits ?? []).map((x, i) => <small key={i}><CritLine c={x} /></small>)}
  </>
}

function Details({ id, c, isGM, docking, run, error, onMove, onClose }: { id: string; c: Craft; isGM: boolean; docking: string; run: Run; error: string; onMove: (p: Place) => void; onClose: () => void }) {
  const [editing, setEditing] = useState(false)
  const [sure, setSure] = useState(false)
  const now = placeOf(c), takes = berthsOf(c)
  return <BottomSheet title={c.name} onClose={onClose}>
    {error && <p className="bad-text" role="alert">{error}</p>}
    {editing ? <ShipForm start={c} onSave={(x) => { run(act.editCraft(id, x)); setEditing(false) }} onCancel={() => setEditing(false)} /> : <>
      <p className="muted">{[c.type, c.pilot, c.destroyed ? 'Destroyed' : PLACES[now], takes ? `Takes ${berths(takes)}` : 'Too big for the hangar'].filter(Boolean).join(' · ')}</p>
      <div className="craft-card"><Stats c={c} /></div>
      {c.notes && <p className="pre">{c.notes}</p>}
      {isGM && <>
        {!c.destroyed && <div className="row wrap">{(Object.keys(PLACES) as Place[]).filter((p) => p !== now).map((p) => <button key={p} disabled={p === 'hangar' && !!docking} onClick={() => onMove(p)}>{p === 'hangar' ? 'Dock' : p === 'away' ? 'Send away' : now === 'hangar' ? 'Launch' : 'Bring into formation'}</button>)}
          {docking && now !== 'hangar' && <small className="muted">{docking}</small>}</div>}
        <div className="row wrap"><button onClick={() => setEditing(true)}>Edit</button>
          {sure ? <><span>Remove {c.name} for good?</span><button className="danger" onClick={() => { run(act.removeCraft(id)); onClose() }}>Remove</button><button onClick={() => setSure(false)}>Keep</button></> : <button onClick={() => setSure(true)}>Remove…</button>}</div>
      </>}</>}
  </BottomSheet>
}

type Form = act.CraftDetails
const BLANK: Form = { name: '', type: '', pilot: '', silhouette: 4, speed: 3, handling: 0, armor: 2, hullThreshold: 0, strainThreshold: 0, defense: null, weapons: '', notes: '', berths: 0 }
const WORDS = [['name', 'Name'], ['type', 'Type'], ['pilot', 'Pilot or captain'], ['weapons', 'Weapons'], ['notes', 'Notes (players see these)']] as const
const NUMBERS = [['silhouette', 'Silhouette'], ['speed', 'Speed'], ['handling', 'Handling'], ['armor', 'Armor'], ['hullThreshold', 'Hull threshold'], ['strainThreshold', 'Strain threshold']] as const

// Starting from one in the GM's ship list. Its notes stay behind, because players can see these ships.
const fromYard = (e: EnemyShip): Form => ({
  name: e.name, type: '', pilot: '', silhouette: e.silhouette, speed: e.speed, handling: e.handling, armor: e.armor, hullThreshold: e.hullThreshold, strainThreshold: e.strainThreshold,
  defense: e.defense, weapons: gunLines(e.weapons), notes: '', berths: berthsForSize(e.silhouette),
})
function AddShip({ onSave, onCancel }: { onSave: (c: Form, place: Place, art?: string) => void; onCancel: () => void }) {
  const yard = useCollection<EnemyShip>(path('gm/shipyard/list'))
  const [from, setFrom] = useState(''), [place, setPlace] = useState<Place>('formation'), e = yard?.[from]
  return <>
    <div className="form">
      <label>Start from <select value={from} onChange={(x) => setFrom(x.target.value)}><option value="">A blank ship</option>{Object.entries(yard ?? {}).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, y]) => <option key={id} value={id}>{y.name}</option>)}</select></label>
      <label>Where is it? <select value={place} onChange={(x) => setPlace(x.target.value as Place)}><option value="formation">{PLACES.formation}</option><option value="away">{PLACES.away}</option></select></label>
    </div>
    <ShipForm key={from} start={e ? fromYard(e) : BLANK} isNew onSave={(c) => onSave(c, place, e?.art)} onCancel={onCancel} />
  </>
}

function ShipForm({ start, isNew, onSave, onCancel }: { start: Form | Craft; isNew?: boolean; onSave: (c: Form) => void; onCancel: () => void }) {
  const [f, setF] = useState<Form>(() => ({ name: start.name, type: start.type, pilot: start.pilot, silhouette: start.silhouette, speed: start.speed, handling: start.handling, armor: start.armor, hullThreshold: start.hullThreshold,
    strainThreshold: start.strainThreshold, defense: start.defense, weapons: start.weapons, notes: start.notes, berths: 'hullTrauma' in start ? berthsOf(start) : start.berths }))
  const shield: NonNullable<Craft['defense']> = f.defense ?? { fore: 0, aft: 0 }
  return <div className="form">
    {WORDS.map(([k, l]) => <label key={k} className={k === 'weapons' || k === 'notes' ? 'full' : ''}>{l}{k === 'weapons' && ', one to a line: name; damage; critical; arc; range; qualities'} {k === 'weapons' ? <textarea rows={3} placeholder={k === 'weapons' ? 'Laser cannons; 6; 3; All; Close; Linked 1' : undefined} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /> : <input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}</label>)}
    {NUMBERS.map(([k, l]) => <label key={k}>{l} <input type="number" min={k === 'handling' ? undefined : 0} value={f[k]} onChange={(e) => setF({ ...f, [k]: Math.trunc(+e.target.value) })} /></label>)}
    {ARCS.map((a) => <label key={a}>Defense, {a} <input type="number" min={0} value={shield[a] ?? 0} onChange={(e) => { const d = { ...shield, [a]: Math.trunc(+e.target.value) }; setF({ ...f, defense: ARCS.some((x) => d[x]) || start.defense ? d : null }) }} /></label>)}
    <label className="full">Hangar space <select value={f.berths} onChange={(e) => setF({ ...f, berths: +e.target.value })}><option value={0}>Too big for the hangar</option>{[...new Set([1, 2, 3, 4, f.berths])].filter(Boolean).sort((a, b) => a - b).map((n) => <option key={n} value={n}>{berths(n)}</option>)}</select></label>
    {isNew && <p className="muted small full">Everyone can see ships you add here. Leave the hull threshold at 0 if you don't have its stats yet.</p>}
    <span className="row full"><button className="primary" disabled={!f.name.trim()} onClick={() => onSave({ ...f, name: f.name.trim() })}>{isNew ? 'Add it' : 'Save'}</button><button onClick={onCancel}>Cancel</button></span>
  </div>
}
