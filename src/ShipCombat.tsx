import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState } from 'react'
import { bump, setTeamZone } from './actions'
import { at } from './campaign'
import { useDoc } from './data'
import { Initiative, type Run } from './Encounter'
import { db } from './firebase'
import type { Bio, CrewMember, Department, Member, Ship, StationId, StationInfo, ZoneId } from './model'
import { DicePool, useAnnounce, useRoll } from './Rolls'
import type { Sheet, SkillInfo } from './rules/character'
import { charsNow } from './rules/crits'
import { commandDice } from './rules/dice'
import { currentSlot, slots } from './rules/encounter'
import { describe, type Die, type RollResult } from './rules/roller'
import { canOrder, type Check, type Effect, effectText, type Gives, helping, type Order, ORDERS, outcome, powerEffects, type ShipRound, type ShipTurn, usedBy, withEffects } from './rules/shipRound'
import { teamSound } from './rules/sounds'
import * as act from './shipRoundActions'
import { PowerPanel, STATIONS, type Team, teamsOf } from './Station'
import { useSheets, useSkills } from './useCharacters'

const ZONES: ZoneId[] = ['bridge', 'fore', 'port', 'starboard', 'aft', 'core']
const BLANK = {}
interface Me { isGM: boolean; name: string; email: string; station: StationId | '' }
interface Aboard { round: ShipRound; ship: Ship; departments: Record<string, Department>; crew: Record<string, CrewMember>; bios: Record<string, Bio>; members: Record<string, Member>; me: Me }

function useRun(): [string, Run] {
  const [error, setError] = useState('')
  return [error, (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }]
}
const mineNow = (round: ShipRound, me: Me) => { const s = currentSlot(round); return !me.isGM && s?.side === 'pc' && round.turns[s.id]?.by === me.name }

