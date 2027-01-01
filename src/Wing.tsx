import { useState } from 'react'
import type { Run } from './Encounter'
import { type Arc, type Craft, hasStats, type Member } from './model'
import { Portrait } from './Portrait'
import { DicePool } from './Rolls'
import { FireDialog, type Gun, type Target } from './ShipFire'
import * as act from './shipRoundActions'
import { hullLimit, shieldsNow, speedNow } from './rules/crits'
import { at, berthsOf } from './rules/hangar'
import { describe, type Die, parsePool } from './rules/roller'
import { FlyPanel } from './Flight'
import { angledNow } from './flightNow'
import { ARCS, reloading } from './rules/shipFire'
import type { ShipRound } from './rules/shipRound'
import { alike, craftGuns, craftState, flyingIn, inWing, type Wing, wingDice, wingKey } from './rules/wings'

type Fleet = Record<string, Craft>

// A player aboard, rolling their own dice. `flies` is for the one at the controls.
export interface Hands { who: string; flies: boolean; fires: boolean; gunnery: Die[]; piloting: Die[] }
// One of our wings, or a ship flying with us, on its turn.
export function WingPanel({ id, wing, round, craft, targets, can, hands, isGM, run }: { isGM: boolean; run: Run; hands?: Hands; id: string; wing: Wing; round: ShipRound; craft: Fleet; targets: Target[]; can: boolean }) {
  const [firing, setFiring] = useState<string | null>(null)
  const [oid, setOid] = useState('')
  const up = flyingIn(wing, craft), lead = craft[up[0]], dice = wingDice(wing, up.length), slot = wingKey(id), turn = round.turns[slot]
  const shot = !!hands && !!turn?.orders.some((o) => o.kind === 'action' && o.said === hands.who)
  const guns: Gun[] = lead ? craftGuns(lead.weapons).map((w, i) => {
    const key = `${slot}:${i}`
    return { ...w, id: key, why: shot ? 'You have already acted' : !hands && turn?.orders.some((o) => o.name === act.GAIN) ? 'Went for the advantage instead' : round.fired?.[key] === round.round ? 'Fired this round' : reloading(round.fired, key, round.round, w.qualities) ? 'Reloading' : '' }
  }) : []
  return (
    <section className="panel"><h2>{wing.name} <span className="muted">{wing.by ? `flown by ${wing.by}` : 'flown by the GM'}</span></h2>
      {wing.craft.map((c) => craft[c] && <div key={c} className={`item with-face ${up.includes(c) ? '' : 'offline'}`}><Portrait name={craft[c].name} art={craft[c].art} /><b>{craft[c].name}</b> <span className={up.includes(c) ? 'muted' : 'bad-text'}>{craftState(craft[c])}</span></div>)}
      {turn?.orders.map((o) => <div key={o.id} className="item"><b>{o.name}</b> <small className="muted">{o.result}</small></div>)}
      <p><DicePool dice={hands?.gunnery ?? dice} /> <small className="muted">{wing.craft.length > 1 && 'They attack together, with fewer yellow dice as ships are lost.'}</small></p>
      {!guns.length && <p className="muted">No weapons listed. The GM can add them on the Bridge page, under Details and Edit.</p>}
      {guns.map((g) => <div key={g.id} className={`order-row ${g.why ? 'offline' : ''}`}><div><b>{g.name}</b><small className="muted">{[g.why, g.arc, `damage ${g.damage}`, g.crit && `crit ${g.crit}`, g.range, g.qualities].filter(Boolean).join(' · ')}</small></div>
        {(hands ? hands.fires && can : can) && <button className="primary" disabled={!!g.why || !targets.length || !!turn?.done} onClick={() => setFiring(g.id)}>Fire</button>}</div>)}
      {can && !targets.length && <p className="muted">There's nothing to shoot at.</p>}
      {firing && lead && <FireDialog who={hands?.who ?? wing.name} dice={hands?.gunnery ?? dice} sil={lead.silhouette} round={round} from={slot} targets={targets} guns={[...guns.filter((g) => g.id === firing), ...guns.filter((g) => g.id !== firing)]}
        onRoll={(g, t, r) => { const o = act.newId(); setOid(o); return act.wingFired(slot, wing.name, { id: o, kind: 'action', name: `${g.name} at ${t.name}`, said: hands?.who ?? '', result: `${r.succeeded ? 'Success' : 'Failure'}: ${describe(r)}`, gun: g.id }) }}
        onHit={(g, t, shot) => act.landHit(oid + act.newId(), `${wing.name}, ${g.name} hits ${t.name}`, t.id, shot)} onClose={() => setFiring(null)} />}
      {lead && <FlyPanel k={slot} who={wing.name} sil={lead.silhouette} top={speedNow(lead)} handling={lead.handling} pilot={hands?.who} dice={hands?.piloting ?? dice} craft={up} defense={angledNow(round, slot, Object.fromEntries(ARCS.map((a) => [a, shieldsNow(lead, lead.defense?.[a] ?? 0, a)])) as Record<Arc, number>)}
        rivals={targets.map((t) => ({ key: t.id, name: t.name, sil: t.sil, top: round.foes[t.id]?.speed ?? 3 }))} round={round} can={can && !turn?.done && (!hands || hands.flies)} isGM={isGM} run={run} />}
    </section>
  )
}

// Ships in formation that aren't in the fight yet.
export function AddWing({ round, craft, members, run }: { round: ShipRound; craft: Fleet; members: Record<string, Member>; run: Run }) {
  const out = at(craft, 'formation').filter(([id]) => !inWing(round, id)), bare = out.filter(([, c]) => !hasStats(c))
  const groups = alike(out.filter(([, c]) => hasStats(c) && c.hullTrauma <= hullLimit(c)))
  if (!out.length) return null
  return <div className="add-wing"><h3>Ships in formation</h3>
    {groups.map((g) => <WingForm key={g.map(([id]) => id).join()} group={g} round={round} members={members} run={run} />)}
    {bare.length > 0 && <p className="muted small">{bare.map(([, c]) => c.name).join(', ')}: needs stats first. Add them on the Bridge page.</p>}</div>
}
function WingForm({ group, round, members, run }: { group: [string, Craft][]; round: ShipRound; members: Record<string, Member>; run: Run }) {
  const [on, setOn] = useState(group.map(([id]) => id))
  const [typed, setTyped] = useState<string | null>(null)
  const [by, setBy] = useState(''), [agility, setAgility] = useState(3), [gunners, setGunners] = useState('yyg'), [s, setS] = useState(1), [a, setA] = useState(0)
  const [wait, setWait] = useState<boolean | null>(null)
  const picked = group.filter(([id]) => on.includes(id)), many = picked.length > 1
  const name = typed ?? (many ? `${picked[0][1].name.replace(/\s*\(.*\)/, '')} wing` : picked[0]?.[1].name ?? '')
  const later = wait ?? on.some((id) => round.launched?.[id] === round.round)
  const wing: Wing = { name: name.trim(), craft: on, by, agility, gunners, from: round.round + (later ? 1 : 0) }
  return <details className="item"><summary><b>{group.length > 1 ? `${group.length} × ${group[0][1].type || group[0][1].name}` : group[0][1].name}</b></summary>
    {group.length > 1 && <div className="targets">{group.map(([id, c]) => <button key={id} aria-pressed={on.includes(id)} onClick={() => setOn(on.includes(id) ? on.filter((x) => x !== id) : [...on, id])}>{c.name}</button>)}</div>}
    <label>Name <input value={name} maxLength={80} onChange={(e) => setTyped(e.target.value)} /></label>
    <label>Flown by <select value={by} onChange={(e) => setBy(e.target.value)}><option value="">The GM</option>{Object.values(members).filter((m) => m.role === 'player').map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}</select></label>
    <div className="row wrap">{many ? <label>Pilots' Agility <input type="number" min={1} max={6} value={agility} onChange={(e) => setAgility(Math.max(1, Math.trunc(+e.target.value)))} /></label> : <label>Gunners' dice <input value={gunners} size={6} onChange={(e) => setGunners(e.target.value)} /></label>}<DicePool dice={wingDice(wing, on.length)} /></div>
    <div className="row wrap"><label>Successes <input type="number" min={0} value={s} onChange={(e) => setS(Math.trunc(+e.target.value))} /></label><label>Advantage <input type="number" value={a} onChange={(e) => setA(Math.trunc(+e.target.value))} /></label></div>
    <label className="toggle"><input type="checkbox" checked={later} onChange={(e) => setWait(e.target.checked)} /> Acts from next round</label>
    <button className="primary" disabled={!on.length || !wing.name || (!many && !parsePool(gunners).length)} onClick={() => run(act.addWing(wing, { s, a }))}>{many ? 'Add as one wing' : 'Add to the fight'}</button></details>
}

// An officer's order to launch something from the hangar. The GM's app does the launching.
export function Launch({ craft, waiting, onLaunch }: { craft: Fleet; waiting: string[]; onLaunch: (id: string, name: string) => void }) {
  const ready = at(craft, 'hangar').filter(([id, c]) => berthsOf(c) > 0 && !waiting.includes(id))
  if (!ready.length) return null
  return <details><summary>Launch a ship ({ready.length} in the hangar)</summary><div className="row wrap">{ready.map(([id, c]) => <button key={id} onClick={() => onLaunch(id, c.name)}>Launch {c.name}</button>)}</div><p className="muted small">Uses one order. It joins the turn order next round.</p></details>
}
