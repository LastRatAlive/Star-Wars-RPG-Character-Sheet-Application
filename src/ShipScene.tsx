import { useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { at } from './campaign'
import { useCollection } from './data'
import type { Run } from './Encounter'
import type { Score } from './rules/encounter'
import type { Ready } from './rules/scenes'
import { type EnemyShip, mended, shipState } from './rules/shipFire'
import { prepareShip } from './sceneActions'
import { newId } from './shipRoundActions'

const useYard = () => useCollection<EnemyShip>(at('gm/shipyard/list'))
const byName = ([, a]: [string, { name: string }], [, b]: [string, { name: string }]) => a.name.localeCompare(b.name)
const damaged = (e: EnemyShip) => e.hullTrauma > 0 || e.systemStrain > 0 || e.crits.length > 0

// Enemy ships lined up for a battle in this scene. Players never see these.
export function PrepareShips({ id, ships, run }: { id: string; ships: Record<string, Ready>; run: Run }) {
  const loaded = useYard(), yard = loaded ?? {}
  return (
    <section className="panel"><h2>Enemy ships</h2>
      <p className="muted small">For a ship battle here. Players see these only once it starts.</p>
      {Object.entries(ships).sort(byName).map(([k, r]) => <div key={k} className="row wrap item foe-row">
        <label><span className="muted small">Players will see</span> <input key={r.name} maxLength={80} defaultValue={r.name} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== r.name) run(prepareShip(id, k, { ...r, name })); else e.target.value = r.name }} /></label>
        <span className={!loaded || yard[r.ship] ? 'muted' : 'bad-text'}>{!loaded ? '' : !yard[r.ship] ? 'No longer on your Ships page' : `${yard[r.ship].name !== r.name ? `${yard[r.ship].name} · ` : ''}${shipState(yard[r.ship])}`}</span>
        <button onClick={() => run(prepareShip(id, k, null))}>Remove</button></div>)}
      <label className="row">Add <select value="" onChange={(e) => { const s = e.target.value; if (s) run(prepareShip(id, newId(), { ship: s, name: yard[s].name })) }}><option value="">A ship from your list…</option>
        {Object.entries(yard).sort(byName).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>
    </section>
  )
}

// The ships lined up, each with its initiative, and repairs for any still damaged from before.
export function StartBattle({ ships, onGo, onClose }: { ships: Record<string, Ready>; onGo: (foes: { ship: EnemyShip; init: Score }[]) => void; onClose: () => void }) {
  const yard = useYard()
  const [out, setOut] = useState<string[]>([]), [keep, setKeep] = useState<string[]>([]), [inits, setInits] = useState<Record<string, Score>>({})
  const flip = (list: string[], set: (l: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const list = Object.entries(ships).filter(([, r]) => yard?.[r.ship]).sort(byName), initOf = (k: string) => inits[k] ?? { s: 1, a: 0 }
  const set = (k: string, to: Partial<Score>) => setInits({ ...inits, [k]: { ...initOf(k), ...to } })
  const go = () => { onClose(); onGo(list.filter(([k]) => !out.includes(k)).map(([k, r]) => { const e = yard![r.ship]
    return { ship: { ...(keep.includes(k) ? e : mended(e)), name: r.name, listed: { id: r.ship, name: e.name } }, init: initOf(k) } })) }
  return (
    <BottomSheet title="Start ship battle" onClose={onClose} footer={<button className="primary" disabled={!yard} onClick={go}>Start</button>}>
      <p className="muted">Untick any ship that isn't here yet. Set what each rolled for initiative.</p>
      {list.map(([k, r]) => { const e = yard![r.ship]; return <div key={k} className="row wrap item heal-first">
        <label><input type="checkbox" checked={!out.includes(k)} onChange={() => flip(out, setOut, k)} /> {r.name}</label>
        {!out.includes(k) && <span className="row wrap tight"><label>Successes <input type="number" min={0} value={initOf(k).s} onChange={(x) => set(k, { s: Math.max(0, Math.trunc(+x.target.value)) })} /></label><label>Advantage <input type="number" value={initOf(k).a} onChange={(x) => set(k, { a: Math.trunc(+x.target.value) })} /></label></span>}
        {damaged(e) && !out.includes(k) && <label className="hurt-now"><small className="muted">{shipState(e)}</small> <input type="checkbox" checked={!keep.includes(k)} onChange={() => flip(keep, setKeep, k)} /> Repair</label>}</div> })}
    </BottomSheet>
  )
}