// Across the top of every page during a ship fight.
export function ShipStrip({ round, me, bios, onOpen }: { round: ShipRound; me: Me; bios: Record<string, Bio>; onOpen: (() => void) | null }) {
  const [error, run] = useRun()
  const sheets = useSheets(me.isGM, me.email)
  const now = currentSlot(round), turn = now?.side === 'pc' ? round.turns[now.id] : undefined
  const rolled = round.init[me.name]
  const mine = mineNow(round, me)
  const acted = Object.values(round.turns).some((t) => t.done && t.by === me.name)
  return (
    <div className={`gm-message combat-strip ${onOpen ? '' : 'stuck'} ${mine || (me.isGM && now?.side === 'foe') ? 'your-turn' : ''}`} role="status">
      <b>Ship round {round.round}</b>
      {!me.isGM && !rolled && sheets && <><span>Roll initiative. Cool if you were ready, Vigilance if surprised.</span><Initiative player={me.name} sheets={sheets} bios={bios} lent={BLANK} run={run} save={act.shipInitiative} /></>}
      {now ? now.side === 'foe' ? <><span>{now.name}'s turn</span>{me.isGM && <button className="primary" onClick={() => run(act.enemyShipDone(now.id, true))}>End turn</button>}</>
        : turn ? <><span>{mine ? 'Your turn' : `${turn.who}'s turn`} <span className="muted">· {Math.max(0, ORDERS - turn.orders.length)} of {ORDERS} orders left</span></span>
            {(mine || me.isGM) && <button className={turn.orders.length >= ORDERS ? 'primary' : ''} onClick={() => run(act.endShipTurn(now.id))}>End turn</button>}
            {(mine || me.isGM) && turn.orders.length === 0 && <button onClick={() => run(act.giveBackTurn(now.id))}>Give back</button>}</>
        : <><span>An officer's turn{acted && !me.isGM && '. You have already gone'}</span>
            {!me.isGM && rolled && !acted && <button className="primary" onClick={() => { run(act.takeShipTurn(now.id, { who: rolled.who, by: me.name, station: me.station })); onOpen?.() }}>I'll go</button>}
            {me.isGM && <button onClick={() => run(act.endShipTurn(now.id))}>Skip</button>}</>
        : slots(round).length > 0 ? <><span>Everyone has gone.</span>{me.isGM && <button className="primary" onClick={() => run(act.nextShip(me.name))}>Next round</button>}</> : me.isGM && <span>Waiting for initiative.</span>}
      {onOpen && <button onClick={onOpen}>Orders</button>}
      {error && <span className="bad-text">{error}</span>}
    </div>
  )
}

export function ShipPage(p: Aboard) {
  const { round, ship, departments, crew, me, members, bios } = p
  const [error, run] = useRun()
  const teams = useMemo(() => teamsOf(departments, crew), [departments, crew])
  const { skills } = useSkills()
  const effects = useMemo(() => [...powerEffects(ship, departments), ...round.effects], [ship, departments, round.effects])
  const now = currentSlot(round), turn = now?.side === 'pc' ? round.turns[now.id] : undefined
  if (!skills) return <p className="loading">Loading the ship…</p>
  const engineer = me.station === 'engineering' || (me.isGM && turn?.station === 'engineering')
  const shared = { ...p, teams, skills, effects, run }
  return (
    <div className="sheet combat ship-combat">
      {error && <div className="panel error-bar">{error}</div>}
      <div className="sheet-cols">
        <div className="combat-side">
          <ShipOrder round={round} me={me} run={run} />
          <InEffect effects={effects} teams={departments} skills={skills} isGM={me.isGM} run={run} />
          {me.isGM && <Muster round={round} members={members} bios={bios} email={me.email} run={run} />}
        </div>
        <div className={`sheet-right acting-ship ${mineNow(round, me) ? 'mine' : ''}`}>
          {turn && now ? <Officer key={now.id + round.round} slot={now.id} turn={turn} {...shared} />
            : <section className="panel"><h2>{!now ? slots(round).length ? 'Round over' : 'Ship combat' : now.side === 'foe' ? now.name : "An officer's turn"}</h2>
                <p className="muted">{!now ? slots(round).length ? 'Everyone has gone.' : 'Waiting for initiative.' : now.side === 'foe' ? (me.isGM ? 'Run this ship by hand for now. Dice your crew has forced on its attacks are listed under In effect.' : 'The enemy is acting.') : 'Waiting for an officer to take it.'}</p>
                {me.isGM && now?.side === 'pc' && <Assign round={round} slot={now.id} members={members} run={run} />}</section>}
          {engineer && <PowerPanel ship={ship} canAct run={run} />}
          <Teams {...shared} />
          {me.isGM && <><Changes who={me.name} run={run} /><section className="panel"><EndShip onEnd={() => run(act.endShip(me.name))} /></section></>}
        </div>
      </div>
    </div>
  )
}

function EndShip({ onEnd }: { onEnd: () => void }) {
  const [sure, setSure] = useState(false)
  return sure ? <div className="row wrap"><span>Damage and losses stay. Orders, effects and the Undo list go.</span><button className="danger" onClick={onEnd}>End ship combat</button><button onClick={() => setSure(false)}>Keep fighting</button></div>
    : <button onClick={() => setSure(true)}>End ship combat</button>
}

function ShipOrder({ round, me, run }: { round: ShipRound; me: Me; run: Run }) {
  const now = currentSlot(round)
  return (
    <section className="panel"><h2>Turn order <span className="round">Round {round.round}</span></h2>
      {slots(round).length === 0 && <p className="muted">Nobody has rolled initiative yet.</p>}
      <ol className="order">{slots(round).map((s) => {
        const t = s.side === 'pc' ? round.turns[s.id] : undefined
        return <li key={s.side + s.id} className={`${s.side} ${now?.id === s.id && now.side === s.side ? 'now' : ''} ${s.done ? 'done' : ''}`}>
          <b>{s.side === 'foe' ? s.name : t?.who || 'Any officer'}</b>
          <small className="muted">{t?.orders.length ? t.orders.map((o) => o.name).join(' · ') : `${s.side === 'pc' ? `${s.name}'s roll · ` : ''}${s.score.s} success, ${s.score.a} advantage`}{s.done ? ' · done' : ''}</small>
          {me.isGM && s.done && <button onClick={() => run(s.side === 'foe' ? act.enemyShipDone(s.id, false) : t?.orders.length ? act.endShipTurn(s.id, false) : act.giveBackTurn(s.id))}>Reopen</button>}
          {me.isGM && !s.done && !t && <button onClick={() => run(s.side === 'foe' ? act.dropEnemyShip(s.id) : act.dropShipSlot(s.id))}>Remove</button>}
        </li> })}</ol>
    </section>
  )
}

// The GM can give a turn to an officer whose player is away or slow to tap.
function Assign({ round, slot, members, run }: { round: ShipRound; slot: string; members: Record<string, Member>; run: Run }) {
  const free = Object.entries(round.init).filter(([by]) => !Object.values(round.turns).some((t) => t.by === by))
  return <div className="row wrap">{free.map(([by, i]) => <button key={by} onClick={() => run(act.takeShipTurn(slot, { who: i.who, by, station: Object.values(members).find((m) => m.name === by)?.station ?? '' }))}>{i.who}</button>)}</div>
}

// Everyone without a place in the order, and enemy ships to add to it.
function Muster({ round, members, bios, email, run }: { round: ShipRound; members: Record<string, Member>; bios: Record<string, Bio>; email: string; run: Run }) {
  const sheets = useSheets(true, email) ?? {}
  const [name, setName] = useState('')
  const [s, setS] = useState(1)
  const [a, setA] = useState(0)
  const missing = Object.entries(members).filter(([, m]) => m.role === 'player' && !round.init[m.name])
  return (
    <section className="panel"><h2>Add to the order</h2>
      {missing.map(([e, m]) => <div key={e} className="row wrap item"><b>{m.name}</b><Initiative player={m.name} sheets={Object.fromEntries(Object.entries(sheets).filter(([, x]) => x.owner === e))} bios={bios} lent={BLANK} run={run} save={act.shipInitiative} /></div>)}
      <form className="row wrap" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { run(act.addEnemyShip(name.trim(), { s, a })); setName('') } }}>
        <input placeholder="Enemy ship" aria-label="Enemy ship" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <label>Successes <input type="number" min={0} value={s} onChange={(e) => setS(+e.target.value)} /></label><label>Advantage <input type="number" value={a} onChange={(e) => setA(+e.target.value)} /></label>
        <button disabled={!name.trim()}>Add ship</button></form></section>
  )
}

