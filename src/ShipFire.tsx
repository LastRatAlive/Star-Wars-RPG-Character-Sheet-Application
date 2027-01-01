import { Portrait } from './Portrait'
import { isDisguised } from './rules/shipFire'
import { Hints, Net } from './Symbols'
import { Joining, PassDice } from './Pass'
import { type ReactNode, useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { Casualties } from './Casualties'
import { useCollection } from './data'
import { at } from './campaign'
import type { Run } from './Encounter'
import type { Arc, Craft, CrewMember, Department, Member, Ship, ZoneId } from './model'
import { at as placed } from './rules/hangar'
import { canFight, craftState, flyingIn, wingKey } from './rules/wings'
import { DicePool, useRoll } from './Rolls'
import { useHeldSound } from './sound'
import { d100, hullLimit, shieldsNow, speedNow, strainLimit } from './rules/crits'
import { type Die, parsePool, type RollResult } from './rules/roller'
import { aimDice, ARCS, blankShip, canCrit, type EnemyShip, gunLines, gunQualities, isDown, ourDefense, parseGuns, reloading, shipState, type Shot, spend } from './rules/shipFire'
import { type Effect, type ShipRound, withEffects } from './rules/shipRound'
import { hasEdge, isSmall, reaches, shotChanges, sidesOf, strongest, US } from './rules/flight'
import { FlyPanel, type Rival } from './Flight'
import { angledNow, flyingNow, gapBetween } from './flightNow'
import * as act from './shipRoundActions'

const ZONES: ZoneId[] = ['fore', 'port', 'starboard', 'aft', 'bridge', 'core']
export interface Gun { id: string; name: string; damage: number; crit: number | null; arc: string; range: string; qualities: string; why: string; dice?: Die[]; bonus?: number }
export interface Target { id: string; name: string; state: string; sil: number; defense: Record<Arc, number>; ship?: boolean; key?: string } // key: who it flies as. ship: our cruiser, with zones to hit

// One shot, from either side: pick a weapon, a target and the side of it being hit, then roll.
export function FireDialog({ who, dice, guns, targets, sil, against = [], zones, round, from, onRoll, onHit, after, onClose }: {
  who: string; dice: Die[]; guns: Gun[]; targets: Target[]; sil: number
  against?: Effect[] // hinders this shot
  zones?: Record<ZoneId, { name: string }> // our own zones, when we're the target
  round: ShipRound; from: string // who the shooter flies as
  onRoll: (gun: Gun, target: Target, r: RollResult) => Promise<unknown>
  onHit: (gun: Gun, target: Target, shot: Shot, zone: ZoneId) => Promise<string | void>
  after?: (zone: ZoneId, target: Target) => ReactNode
  onClose: () => void
}) {
  const rollIt = useRoll()
  const free = guns.filter((g) => !g.why)
  const [gunId, setGun] = useState((free[0] ?? guns[0])?.id ?? '')
  const [targetId, setTarget] = useState(targets.length === 1 || zones ? targets[0]?.id ?? '' : '')
  const [side, setArc] = useState<Arc>('fore')
  const [zone, setZone] = useState<ZoneId>('fore')
  const [boost, setBoost] = useState(0)
  const [setback, setSetback] = useState(0)
  const [result, setResult] = useState<RollResult | null>(null)
  const [damage, setDamage] = useState(0)
  const [uses, setUses] = useState(1)
  const [purse, setPurse] = useState({ advantage: 0, triumph: 0 })
  const [hits, setHits] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const gun = guns.find((g) => g.id === gunId)
  // Keep who was shot at on screen, even once they're out of the fight.
  const [aimed, setAimed] = useState<Target | null>(null)
  const target = aimed ?? targets.find((t) => t.id === targetId)
  const foeKey = target?.key ?? target?.id ?? '', edge = !!target && hasEdge(round, from, foeKey, round.round), band = target && gapBetween(round, from, foeKey).band
  // A small ship turns its best side to the shooter, unless they've gained the advantage over it.
  const turned = !!target && isSmall(target.sil) && !edge, arc = turned ? strongest(target.defense) : side
  const moves = target ? shotChanges(flyingNow(round, from), flyingNow(round, foeKey), edge) : { harder: 0, better: 0 }
  const far = !!gun && !!band && !reaches(gun.range, band)
  // Only for our side: an enemy lining up a shot stays silent until it fires.
  useHeldSound(!gun || zones || result ? undefined : 'ship-targeting')
  if (!gun) return <BottomSheet title={who} onClose={onClose}><p className="muted">No weapons to fire.</p></BottomSheet>
  const q = gunQualities(gun.qualities)
  const pool = [...withEffects(gun.dice ?? dice, [{ boost: 0, setback: 0, calm: 0, upgrade: moves.better }]), ...(target ? aimDice(sil, target.sil, target.defense[arc], gun.qualities, zones && !target.ship ? [] : against, moves.harder) : []), ...Array<Die>(boost).fill('b'), ...Array<Die>(setback).fill('s')]
  const extra = hits.length > 0 // this would be another hit from a linked weapon
  const left = extra ? spend(purse, 0, gun.crit, true) : purse
  const triggers = result?.succeeded ? canCrit(left, gun.crit) : 0
  // Linked weapons land one more hit for each 2 advantage, up to their rating.
  const again = extra && hits.length <= q.linked && left.advantage >= 0

  const go = () => {
    setAimed(target!)
    const base = gun.damage + (gun.bonus ?? 0)
    rollIt(who, `${gun.name} at ${target!.name}`, pool, base, 'ship-guns', undefined, (r) => {
      setResult(r); setPurse({ advantage: r.advantage, triumph: r.triumph }); setDamage(base + Math.max(0, r.success))
      onRoll(gun, target!, r).catch((e) => setError(e.message))
    }, true)
  }
  const land = (crit: boolean) => {
    setBusy(true); setError('')
    onHit(gun, target!, { damage: Math.max(0, Math.round(damage) || 0), breach: q.breach, ion: q.ion, arc, crit: crit ? { roll: d100(), bonus: (uses - 1) * 10 } : null }, zone)
      .then((t) => { setHits((h) => [...h, t || 'Hit sent. The result shows in the rolls.']); setPurse(spend(left, crit ? uses : 0, gun.crit, false)); setUses(1) }, (e) => setError(e.message)).finally(() => setBusy(false))
  }
  const step = (label: string, die: Die, n: number, set: (n: number) => void) => <span className="stepper"><i className={`die die-${die}`} />{label} <button aria-label={`Less ${label}`} disabled={!n} onClick={() => set(n - 1)}>−</button><b>{n}</b><button aria-label={`More ${label}`} onClick={() => set(n + 1)}>+</button></span>
  return (
    <BottomSheet title={`${who}: fire`} onClose={onClose}>
      {error && <p className="bad-text">{error}</p>}
      {!result ? <div className="attack">
        <h3>Weapon</h3>
        <div className="targets">{guns.map((g) => <button key={g.id} aria-pressed={g.id === gunId} disabled={!!g.why && !zones} onClick={() => setGun(g.id)}>{g.name}<small>{g.why || `${g.arc} · damage ${g.damage}${g.bonus ? ` +${g.bonus}` : ''} · ${g.range}`}</small></button>)}</div>
        {targets.length > 1 && <><h3>Target</h3><div className="targets">{targets.map((t) => <button key={t.id} aria-pressed={t.id === targetId} onClick={() => setTarget(t.id)}>{t.name}<small>{[t.state, `${gapBetween(round, from, t.key ?? t.id).band} range`].filter(Boolean).join(' · ')}</small></button>)}</div></>}
        {target && turned && <p className="muted small">{target.name} turns its strongest side to you: {arc}, defense {target.defense[arc]}.</p>}
        {target && !turned && <><h3>Which side of {target.name}?</h3>
          <div className="targets bands">{sidesOf(target.sil).map((a) => <button key={a} aria-pressed={arc === a} onClick={() => { setArc(a); setZone(a) }}>{a}<small>defense {target.defense[a]}</small></button>)}</div></>}
        {zones && target?.ship && <label className="row">Zone hit <select value={zone} onChange={(e) => setZone(e.target.value as ZoneId)}>{ZONES.map((z) => <option key={z} value={z}>{zones[z].name}</option>)}</select></label>}
        <div className="row wrap">{step('Boost', 'b', boost, setBoost)}{step('Setback', 's', setback, setSetback)}</div>
        <p><DicePool dice={pool} /></p>
        <Joining who={who} />
        <p className="muted small">{gun.qualities && `${gun.qualities}. `}Size, shields, flying and what's in effect are already in. Check that the target is in the weapon's arc.</p>
        {far && <p className="warn-text">{target!.name} is at {band} range, and this weapon only reaches {gun.range.toLowerCase()}.</p>}
        <button className="primary roll-now" disabled={!target || far || (!!gun.why && !zones)} onClick={go}>{target ? `Fire at ${target.name}` : 'Pick a target'}</button>
      </div> : <div className="attack" role="status">
        <span className="big-result"><strong className={result.succeeded ? 'ok-text' : 'bad-text'}>{result.succeeded ? 'Hit' : 'Miss'}</strong><Net r={result} /></span>
        {hits.map((h, i) => <p key={i} className="note">{h}</p>)}
        {result.succeeded && (!extra || again) && <>
          {extra && <p>This weapon is linked: spend 2 of your {purse.advantage} advantage left to hit again.</p>}
          <label className="row">Damage <input type="number" min={0} max={200} value={damage} onChange={(e) => setDamage(+e.target.value)} /> before armor{q.breach > 0 && `, ignores ${q.breach} armor`}{q.ion && ', as system strain'}</label>
          {triggers > 1 && <span className="stepper">Critical triggers to use <button aria-label="Fewer triggers" disabled={uses === 1} onClick={() => setUses(uses - 1)}>−</button><b>{uses} of {triggers}</b><button aria-label="More triggers" disabled={uses === triggers} onClick={() => setUses(uses + 1)}>+</button></span>}
          <div className="row wrap">
            {triggers > 0 && <button className="primary roll-now" disabled={busy} onClick={() => land(true)}>Hit {target!.name} and roll crit</button>}
            <button className={triggers ? '' : 'primary roll-now'} disabled={busy} onClick={() => land(false)}>Hit {target!.name}{triggers > 0 && ', no crit'}</button></div></>}
        <Hints r={{ ...result, ...purse }} where={['ship']} noCrit />
        <PassDice from={who} purse={purse} onPay={setPurse} />
        {hits.length > 0 && after?.(zone, target!)}
      </div>}
    </BottomSheet>
  )
}

const NO_ZONES = {} as Record<ZoneId, { name: string }> // nothing of ours has zones to hit

// For the GM: an enemy ship's numbers, its weapons, and what it's suffering.
export function EnemyPanel({ id, e, acting, round, ship, craft, departments, crew, effects, who, run }: {
  id: string; e: EnemyShip; acting: boolean; round: ShipRound; ship: Ship | null; craft: Record<string, Craft>; departments: Record<string, Department>; crew: Record<string, CrewMember>; effects: Effect[]; who: string; run: Run
}) {
  const [firing, setFiring] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const against = effects.filter((x) => x.enemy && (!x.foe || x.foe === id))
  const guns: Gun[] = e.weapons.map((w, i) => ({ ...w, id: String(i), why: w.ammo === 0 ? 'Out of ammunition' : reloading(round.fired, `${id}:${i}`, round.round, w.qualities) ? 'Reloading' : '' }))
  const us: Target | null = ship && { id: US, ship: true, name: ship.name, state: '', sil: ship.silhouette, defense: angledNow(round, US, Object.fromEntries(ARCS.map((a) => [a, ourDefense(ship, a, effects)])) as Record<Arc, number>) }
  const wingOfCraft = (c: string) => { const w = Object.entries(round.wings ?? {}).find(([, x]) => x.craft.includes(c)); return w ? wingKey(w[0]) : undefined }
  const rivals: Rival[] = [...(ship ? [{ key: US, name: ship.name, sil: ship.silhouette, top: speedNow(ship) }] : []), ...Object.entries(round.wings ?? {}).flatMap(([id, w]) => { const c = craft[flyingIn(w, craft)[0]]; return c ? [{ key: wingKey(id), name: w.name, sil: c.silhouette, top: speedNow(c) }] : [] })]
  const others: Target[] = placed(craft, 'formation').filter(([, c]) => canFight(c)).map(([k, c]) => { const key = wingOfCraft(k) ?? US; return { id: k, key, name: c.name, state: craftState(c), sil: c.silhouette, defense: angledNow(round, key === US ? k : key, Object.fromEntries(ARCS.map((a) => [a, shieldsNow(c, c.defense?.[a] ?? 0, a)])) as Record<Arc, number>) } })
  const bump = (k: 'hullTrauma' | 'systemStrain', n: number) => run(act.changeEnemy(id, (x) => ({ ...x, [k]: Math.max(0, x[k] + n) })))
  const meter = (label: string, k: 'hullTrauma' | 'systemStrain', max: number) => <span className="stepper">{label} <button aria-label={`${e.name} ${label} down`} onClick={() => bump(k, -1)}>−</button><b>{e[k]}/{max}</b><button aria-label={`${e.name} ${label} up`} onClick={() => bump(k, 1)}>+</button></span>
  return (
    <section className={`panel enemy-ship ${acting ? 'acting' : ''}`}><div className="npc-head"><Portrait name={e.name} art={e.art} onChange={(art) => act.changeEnemy(id, (x) => ({ ...x, art }))} note={isDisguised(e) ? "Players don't see it while the ship goes by another name." : 'Players see it in this fight. Save to ship list to keep it for later.'} />
      <h2>{e.name}{isDisguised(e) && ` (${e.listed!.name})`} <span className="muted">{shipState(e)}</span></h2></div>
      <div className="row wrap">{meter('Hull', 'hullTrauma', e.count > 1 ? e.count * e.hullThreshold : hullLimit(e))}{meter('Strain', 'systemStrain', strainLimit(e))}</div>
      <p className="muted small">Armor {e.armor} · silhouette {e.silhouette} · top speed {speedNow(e)} · handling {e.handling} · defense {ARCS.map((a) => `${a} ${e.defense[a]}`).join(', ')}{e.count > 1 && ` · ${e.count} craft, ${e.hullThreshold} hull each`}</p>
      {e.crits.map((c, i) => <div key={i} className="row item"><span><b>{c.name}</b> {c.effect}</span><button onClick={() => run(act.changeEnemy(id, (x) => ({ ...x, crits: x.crits.filter((_, n) => n !== i) })))}>Repaired</button></div>)}
      {guns.map((g, i) => <div key={i} className={`order-row ${g.why ? 'offline' : ''}`}><div><b>{g.name}</b><small className="muted">{[g.why, g.arc, `damage ${g.damage}`, g.crit && `crit ${g.crit}`, g.range, g.qualities, e.weapons[i].ammo !== undefined && `${e.weapons[i].ammo} left`].filter(Boolean).join(' · ')}</small></div><button className={acting && !g.why ? 'primary' : ''} onClick={() => setFiring(i)}>Fire</button></div>)}
      <FlyPanel k={id} who={e.name} sil={e.silhouette} top={speedNow(e)} handling={e.handling} dice={parsePool(e.gunners)} defense={angledNow(round, id, Object.fromEntries(ARCS.map((a) => [a, shieldsNow(e, e.defense[a], a)])) as Record<Arc, number>)} rivals={rivals} round={round} can isGM run={run} />
      {!guns.length && <p className="muted">No weapons listed. Add them with Edit stats.</p>}
      {e.notes && <p className="muted small">{e.notes}</p>}
      {editing ? <EnemyForm first={e} label="Save" onSave={(x) => { run(act.changeEnemy(id, (now) => ({ ...x, art: now.art ?? '', hullTrauma: now.hullTrauma, systemStrain: now.systemStrain, crits: now.crits }))); setEditing(false) }} onCancel={() => setEditing(false)} />
        : <div className="row wrap"><button onClick={() => setEditing(true)}>Edit stats</button><button title="Also remembers its damage, for the next time they meet" onClick={() => { setSaved(true); run(act.saveToShipyard(e)) }}>{saved ? 'Saved' : 'Save to ship list'}</button><button onClick={() => run(act.dropEnemyShip(id))}>Leaves the fight</button></div>}
      {firing !== null && <FireDialog who={e.name} dice={parsePool(e.gunners)} guns={[...guns.slice(firing, firing + 1), ...guns.filter((_, i) => i !== firing)]} targets={[...(us ? [us] : []), ...others]} sil={e.silhouette} against={against} zones={ship?.zones ?? NO_ZONES} round={round} from={id}
        onRoll={(g) => act.enemyFired(id, +g.id)} onHit={(g, t, shot, zone) => t.ship ? act.enemyHits(who, `${e.name}, ${g.name}`, zone, shot) : act.enemyHitsCraft(who, `${e.name}, ${g.name}`, t.id, shot)}
        after={(zone, t) => t.ship && ship && <Casualties ship={ship} zone={zone} departments={departments} crew={crew} run={run} who={who} />} onClose={() => setFiring(null)} />}
    </section>
  )
}

const NUMBERS: [keyof EnemyShip, string][] = [['silhouette', 'Silhouette'], ['armor', 'Armor'], ['hullThreshold', 'Hull (each)'], ['strainThreshold', 'Strain'], ['speed', 'Speed'], ['handling', 'Handling'], ['count', 'How many']]
export function EnemyForm({ first, label, onSave, onCancel }: { first: EnemyShip; label: string; onSave: (e: EnemyShip) => void; onCancel: () => void }) {
  const [e, setE] = useState(first)
  const [guns, setGuns] = useState(gunLines(first.weapons))
  const ready = e.name.trim() && parsePool(e.gunners).length > 0
  return (
    <div className="enemy-form">
      <label>Name <input value={e.name} maxLength={80} onChange={(x) => setE({ ...e, name: x.target.value })} /></label>
      <div className="row wrap">{NUMBERS.map(([k, l]) => <label key={k}>{l} <input type="number" value={e[k] as number} onChange={(x) => setE({ ...e, [k]: +x.target.value })} /></label>)}</div>
      <div className="row wrap">Defense {ARCS.map((a) => <label key={a}>{a} <input type="number" min={0} max={4} value={e.defense[a]} onChange={(x) => setE({ ...e, defense: { ...e.defense, [a]: +x.target.value } })} /></label>)}</div>
      <label>Gunners' dice (y yellow, g green, b boost) <input value={e.gunners} onChange={(x) => setE({ ...e, gunners: x.target.value })} /></label>
      <label>Weapons, one to a line: name; damage; critical; arc; range; qualities; ammunition<textarea rows={4} value={guns} placeholder="Laser cannons; 6; 3; All; Close; Linked 1" onChange={(x) => setGuns(x.target.value)} /></label>
      <label>Notes (only you see these)<textarea rows={2} value={e.notes} onChange={(x) => setE({ ...e, notes: x.target.value })} /></label>
      <div className="row"><button className="primary" disabled={!ready} onClick={() => onSave({ ...e, name: e.name.trim(), silhouette: Math.max(0, e.silhouette), count: Math.max(1, Math.round(e.count)), hullThreshold: Math.max(1, e.hullThreshold), strainThreshold: Math.max(1, e.strainThreshold), weapons: parseGuns(guns) })}>{label}</button><button onClick={onCancel}>Cancel</button></div>
    </div>
  )
}

// Puts a ship in the fight on either side. The fight gets its own copy.
export function SendShip({ solo, ship, listed, round, members, run, onSent }: { solo?: boolean; ship: EnemyShip; listed?: { id: string; name: string }; round: ShipRound; members: Record<string, Member>; run: Run; onSent: (name: string) => void }) {
  const [ally, setAlly] = useState(false)
  const [name, setName] = useState(''), [by, setBy] = useState(''), [crew, setCrew] = useState<string[]>([])
  const players = Object.values(members).filter((m) => m.role === 'player').map((m) => m.name)
  const [agility, setAgility] = useState(3)
  const [s, setS] = useState(1), [a, setA] = useState(0)
  const called = name.trim() || ship.name, e: EnemyShip = { ...ship, name: called, ...(listed && { listed }) }
  const add = () => run((ally ? act.addAlly(e, { by, agility, from: round.round, ...(solo && { crew: crew.filter((n) => n !== by) }) }, { s, a }) : act.addEnemyShip(e, { s, a })).then(() => onSent(called)))
  return <div className="add-enemy">
    <div className="targets" role="group" aria-label="Which side?"><button aria-pressed={!ally} onClick={() => setAlly(false)}>Enemy</button><button aria-pressed={ally} onClick={() => setAlly(true)}>Ally</button></div>
    <input placeholder="Name players see (optional)" aria-label="Name players see" maxLength={80} value={name} onChange={(x) => setName(x.target.value)} />
    {ally && <div className="row wrap"><label>Flown by <select value={by} onChange={(x) => setBy(x.target.value)}><option value="">The GM</option>{Object.values(members).filter((m) => m.role === 'player').map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}</select></label>
      {ship.count > 1 && <label>Pilots' Agility <input type="number" min={1} max={6} value={agility} onChange={(x) => setAgility(Math.max(1, Math.trunc(+x.target.value)))} /></label>}</div>}
    {ally && solo && by && ship.count === 1 && players.length > 1 && <div className="row wrap"><span>Also aboard</span>{players.filter((n) => n !== by).map((n) => <label key={n}><input type="checkbox" checked={crew.includes(n)} onChange={() => setCrew(crew.includes(n) ? crew.filter((x) => x !== n) : [...crew, n])} /> {n}</label>)}</div>}
    <div className="row wrap"><label>Successes <input type="number" min={0} value={s} onChange={(x) => setS(Math.trunc(+x.target.value))} /></label><label>Advantage <input type="number" value={a} onChange={(x) => setA(Math.trunc(+x.target.value))} /></label></div>
    {ally && <p className="muted small">Players can see an ally's stats and weapons, but not your notes. {solo ? 'Its damage is saved to your ship list when the battle ends.' : 'It leaves when the fight ends, unless you press Keep it on the Bridge page.'}</p>}
    <button className="primary" disabled={isDown(ship)} onClick={add}>{ally ? `Add ${called} as an ally` : `Add ${called} as an enemy`}</button>
    {isDown(ship) && <p className="warn-text small">It's {shipState(ship)}. Repair it on the Ships page first.</p>}
  </div>
}

// Adding a ship from the GM's list, or a new one.
export function AddShip({ solo, round, members, run }: { solo?: boolean; round: ShipRound; members: Record<string, Member>; run: Run }) {
  const yard = useCollection<EnemyShip>(at('gm/shipyard/list'))
  const [pick, setPick] = useState('')
  const [made, setMade] = useState<EnemyShip | null>(null)
  const ship = pick === '*' ? made : yard?.[pick]
  const choose = (id: string) => { setPick(id); setMade(null) }
  return (
    <div className="add-enemy">
      <h3>Enemy or allied ship</h3>
      <select aria-label="Enemy or allied ship" value={pick} onChange={(e) => choose(e.target.value)}><option value="">Pick a ship</option>
        {Object.entries(yard ?? {}).sort(([, x], [, y]) => x.name.localeCompare(y.name)).map(([k, x]) => <option key={k} value={k}>{x.name}{x.hullTrauma ? ` (${x.hullTrauma} hull damage)` : ''}</option>)}<option value="*">New ship or squadron…</option></select>
      {pick === '*' && !made && <EnemyForm first={blankShip('')} label="Next" onSave={setMade} onCancel={() => choose('')} />}
      {ship && <SendShip key={pick} solo={solo} ship={ship} listed={pick === '*' ? undefined : { id: pick, name: ship.name }} round={round} members={members} run={run} onSent={() => choose('')} />}
    </div>
  )
}
