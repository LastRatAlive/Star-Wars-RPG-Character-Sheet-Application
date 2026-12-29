import { useEffect, useState } from 'react'
import * as act from './actions'
import { byName } from './rules/order'
import { hasStats, type Arc, type Craft, type Crit, type Ship, type ZoneId } from './model'
import { type CritRow, type CritTables, critRow, critTotal, d100, type Injury, SEVERITY, toInjury, untreated } from './rules/crits'
import { CHARACTERISTICS } from './rules/character'
import { DicePool, useAnnounce } from './Rolls'
import type { Die } from './rules/roller'
import { loadCrits } from './useCharacters'
import { RulesText } from './Symbols'

type Run = (p: Promise<unknown>) => void

function useCrits() {
  const [tables, setTables] = useState<CritTables | null>(null)
  useEffect(() => { let live = true; loadCrits().then((t) => live && setTables(t), () => {}); return () => { live = false } }, [])
  return tables
}

const difficulty = (n: number) => <><DicePool dice={Array<Die>(n).fill('p')} /> {SEVERITY[n]}</>
const range = (r: CritRow) => (r.to >= 999 ? `${r.from}+` : `${r.from}–${r.to}`)
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`)

// Rolls on a table, or takes a result the group rolled with real dice.
function CritRoller({ rows, label, already, reduce = 0, reduceLabel = '', hint, onResult }: {
  rows: CritRow[]; label: string; already: number; reduce?: number; reduceLabel?: string; hint: string; onResult: (row: CritRow, total: number, how: string) => void
}) {
  const [extra, setExtra] = useState(0)
  const modifier = already * 10 - reduce + extra
  const parts = [already > 0 && `+${already * 10} for ${already} already suffered`, reduce > 0 && `−${reduce} for ${reduceLabel}`].filter(Boolean)
  const go = () => {
    const rolled = d100(), total = critTotal(rolled, modifier)
    setExtra(0)
    onResult(critRow(rows, total), total, modifier ? `${rolled} ${signed(modifier)} = ${total}` : `${total}`)
  }
  return (
    <div className="crit-roller">
      <div className="row wrap">
        <button className="primary" onClick={go}>{label}{modifier !== 0 && ` (${signed(modifier)})`}</button>
        <span className="stepper">Extra <button aria-label="Less extra" onClick={() => setExtra(extra - 10)}>−</button><b>{signed(extra)}</b><button aria-label="More extra" onClick={() => setExtra(extra + 10)}>+</button></span>
        <select aria-label="Pick a result instead" value="" onChange={(e) => { const r = rows[+e.target.value]; if (e.target.value) onResult(r, r.from, '') }}>
          <option value="">Or pick a result…</option>{rows.map((r, i) => <option key={r.from} value={i}>{range(r)} {r.name}</option>)}</select>
      </div>
      <p className="muted small">{parts.length > 0 && `Counts ${parts.join(' and ')}. `}{hint}</p>
    </div>
  )
}

// Critical injuries for a player character or an NPC. A secret one isn't shown to the table.
export function Injuries({ who, list, durable = 0, secret = false, run, onChange }: {
  who: string; list: Injury[]; durable?: number; secret?: boolean; run: Run; onChange: (fn: (list: Injury[]) => Injury[], strain?: number) => Promise<unknown>
}) {
  const tables = useCrits()
  const announce = useAnnounce()
  const [typed, setTyped] = useState('')
  return (
    <>
      <h3>Critical injuries</h3>
      {list.map((c, i) => (
        <div key={i} className={`injury ${c.healed ? 'muted' : ''}`}>
          <div><b>{c.name}</b>{c.char && <em className="bad-text"> {CHARACTERISTICS[c.char]} −1</em>}{c.healed && <em> healed, but permanent</em>}
            {c.effect && <p><RulesText text={c.effect} /></p>}
            {!c.healed && !!c.severity && <small>{difficulty(c.severity)} Medicine check to heal</small>}</div>
          <button onClick={() => run(act.healOne(onChange, i, c))}>{c.healed ? 'Remove' : 'Healed'}</button>
        </div>
      ))}
      {tables && <CritRoller rows={tables.injuries} label="Suffer a critical injury" already={untreated(list)} reduce={durable * 10} reduceLabel="Durable"
        hint="Add 10 for each rank of Vicious on the weapon, and for each extra time the attacker triggers the critical."
        onResult={(row, total, how) => {
          const injury = toInjury(row, total)
          run(onChange((l) => [...l, injury], row.strain).then(() => announce(who, `Critical injury${how && ` ${how}`}: ${row.name}${injury.char ? ` (${CHARACTERISTICS[injury.char]} −1)` : ''}`, secret)))
        }} />}
      <div className="row"><input placeholder="Or type one in" aria-label="Type an injury in" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button disabled={!typed.trim()} onClick={() => { const name = typed.trim(); run(onChange((l) => [...l, { name, effect: '' }])); setTyped('') }}>Add</button></div>
    </>
  )
}

export function CritLine({ c, ship }: { c: Crit; ship?: Ship }) {
  const where = c.shields ? `${c.arc} arc` : ship?.zones[c.zone]?.name ?? c.zone
  return <><b>{c.name}</b> <span className="muted">({where})</span> <RulesText text={c.effect} />
    {c.broke && ship && <em className="bad-text"> {ship.zones[c.broke.zone].systems[c.broke.id]?.name} offline.</em>}
    {' '}<span className="muted">{c.severity ? <>Repair: {difficulty(c.severity)} Mechanics</> : `Repair: ${c.repair}`}</span></>
}

const ZONES: ZoneId[] = ['bridge', 'fore', 'port', 'core', 'starboard', 'aft']
const ARCS: Arc[] = ['fore', 'port', 'starboard', 'aft']
const ENEMY = '*enemy'

export function ShipCrits({ ship, craft, run, who }: { ship: Ship; craft: Record<string, Craft>; run: Run; who: string }) {
  const tables = useCrits()
  const announce = useAnnounce()
  const [target, setTarget] = useState('')
  const [zone, setZone] = useState<ZoneId>('port')
  const [arc, setArc] = useState<Arc>('port')
  const [typed, setTyped] = useState('')
  const [enemy, setEnemy] = useState<{ row: CritRow; how: string } | null>(null)
  const small = Object.entries(craft).filter(([, c]) => hasStats(c)).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const hit = target && target !== ENEMY ? craft[target] : undefined
  const suffer = (row: CritRow, total: number, how: string) => {
    const name = target === ENEMY ? 'Enemy ship' : hit ? hit.name : 'Our ship'
    if (target === ENEMY) setEnemy({ row, how })
    const done = target === ENEMY ? Promise.resolve() : hit ? act.addCraftCrit(who, target, row, total, arc) : act.rollShipCrit(who, row, total, zone, arc)
    run(done.then(() => announce(name, `Critical hit${how && ` ${how}`}: ${row.name}`)))
  }
  const pickZone = (z: ZoneId) => { setZone(z); if (z !== 'bridge' && z !== 'core') setArc(z) }
  return (
    <section className="panel gm-crits">
      <h2>Critical hits</h2>
      <ul className="crits">
        {ship.crits.map((c, i) => <li key={i}><CritLine c={c} ship={ship} />{' '}
          {c.pick && <select aria-label={`System hit by ${c.name}`} value="" onChange={(e) => { const [z, id] = e.target.value.split('/'); run(act.breakShipSystem(who, i, z as ZoneId, id)) }}>
            <option value="">Which system?</option>{ZONES.map((z) => <optgroup key={z} label={ship.zones[z].name}>{byName(ship.zones[z].systems).map(([id, s]) => <option key={id} value={`${z}/${id}`}>{s.name}</option>)}</optgroup>)}</select>}{' '}
          {c.shieldsOut && ship.combat.active ? <em className="muted">Can't be repaired until combat ends</em> : <button onClick={() => run(act.removeCrit(who, i))}>Repaired</button>}</li>)}
        {small.flatMap(([id, s]) => (s.crits ?? []).map((c, i) => <li key={id + i}><b>{s.name}:</b> <CritLine c={c} /> <button onClick={() => run(act.removeCraftCrit(who, id, i))}>Repaired</button></li>))}
      </ul>
      <div className="row wrap">
        <label>Ship hit <select value={target} onChange={(e) => { setTarget(e.target.value); setEnemy(null) }}><option value="">Our ship</option>{small.map(([id, c]) => <option key={id} value={id}>{c.name}</option>)}<option value={ENEMY}>An enemy ship</option></select></label>
        {!target && <label>Zone <select value={zone} onChange={(e) => pickZone(e.target.value as ZoneId)}>{ZONES.map((z) => <option key={z} value={z}>{ship.zones[z].name}</option>)}</select></label>}
        {target !== ENEMY && <label>Arc <select value={arc} onChange={(e) => setArc(e.target.value as Arc)}>{ARCS.map((a) => <option key={a}>{a}</option>)}</select></label>}
      </div>
      {tables && <CritRoller rows={tables.hits} label="Roll a critical hit" already={target === ENEMY ? 0 : (hit ? hit.crits ?? [] : ship.crits).length}
        hint={`${target === ENEMY ? "Add 10 for each critical hit the enemy ship already has. " : ''}Add 10 for each extra time the attacker triggers the critical. Vicious doesn't count against ships.`} onResult={suffer} />}
      {target === ENEMY && enemy && <p className="note"><b>{enemy.row.name}</b> {enemy.how && `(${enemy.how}) `}<RulesText text={enemy.row.text} /></p>}
      {!target && <div className="row"><input placeholder="Or type one in" aria-label="Type a critical hit in" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button disabled={!typed.trim()} onClick={() => run(act.addCrit(who, { name: typed.trim(), zone, effect: '', repair: 'Ask the GM' }).then(() => setTyped('')))}>Add</button></div>}
    </section>
  )
}