type Shared = Aboard & { teams: Team[]; skills: Record<string, SkillInfo>; effects: Effect[]; run: Run }

// The officer whose turn it is, and the orders they can still give. Others watch.
function Officer({ slot, turn, round, teams, skills, effects, bios, departments, me, run }: Shared & { slot: string; turn: ShipTurn }) {
  const sheets = useSheets(me.isGM, me.email)
  const info = useDoc<StationInfo>(at(`stations/${turn.station || '_'}`), !!turn.station)
  const rollIt = useRoll()
  const [said, setSaid] = useState('')
  const [difficulty, setDifficulty] = useState(2)
  const [busy, setBusy] = useState(false)
  const id = Object.keys(bios).find((k) => bios[k].name === turn.who)
  const sheet: Sheet | undefined = id ? sheets?.[id] : undefined
  const can = (me.isGM || turn.by === me.name) && !!sheet
  const left = ORDERS - turn.orders.length

  const give = (kind: 'action' | 'team', name: string, check: Check, base: Die[], gives: Gives | undefined, pick: { team?: string; zone?: ZoneId }, sound?: string) => {
    if (busy) return
    const help = helping(effects, check)
    setBusy(true)
    const what = `${kind === 'team' ? 'commands ' : ''}${name}${said.trim() ? `: ${said.trim()}` : ''}`
    rollIt(turn.who, what, [...withEffects(base, help), ...Array<Die>(difficulty).fill('p')], undefined, sound, undefined, (r) => {
      const oid = act.newId()
      const order: Order = { id: oid, kind, name, said: said.trim(), result: `${r.succeeded ? 'Success' : 'Failure'}: ${describe(r)}`, ...(check.team && { team: check.team }) }
      const place = act.placeOrder(slot, order, help.map((e) => e.id), outcome(oid, name, gives, r, pick))
      run(Promise.all([place, gives?.cost && id ? bump(id, 'strain', gives.cost) : null]).then(() => setSaid('')).finally(() => setBusy(false)))
    })
  }
  const command = (t: Team) => give('team', t.d.name, { team: t.id, skill: skillOf(t, skills), officer: true }, commandDice(t.d.rank, sheet!.skills[skillOf(t, skills)] ?? 0, t.setback, info?.rapport?.[t.id]), t.d.gives, { zone: t.d.currentZone ?? t.d.zone }, teamSound(skillOf(t, skills)))
  const diceFor = (t: Team) => withEffects(commandDice(t.d.rank, sheet!.skills[skillOf(t, skills)] ?? 0, t.setback, info?.rapport?.[t.id]), helping(effects, { team: t.id, skill: skillOf(t, skills), officer: true }))
  const own = teams.filter((t) => t.d.station === turn.station), others = teams.filter((t) => t.d.station !== turn.station)
  const teamRow = (t: Team) => {
    const used = usedBy(round, t.id)
    return <div key={t.id} className={`order-row ${used || !t.active ? 'offline' : ''}`}>
      <div><b>{t.d.name}</b><small className="muted">{used ? `Already acted ${used}` : [`${t.active} of ${t.max} crew`, t.d.mobile && `in ${t.d.currentZone ?? t.d.zone}`].filter(Boolean).join(' · ')}</small></div>
      <DicePool dice={diceFor(t)} /><button className="primary" disabled={!!used || !t.active || busy} onClick={() => command(t)}>Command</button></div>
  }
  return (
    <section className="panel"><h2>{turn.who} <span className="muted">{turn.station ? STATIONS[turn.station] : ''}</span></h2>
      <ol className="order-slots">{Array.from({ length: Math.max(ORDERS, turn.orders.length) }, (_, i) => turn.orders[i]).map((o, i) => <li key={i} className={o ? 'filled' : ''}>
        {o ? <><div><b>{o.name}</b>{o.said && <span> “{o.said}”</span>}<small className="muted">{o.result}</small></div>{me.isGM && <button onClick={() => run(act.takeBackOrder(slot, o.id))}>Take back</button>}</>
          : <span className="muted">Order {i + 1}: {i > 0 && !canOrder(turn.orders, 'action') ? 'command a team' : 'special action or team'}</span>}</li>)}</ol>
      {!can ? <p className="muted">{turn.by === me.name || me.isGM ? sheets ? 'No character sheet found for this officer.' : 'Loading…' : `${turn.who} is giving orders.`}</p>
        : left <= 0 ? <p className="muted">Both orders are given. End the turn when you're ready.</p>
        : <>
          <div className="row wrap order-setup"><input className="grow" placeholder="Say the order (optional)" aria-label="Say the order" maxLength={90} value={said} onChange={(e) => setSaid(e.target.value)} />
            <span className="stepper"><i className="die die-p" />Difficulty <button aria-label="Lower difficulty" disabled={!difficulty} onClick={() => setDifficulty(difficulty - 1)}>−</button><b>{difficulty}</b><button aria-label="Raise difficulty" disabled={difficulty >= 5} onClick={() => setDifficulty(difficulty + 1)}>+</button></span></div>
          <h3>Command a team</h3>
          {own.map(teamRow)}
          <details><summary>Another officer's team ({others.length})</summary>{others.map(teamRow)}</details>
          <Move teams={teams} onMove={(t, z) => run(act.placeOrder(slot, { id: act.newId(), kind: 'move', name: `${t.d.name} to ${z}`, team: t.id, said: '', result: 'On the way' }, [], { effect: null, due: null }).then(() => setTeamZone(t.id, z)))} />
          {canOrder(turn.orders, 'action') && info && <><h3>Special actions</h3>
            {info.actions.map((a, i) => skills[a.skill] && <Special key={a.name} name={a.name} effect={a.effect} skill={skills[a.skill].name} gives={info.gives?.[i]} teams={departments} busy={busy}
              dice={withEffects(officerDice(sheet!, a.skill, skills), helping(effects, { skill: a.skill, officer: true }))}
              onGive={(pick) => give('action', a.name, { skill: a.skill, officer: true }, officerDice(sheet!, a.skill, skills), info.gives?.[i], pick)} />)}</>}
        </>}
    </section>
  )
}
const skillOf = (t: Team, skills: Record<string, SkillInfo>) => t.d.commandSkill ?? Object.keys(skills).find((k) => skills[k].name === t.d.skill) ?? ''
const officerDice = (s: Sheet, skill: string, skills: Record<string, SkillInfo>) => commandDice(charsNow(s.chars, s.crits)[skills[skill].char], s.skills[skill] ?? 0, 0)

function Special({ name, effect, skill, gives, teams, dice, busy, onGive }: { name: string; effect: string; skill: string; gives?: Gives; teams: Record<string, Department>; dice: Die[]; busy: boolean; onGive: (pick: { team?: string; zone?: ZoneId }) => void }) {
  const [pick, setPick] = useState('')
  const choices: [string, string][] = gives?.pick === 'team' ? Object.entries(teams).map(([k, d]): [string, string] => [k, d.name]).sort(([, a], [, b]) => a.localeCompare(b)) : gives?.pick === 'zone' ? ZONES.map((z) => [z, z]) : []
  return (
    <div className="order-row special">
      <details><summary><b>{name}</b> <small className="muted">{skill}{!gives && ' · GM decides the effect'}</small></summary><p>{effect}</p></details>
      {choices.length > 0 && <select aria-label={`${gives!.pick} for ${name}`} value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Which {gives!.pick}?</option>{choices.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      <DicePool dice={dice} /><button className="primary" disabled={busy || (choices.length > 0 && !pick)} onClick={() => onGive(gives?.pick === 'team' ? { team: pick } : gives?.pick === 'zone' ? { zone: pick as ZoneId } : {})}>Give</button>
    </div>
  )
}

function Move({ teams, onMove }: { teams: Team[]; onMove: (t: Team, zone: ZoneId) => void }) {
  const [id, setId] = useState(''), [zone, setZone] = useState('')
  const mobile = teams.filter((t) => t.d.mobile && t.active), t = mobile.find((x) => x.id === id)
  if (!mobile.length) return null
  return <details><summary>Send a team to another zone</summary><div className="row wrap">
    <select aria-label="Team to move" value={id} onChange={(e) => { setId(e.target.value); setZone('') }}><option value="">Which team?</option>{mobile.map((x) => <option key={x.id} value={x.id}>{x.d.name} (in {x.d.currentZone ?? x.d.zone})</option>)}</select>
    <select aria-label="Zone to send them to" value={zone} onChange={(e) => setZone(e.target.value)}><option value="">Where to?</option>{ZONES.filter((z) => z !== (t?.d.currentZone ?? t?.d.zone)).map((z) => <option key={z} value={z}>{z}</option>)}</select>
    <button disabled={!t || !zone} onClick={() => { onMove(t!, zone as ZoneId); setId(''); setZone('') }}>Send them (one order)</button></div></details>
}

// Every team at a glance: ready, or who used them. One nobody commands can act on its own dice.
function Teams({ round, teams, skills, effects, me, run }: Shared) {
  const rollIt = useRoll()
  const alone = (t: Team) => {
    const help = helping(effects, { team: t.id, skill: skillOf(t, skills), officer: false })
    rollIt(t.d.name, 'acts alone', [...withEffects(commandDice(t.d.rank, 0, t.setback), help), 'p', 'p'], undefined, teamSound(skillOf(t, skills)), undefined, (r: RollResult) =>
      run(act.teamAlone(t.id, `${r.succeeded ? 'Success' : 'Failure'}: ${describe(r)}`, help.map((e) => e.id), outcome(act.newId(), t.d.name, t.d.gives, r, { zone: t.d.currentZone ?? t.d.zone }))))
  }
  const ready = teams.filter((t) => t.active && !usedBy(round, t.id)).length
  return (
    <section className="panel"><details open={me.isGM}><summary><b>Teams</b> <span className="muted">{ready} of {teams.length} ready</span></summary>
      {teams.map((t) => { const used = usedBy(round, t.id); return <div key={t.id} className={`order-row ${used || !t.active ? 'offline' : ''}`}>
        <div><b>{t.d.name}</b><small className="muted">{!t.active ? 'Nobody left standing' : used ? `Acted ${used}${round.alone[t.id] ? `. ${round.alone[t.id]}` : ''}` : `Ready${t.setback ? `, ${t.setback} setback from losses` : ''}`}</small></div>
        {!used && t.active > 0 && (me.isGM || t.d.station === me.station) && <button title="The team's own dice against Average difficulty" onClick={() => alone(t)}>Act alone</button>}
        {me.isGM && round.alone[t.id] && <button onClick={() => run(act.freeTeam(t.id))}>Take back</button>}</div> })}</details></section>
  )
}

function InEffect({ effects, teams, skills, isGM, run }: { effects: Effect[]; teams: Record<string, Department>; skills: Record<string, SkillInfo>; isGM: boolean; run: Run }) {
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState(''), [to, setTo] = useState('note'), [boost, setBoost] = useState(0), [setback, setSetback] = useState(0), [next, setNext] = useState(false)
  const add = () => {
    const id = act.newId()
    run(act.addEffect({ id, order: '', name: text.trim() || 'From the GM', boost: to === 'note' ? 0 : boost, setback: to === 'note' ? 0 : setback, upgrade: 0, calm: 0, next, note: to === 'note' ? text.trim() : '',
      ...(to === 'enemy' ? { enemy: true } : to === 'teams' || to === 'officers' ? { all: to } : to === 'note' ? {} : { teams: [to] }) }))
    setAdding(false); setText(''); setBoost(0); setSetback(0)
  }
  return (
    <section className="panel in-effect"><h2>In effect</h2>
      {effects.length === 0 && <p className="muted">Nothing yet. Bonuses from orders show here and join the rolls they help.</p>}
      {effects.map((e) => <div key={e.id} className={`item ${e.enemy ? 'on-enemy' : ''}`}><div><b>{e.name}</b><small>{effectText(e, teams, skills)}</small></div>{isGM && !e.id.startsWith('power') && <button aria-label={`Remove ${e.name}`} onClick={() => run(act.dropEffect(e.id))}>✕</button>}</div>)}
      {isGM && (adding ? <div className="add-effect">
        <input placeholder="What's happening?" aria-label="Effect" maxLength={120} value={text} onChange={(e) => setText(e.target.value)} />
        <select aria-label="Who it affects" value={to} onChange={(e) => setTo(e.target.value)}><option value="note">Just a reminder</option><option value="enemy">Attacks on the ship</option><option value="officers">Every bridge check</option><option value="teams">All teams</option>{Object.entries(teams).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, d]) => <option key={k} value={k}>{d.name}</option>)}</select>
        {to !== 'note' && <div className="row wrap"><label>Boost <input type="number" min={0} max={9} value={boost} onChange={(e) => setBoost(+e.target.value)} /></label><label>Setback <input type="number" min={0} max={9} value={setback} onChange={(e) => setSetback(+e.target.value)} /></label></div>}
        {to !== 'enemy' && to !== 'note' && <label className="toggle"><input type="checkbox" checked={next} onChange={(e) => setNext(e.target.checked)} /> Next check only</label>}
        <div className="row"><button className="primary" disabled={to === 'note' ? !text.trim() : !boost && !setback} onClick={add}>Add</button><button onClick={() => setAdding(false)}>Cancel</button></div></div>
        : <button onClick={() => setAdding(true)}>Add an effect</button>)}
    </section>
  )
}

function Changes({ who, run }: { who: string; run: Run }) {
  const [list, setList] = useState<(act.ShipChange & { id: string })[]>([])
  const q = useMemo(() => query(collection(db, at('gm/shipChanges/list')), orderBy('at', 'desc'), limit(12)), [])
  useEffect(() => onSnapshot(q, (s) => setList(s.docs.map((d) => ({ ...(d.data() as act.ShipChange), id: d.id }))), () => setList([])), [q])
  return <section className="panel"><h2>Repairs this fight</h2>{list.length === 0 && <p className="muted">Repairs land by themselves while your app is open. Each one shows here with an Undo.</p>}
    {list.map((c) => <div key={c.id} className="row item"><span>{c.text}</span><button onClick={() => run(act.undoShipChange(who, c.id))}>Undo</button></div>)}</section>
}

// The GM's app makes repairs as they come in, whatever page is open.
export function RepairEngine({ round }: { round: ShipRound }) {
  const announce = useAnnounce()
  const busy = useRef(new Set<string>())
  useEffect(() => {
    for (const d of round.due) {
      if (busy.current.has(d.id)) continue
      busy.current.add(d.id)
      act.makeDue(d).then((t) => { if (t) announce(d.text, t) }).catch((e) => { busy.current.delete(d.id); console.error('Repair not made:', e) })
    }
  }, [round.due, announce])
  return null
}
