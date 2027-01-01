import { Portrait } from './Portrait'
import { Parts } from './Fold'
import { usePhone } from './usePhone'
import { Face } from './Encounter'
import { useGuest } from './guest'
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { bump, setTeamZone, wakeSystems } from './actions'
import { at } from './campaign'
import { useCollection, useDoc } from './data'
import { actorsOf } from './actors'
import { Initiative, type Run } from './Encounter'
import { db } from './firebase'
import type { Arc, Bio, Craft, CrewMember, Department, Member, Ship, StationId, StationInfo, ZoneId } from './model'
import { DicePool, useAnnounce, useRoll } from './Rolls'
import { Joining } from './Pass'
import { type Sheet, type SkillInfo, talentRanks } from './rules/character'
import { ranksOf, talentDice } from './rules/talentDice'
import { type Npc, npcDice, npcRank } from './rules/npc'
import { useScenes } from './scenesContext'
import { officerDice } from './officerDice'
import { commandDice } from './rules/dice'
import { currentSlot, slots } from './rules/encounter'
import { describe, type Die, type RollResult } from './rules/roller'
import { askText, bonusDamage, critRating, canOrder, type Check, type Due, type Effect, effectText, type Gives, givesText, helping, type Order, ORDERS, outcome, type Picked, powerEffects, type ShipRound, type ShipTurn, usedBy, withEffects } from './rules/shipRound'
import { ARCS, type EnemyShip, heldFire, ourDefense, teamWeapons } from './rules/shipFire'
import { speedNow } from './rules/crits'
import { canFree, US } from './rules/flight'
import { Perks } from './Perks'
import { StationHelp } from './StationHelp'
import { Distances, FlyPanel } from './Flight'
import { angledNow, gapBetween } from './flightNow'
import { shipTargets } from './shipTargets'
import { actionSound, teamSound } from './rules/sounds'
import { AddShip, EnemyPanel, FireDialog, type Gun, type Target } from './ShipFire'
import * as act from './shipRoundActions'
import { PowerPanel, STATIONS, type Team, teamsOf } from './Station'
import { useGameData, useSheets, useSkills } from './useCharacters'
import { Opposing } from './Opposing'
import { AddWing, Launch, WingPanel } from './Wing'
import { wingOf } from './rules/wings'
import { at as inPlace } from './rules/hangar'
import { repairAdvice, wakeable, zoneState } from './rules/zones'

const ARC_NAMES: ZoneId[] = ['fore', 'port', 'starboard', 'aft']
const ZONES: ZoneId[] = ['bridge', 'fore', 'port', 'starboard', 'aft', 'core']
const BLANK = {}
interface Me { isGM: boolean; name: string; email: string; station: StationId | '' }
interface Aboard { round: ShipRound; ship: Ship; craft: Record<string, Craft>; departments: Record<string, Department>; crew: Record<string, CrewMember>; bios: Record<string, Bio>; npcs: Record<string, Npc>; members: Record<string, Member>; me: Me; people?: ReactNode }

function useRun(): [string, Run] {
  const [error, setError] = useState('')
  return [error, (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }]
}
// Who one player can give orders as: their character, and any officer lent to them, if they're in the battle's scene.
function useAboard(round: ShipRound) {
  const { sceneOf, live } = useScenes()
  return (sheets: Record<string, unknown>, bios: Record<string, Bio>, lent: Record<string, Npc>) => actorsOf(sheets, bios, Object.fromEntries(Object.entries(lent).filter(([, n]) => n.kind !== 'minion')))
    .filter((a) => !round.scene || !(round.scene in live.list) || sceneOf(a.key) === round.scene)
}
const inOrderNow = (round: ShipRound, by: string) => (round.gone?.includes(by) ? undefined : round.init[by])
// A lent officer stands in without a station of their own.
const stationFor = (who: string, station: StationId | '', bios: Record<string, Bio>) => (Object.values(bios).some((b) => b.name === who) ? station : '')
const mineNow = (round: ShipRound, me: Me) => { const s = currentSlot(round); return !me.isGM && s?.side === 'pc' && (wingOf(round, s.id)?.by ?? round.turns[s.id]?.by) === me.name }

// Across the top of every page during a ship fight.
export function ShipStrip({ round, me, bios, npcs, solo, onOpen }: { solo?: boolean;  round: ShipRound; me: Me; bios: Record<string, Bio>; npcs: Record<string, Npc>; onOpen: (() => void) | null }) {
  const [error, run] = useRun()
  const sheets = useSheets(me.isGM, me.email)
  const guest = useGuest(), { live } = useScenes(), name = live.list[round.scene ?? '']?.name
  const mates = useAboard(round)(sheets ?? {}, bios, me.isGM ? BLANK : npcs)
  const now = currentSlot(round), turn = now?.side === 'pc' ? round.turns[now.id] : undefined
  const wing = wingOf(round, now?.id)
  const rolled = inOrderNow(round, me.name)
  const mine = mineNow(round, me)
  const acted = Object.values(round.turns).some((t) => t.done && t.by === me.name)
  // As with other fights, those with nobody in it only follow the one on the table.
  if (!me.isGM && name && live.on !== round.scene && !mates.length && !mine && !Object.values(round.wings ?? {}).some((w) => w.by === me.name || w.crew?.includes(me.name))) return null
  return (
    <div className={`gm-message combat-strip ${onOpen ? '' : 'stuck'} ${mine || (me.isGM && now?.side === 'foe') ? 'your-turn' : ''}`} role="status">
      <b>{name && `${name} · `}Ship round {round.round}</b>
      {!solo && !me.isGM && !guest && !rolled && sheets && mates.length > 0 && !round.gone?.includes(me.name) && <><span>Roll initiative. Cool if you were ready, Vigilance if surprised.</span><Initiative actors={mates} sheets={sheets} lent={npcs} run={run} save={(_, who, score) => act.shipInitiative(me.name, who, score)} /></>}
      {now ? now.side === 'foe' ? <><span>{now.name}'s turn</span>{me.isGM && <button className="primary" onClick={() => run(act.enemyShipDone(now.id, true))}>End turn</button>}</>
        : wing ? <><span>{wing.name}'s turn{mine && '. You fly it'}</span>{(mine || me.isGM) && <button className={turn?.orders.length ? 'primary' : ''} onClick={() => run(act.endShipTurn(now.id))}>End turn</button>}</>
        : turn ? <><span>{mine ? 'Your turn' : `${turn.who}'s turn`} <span className="muted">· {Math.max(0, ORDERS - turn.orders.length)} of {ORDERS} orders left</span></span>
            {(mine || me.isGM) && <button className={turn.orders.length >= ORDERS ? 'primary' : ''} onClick={() => run(act.endShipTurn(now.id))}>End turn</button>}
            {(mine || me.isGM) && turn.orders.length === 0 && <button onClick={() => run(act.giveBackTurn(now.id))}>Give back</button>}</>
        : <><span>An officer's turn{acted && !me.isGM && '. You have already gone'}</span>
            {!me.isGM && rolled && !acted && <button className="primary" onClick={() => { run(act.takeShipTurn(now.id, { who: rolled.who, by: me.name, station: stationFor(rolled.who, me.station, bios) })); onOpen?.() }}>I'll go</button>}
            {me.isGM && <button onClick={() => run(act.endShipTurn(now.id))}>Skip</button>}</>
        : slots(round).length > 0 ? <><span>Everyone has gone.</span>{me.isGM && <button className="primary" onClick={() => run(act.nextShip(me.name))}>Next round</button>}</> : me.isGM && <span>Waiting for initiative.</span>}
      {onOpen && <button onClick={onOpen}>Orders</button>}
      {error && <span className="bad-text">{error}</span>}
    </div>
  )
}

export function ShipPage(p: Aboard) {
  const { round, ship, craft, departments, crew, me, members, bios, npcs, people } = p
  const [error, run] = useRun(), phone = usePhone()
  const teams = useMemo(() => teamsOf(departments, crew), [departments, crew])
  const { skills } = useSkills()
  const effects = useMemo(() => [...powerEffects(ship), ...round.effects], [ship, round.effects])
  const now = currentSlot(round), turn = now?.side === 'pc' ? round.turns[now.id] : undefined
  const wing = wingOf(round, now?.id), sheets = useSheets(me.isGM, me.email)
  // Whether this player's own character is aboard, at their station.
  const posted = useAboard(round)(sheets ?? {}, bios, BLANK).length > 0
  const enemies = useCollection<EnemyShip>(at('gm/shipFight/list'), me.isGM)
  if (!skills) return <p className="loading">Loading the ship…</p>
  // The GM covers for an engineer who isn't aboard.
  const held = Object.values(members).some((m) => m.station === 'engineering' && stationFor(inOrderNow(round, m.name)?.who ?? '', 'engineering', bios))
  const engineer = me.isGM ? turn?.station === 'engineering' || (!held && slots(round).length > 0) : me.station === 'engineering' && posted
  const shared = { ...p, teams, skills, effects, run, posted }
  const acting = wing && now ? <WingPanel key={now.id + round.round} id={now.id.slice(5)} wing={wing} round={round} craft={craft} targets={shipTargets(round)} can={me.isGM || wing.by === me.name} isGM={me.isGM} run={run} />
            : turn && now ? <Officer key={now.id + round.round} slot={now.id} turn={turn} {...shared} />
            : !(me.isGM && now && enemies?.[now.id]) && <section className="panel"><h2>{!now ? slots(round).length ? 'Round over' : 'Ship combat' : now.side === 'foe' ? now.name : "An officer's turn"}</h2>
                <p className="muted">{!now ? slots(round).length ? 'Everyone has gone.' : 'Waiting for initiative.' : now.side === 'foe' ? 'The enemy is acting.' : 'Waiting for an officer to take it.'}</p>
                {me.isGM && now?.side === 'pc' && <Assign round={round} slot={now.id} members={members} bios={bios} run={run} />}</section>
  const foes = me.isGM ? Object.entries(enemies ?? {}).sort(([a, x], [b, y]) => +(b === now?.id) - +(a === now?.id) || x.name.localeCompare(y.name)).map(([id, e]) => round.foes[id] && <EnemyPanel key={id} id={id} e={e} acting={now?.id === id} round={round} ship={ship} craft={craft} departments={departments} crew={crew} effects={effects} who={me.name} run={run} />) : []
  const crit = ship.crits.some((c) => c.pick) && me.isGM && <p className="panel warn-text">A critical hit is waiting for you to pick a system, in GM control under Critical hits.</p>
  const asleep = me.isGM ? wakeable(ship) : []
  const wake = asleep.length > 0 && <section className="panel row wrap" role="note"><span className="warn-text">Repaired sections still have systems switched off: {asleep.map((s) => `${s.name} (${s.zone})`).join(', ')}.</span><button onClick={() => run(wakeSystems(me.name, asleep))}>Bring them back online</button></section>
  const rally = me.isGM && round.due.filter((d) => d.rally || d.rest || d.treat).map((d) => <Rally key={d.id} due={d} crew={crew} people={Object.entries(sheets ?? {}).filter(([k]) => bios[k]).flatMap(([k, x]): Patient[] => { const name = bios[k].name; return d.treat ? x.crits.filter((c) => !c.healed).map((c) => ({ id: k, name, injury: c.name })) : (d.rest ? x.strain : d.heal ? x.wounds : 0) > 0 ? [{ id: k, name }] : [] })} who={me.name} run={run} />)
  const order = <><ShipOrder round={round} me={me} run={run} /><Distances round={round} isGM={me.isGM} run={run} /></>, inEffect = <InEffect effects={effects} teams={departments} skills={skills} isGM={me.isGM} run={run} />
  const muster = me.isGM && <Muster round={round} craft={craft} members={members} bios={bios} npcs={npcs} email={me.email} run={run} />
  const power = engineer && <PowerPanel ship={ship} canAct run={run} />, teamList = <Teams {...shared} />
  const changes = <Changes who={me.name} run={run} />, end = <section className="panel"><EndShip onEnd={() => run(act.endShip(me.name))} /></section>
  // On a phone, whichever enemy is acting opens under Turn as well as Enemies.
  const foeUp = now?.side === 'foe' ? foes.filter((f) => f && f.key === now.id) : []
  if (phone && me.isGM) return (
    <div className="sheet combat ship-combat">
      {error && <div className="panel error-bar">{error}</div>}
      <Parts label="Ship fight" parts={[
        ['Turn', <>{crit}{rally}{wake}{muster}<div className="acting-ship">{acting}{foeUp}</div>{power}{order}{inEffect}</>],
        ['Enemies', foes.some(Boolean) ? <>{foes}</> : <section className="panel"><p className="muted">No enemy ships yet. Add them under Turn.</p></section>],
        ['Teams', teamList],
        ...(people ? [['People', people] as [string, ReactNode]] : []),
        ['Changes', <>{changes}{end}</>],
      ]} />
    </div>
  )
  return (
    <div className="sheet combat ship-combat">
      {error && <div className="panel error-bar">{error}</div>}
      {!me.isGM && <Opposing round={round} />}
      <div className="sheet-cols">
        <div className="combat-side">{order}{inEffect}{muster}{!me.isGM && people}</div>
        <div className={`sheet-right acting-ship ${mineNow(round, me) ? 'mine' : ''}`}>
          {rally}{acting}{wake}{foes}{crit}{power}{teamList}
          {me.isGM && <>{people}{changes}{end}</>}
        </div>
      </div>
    </div>
  )
}

export function EndShip({ solo, onEnd }: { solo?: boolean;  onEnd: () => void }) {
  const [sure, setSure] = useState(false)
  return sure ? <div className="row wrap"><span>{solo ? 'Damage to your side is saved to your ship list. Enemy ships and their damage go; save a ship to your list first if it got away.' : 'Our damage and losses stay. Orders, effects, enemy ships and their damage go; save a ship to your list first if it got away. Allies who came for this fight leave too, unless you press Keep it on the Bridge page.'}</span><button className="danger" onClick={onEnd}>End ship combat</button><button onClick={() => setSure(false)}>Keep fighting</button></div>
    : <button onClick={() => setSure(true)}>End ship combat</button>
}

export function ShipOrder({ round, me, run }: { round: ShipRound; me: Me; run: Run }) {
  const now = currentSlot(round)
  return (
    <section className="panel"><h2>Turn order <span className="round">Round {round.round}</span></h2>
      {slots(round).length === 0 && <p className="muted">Nobody has rolled initiative yet.</p>}
      <ol className="order">{slots(round).map((s) => {
        const t = s.side === 'pc' ? round.turns[s.id] : undefined, w = wingOf(round, s.id)
        return <li key={s.side + s.id} className={`${s.side} ${now?.id === s.id && now.side === s.side ? 'now' : ''} ${s.done ? 'done' : ''}`}>
          {s.side === 'foe' ? <Portrait size="tiny" name={s.name} art={round.foes[s.id]?.art} /> : w ? null : t?.who && <Face who={t.who} />}
          <b>{s.side === 'foe' || w ? s.name : t?.who || 'Any officer'}</b>
          <small className="muted">{t?.orders.length ? t.orders.map((o) => o.name).join(' · ') : `${s.side === 'pc' && !w ? `${s.name}'s roll · ` : ''}${s.score.s} success, ${s.score.a} advantage`}{s.done ? ' · done' : w && s.skip ? round.round < w.from ? ' · joins next round' : ' · out of the fight' : ''}</small>
          {me.isGM && s.done && <button onClick={() => run(s.side === 'foe' ? act.enemyShipDone(s.id, false) : t?.orders.length ? act.endShipTurn(s.id, false) : act.giveBackTurn(s.id))}>Reopen</button>}
          {me.isGM && !s.done && !t && <button onClick={() => run(s.side === 'foe' ? act.dropEnemyShip(s.id) : w ? act.dropWing(s.id) : act.dropShipSlot(s.id))}>Remove</button>}
        </li> })}</ol>
    </section>
  )
}

// The GM can give a turn to an officer whose player is away or slow to tap.
function Assign({ round, slot, members, bios, run }: { bios: Record<string, Bio>; round: ShipRound; slot: string; members: Record<string, Member>; run: Run }) {
  const free = Object.entries(round.init).filter(([by]) => !wingOf(round, by) && !round.gone?.includes(by) && !Object.values(round.turns).some((t) => t.by === by))
  return <div className="row wrap">{free.map(([by, i]) => <button key={by} onClick={() => run(act.takeShipTurn(slot, { who: i.who, by, station: stationFor(i.who, Object.values(members).find((m) => m.name === by)?.station ?? '', bios) }))}>{i.who}</button>)}</div>
}

// Everyone without a place in the order, and enemy ships to add to it.
function Muster({ round, craft, members, bios, npcs, email, run }: { npcs: Record<string, Npc>; round: ShipRound; craft: Record<string, Craft>; members: Record<string, Member>; bios: Record<string, Bio>; email: string; run: Run }) {
  const sheets = useSheets(true, email) ?? {}
  const aboard = useAboard(round)
  const missing = Object.entries(members).filter(([, m]) => m.role === 'player' && !round.init[m.name]).map(([e, m]) => ({ e, m, mates: aboard(Object.fromEntries(Object.entries(sheets).filter(([, x]) => x.owner === e)), bios, Object.fromEntries(Object.entries(npcs).filter(([, n]) => n.player === e))) })).filter((x) => x.mates.length)
  return (
    <section className="panel"><h2>Add to the order</h2>
      {missing.map(({ e, m, mates }) => <div key={e} className="row wrap item"><b>{m.name}</b><Initiative actors={mates} sheets={sheets} lent={npcs} run={run} save={(_, who, score) => act.shipInitiative(m.name, who, score)} /></div>)}
      <AddWing round={round} craft={craft} members={members} run={run} />
      <AddShip round={round} members={members} run={run} /></section>
  )
}

const topSpeed = (ship: Ship, effects: Effect[]) => { const v = speedNow(ship); return v && v + effects.reduce((n, e) => n + (e.speed ?? 0), 0) }
function gunsFor(ship: Ship, round: ShipRound, effects: Effect[], check: Check, base: Die[], which: (id: string, team: string) => boolean): (Gun & { helped: string[] })[] {
  return Object.entries(ship.weapons).filter(([id, w]) => which(id, w.team)).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, w]) => {
    const help = helping(effects, { ...check, gun: w.zone })
    return { id, name: w.name, damage: w.damage, crit: critRating(w.crit, help), arc: w.arc, range: w.range, qualities: w.qualities, dice: withEffects(base, help), bonus: bonusDamage(help), helped: help.map((e) => e.id),
      why: heldFire(ship, id, round) }
  })
}
const outcomeText = (r: RollResult) => `${r.succeeded ? 'Success' : 'Failure'}: ${describe(r)}`

type Shared = Aboard & { posted: boolean; teams: Team[]; skills: Record<string, SkillInfo>; effects: Effect[]; run: Run }

// The officer whose turn it is, and the orders they can still give. Others watch.
// What a team can do right now: what to choose from, and why it can't act if it can't.
function teamUse(t: Team, { ship, round, craft, crew, teams, targets }: { ship: Ship; round: ShipRound; craft: Record<string, Craft>; crew: Record<string, CrewMember>; teams: Team[]; targets: Target[] }) {
  const g = t.d.gives, weapons = teamWeapons(ship, t.id, round), guns = weapons.length > 0, fire = guns && targets.length > 0
  const options: [string, string][] = g?.pick === 'team' ? teams.filter((x) => x.id !== t.id && x.active).map((x) => [x.id, x.d.name])
    : g?.pick === 'foe' ? targets.filter((x) => !g.near || gapBetween(round, US, x.id).band === 'close').map((x) => [x.id, x.name])
    : g?.pick === 'craft' ? inPlace(craft, 'hangar').filter(([, c]) => c.hullTrauma > 0).map(([id, c]) => [id, `${c.name} (hull ${c.hullTrauma} of ${c.hullThreshold})`]) : []
  const stuck = g?.pick === 'foe' && !options.length ? (g.near ? 'No enemy ship is at close range to board' : 'No enemy ship yet') : g?.pick === 'craft' && !options.length ? 'Nothing in the hangar is damaged' : g?.rally && !woundedCrew(crew).length ? 'Nobody they can treat is wounded' : ''
  return { fire, weapons, command: !!g || !guns, options, stuck, idle: guns && !fire && !g ? 'No enemy ship to fire at yet' : '' }
}
// Officers are the players' characters, who are treated on their own sheets.
const woundedCrew = (crew: Record<string, CrewMember>) => Object.entries(crew).filter(([, c]) => c.team && c.dutyStatus === 'WOUNDED').sort(([, a], [, b]) => a.name.localeCompare(b.name))
const plain = (name: string) => name.replace(/ \(.*\)$/, '')
// "Every Gunnery team" when it helps all of a station's teams, otherwise their names.
const explain = (g: Gives | undefined, teams: Record<string, Department>, skills: Record<string, SkillInfo>) => givesText(g, (ids) => {
  const st = teams[ids[0]]?.station, all = Object.keys(teams).filter((k) => teams[k].station === st)
  return ids.length > 1 && all.length === ids.length && all.every((k) => ids.includes(k)) ? `Every ${STATIONS[st]} team` : ids.map((k) => plain(teams[k]?.name ?? k)).join(', ')
}, (s) => skills[s]?.name ?? s)
// Teams are named after one battery but can man others, so every weapon is listed.
function Weapons({ list }: { list: ReturnType<typeof teamWeapons> }) {
  return list.length > 0 && <ul className="team-weapons" aria-label="Weapons">{list.map((w) => <li key={w.id} className={w.why ? 'muted' : ''}>{w.text}</li>)}</ul>
}
function TeamPick({ t, options, value, onPick }: { t: Team; options: [string, string][]; value: string; onPick: (v: string) => void }) {
  return options.length > 0 && <select aria-label={`${t.d.gives!.pick === 'team' ? 'Team' : 'Ship'} for ${t.d.name}`} value={value} onChange={(e) => onPick(e.target.value)}><option value="">Which {t.d.gives!.pick === 'team' ? 'team' : 'ship'}?</option>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
}
const picked = (t: Team, v: string) => (t.d.gives?.pick === 'team' ? { team: v } : t.d.gives?.pick === 'craft' ? { craft: v } : t.d.gives?.pick === 'foe' ? { foe: v } : {})

function Officer({ slot, turn, ship, craft, crew, round, teams, skills, effects, bios, npcs, departments, me, run }: Shared & { slot: string; turn: ShipTurn }) {
  const sheets = useSheets(me.isGM, me.email)
  const info = useDoc<StationInfo>(at(`stations/${turn.station || '_'}`), !!turn.station)
  const rollIt = useRoll()
  const [said, setSaid] = useState('')
  const [difficulty, setDifficulty] = useState(2)
  const [busy, setBusy] = useState(false)
  const id = Object.keys(bios).find((k) => bios[k].name === turn.who)
  const sheet: Sheet | undefined = id ? sheets?.[id] : undefined
  // An NPC lent to a player can give orders too, with the skills on their statblock.
  const npc = sheet || id ? undefined : Object.values(npcs).find((n) => n.name === turn.who && n.player)
  const rankOf = (skill: string) => (sheet ? sheet.skills[skill] ?? 0 : npc ? npcRank(npc, skill) : 0)
  const ownDice = (skill: string) => (sheet ? officerDice(sheet, skill, skills) : npc ? npcDice(npc, skill, skills) : [])
  const { data } = useGameData(sheet)
  const helps = (skill: string) => (sheet && data ? talentDice(talentRanks(sheet, data.specs), skill) : [])
  const can = (me.isGM || turn.by === me.name) && !!(sheet || npc)
  const left = ORDERS - turn.orders.length

  const give = (kind: 'action' | 'team', name: string, check: Check, base: Die[], gives: Gives | undefined, pick: Picked, sound?: string) => {
    if (busy) return
    const help = helping(effects, check)
    setBusy(true)
    const what = `${kind === 'team' ? 'commands ' : ''}${name}${said.trim() ? `: ${said.trim()}` : ''}`
    rollIt(turn.who, what, [...withEffects(base, help), ...Array<Die>(difficulty).fill('p')], undefined, sound, undefined, (r) => {
      const oid = act.newId()
      const ask = [askText(r, true), npc && gives?.cost && `The GM adds ${gives.cost} strain to ${turn.who}`].filter(Boolean).join('. ')
      const order: Order = { id: oid, kind, name, said: said.trim(), result: outcomeText(r), ...(ask && { ask }), ...((r.advantage > 0 || r.triumph > 0) && { spare: { advantage: Math.max(0, r.advantage), triumph: r.triumph } }), ...(check.team && { team: check.team }) }
      const place = act.placeOrder(slot, order, help.map((e) => e.id), outcome(oid, name, gives, r, { ...pick, jump: round.jump, ...(pick.foe && { lower: lowerable(pick.foe) }), more: sheet && data ? ranksOf(talentRanks(sheet, data.specs), 'SOLREP') : 0 }))
      run(Promise.all([place, gives?.cost && id ? bump(id, 'strain', gives.cost) : null])
        .then(() => setSaid('')).finally(() => setBusy(false)))
    }, true)
  }
  // Firing is an order too, but the shot picks its own difficulty.
  const [firing, setFiring] = useState<{ kind: 'action' | 'team'; name: string; team?: string; base: Die[]; check: Check; which: (id: string, team: string) => boolean } | null>(null)
  const targets = shipTargets(round), lowerable = (foe: string) => { const d = targets.find((t) => t.id === foe)?.defense; return d && ARCS.reduce((a, b) => (d[b] > d[a] ? b : a)) }
  const baseFor = (t: Team) => [...commandDice(t.d.rank, rankOf(skillOf(t, skills)), t.setback, info?.rapport?.[t.id]), ...helps(skillOf(t, skills))]
  const fire = (t: Team) => setFiring({ kind: 'team', name: t.d.name, team: t.id, base: baseFor(t), check: { team: t.id, skill: skillOf(t, skills), officer: true }, which: (_, team) => team === t.id })
  const perksOf = (o: Order) => (o.kind === 'action' ? info?.perks?.[String(info.actions.findIndex((a) => a.name === o.name))] ?? [] : [])
  const fly = (spent: boolean) => <FlyPanel spent={spent} k={US} who={ship.name} sil={ship.silhouette} top={topSpeed(ship, effects)} handling={ship.handling} dice={withEffects([...ownDice('PILOTSP'), ...helps('PILOTSP')], helping(effects, { skill: 'PILOTSP', officer: true }))} defense={angledNow(round, US, Object.fromEntries(ARCS.map((a) => [a, ourDefense(ship, a, effects)])) as Record<Arc, number>)}
            rivals={targets.map((t) => ({ key: t.id, name: t.name, sil: t.sil, top: round.foes[t.id]?.speed ?? 3 }))} round={round} can isGM={me.isGM} slot={slot} run={run} />
  const [oid, setOid] = useState('')
  const [picks, setPicks] = useState<Record<string, string>>({})
  const command = (t: Team) => give('team', t.d.name, { team: t.id, skill: skillOf(t, skills), officer: true }, baseFor(t), t.d.gives, { zone: t.d.currentZone ?? t.d.zone, ...picked(t, picks[t.id]) }, teamSound(skillOf(t, skills)))
  const diceFor = (t: Team) => withEffects(baseFor(t), helping(effects, { team: t.id, skill: skillOf(t, skills), officer: true }))
  const send = (t: Team, z: ZoneId) => run(act.placeOrder(slot, { id: act.newId(), kind: 'move', name: `${t.d.name} to ${z}`, team: t.id, said: '', result: 'On the way' }, [], { effect: null, due: null }).then(() => setTeamZone(t.id, z)))
  const own = teams.filter((t) => t.d.station === turn.station), others = teams.filter((t) => t.d.station !== turn.station)
  const teamRow = (t: Team) => {
    const used = usedBy(round, t.id)
    const u = teamUse(t, { ship, round, craft, crew, teams, targets }), pick = u.options.some(([k]) => k === picks[t.id]) ? picks[t.id] : ''
    const zone = t.d.currentZone ?? t.d.zone, advice = t.d.gives?.hull && !used && t.active ? repairAdvice(ship, zone) : null
    return <Fragment key={t.id}><div className={`order-row ${used || !t.active ? 'offline' : ''}`}>
      <div><b>{t.d.name}</b><small className="muted">{used ? `Already acted ${used}` : [`${t.active} of ${t.max} crew`, t.d.gives?.hull ? `repairs ${zone} (${zoneState(ship.zones[zone])})` : t.d.mobile && `in ${t.d.currentZone ?? t.d.zone}`].filter(Boolean).join(' · ')}</small>
        {!used && t.active > 0 && <><small className={`gives ${u.stuck || !u.command ? 'muted' : ''}`}>{u.stuck || u.idle || (u.command ? explain(t.d.gives, departments, skills) : 'Fires one of its weapons')}</small><Weapons list={u.weapons} /></>}</div>
      {!used && !u.stuck && <TeamPick t={t} options={u.options} value={pick} onPick={(v) => setPicks({ ...picks, [t.id]: v })} />}
      <DicePool dice={diceFor(t)} />{u.fire && <button className="primary" disabled={!!used || !t.active || busy} onClick={() => fire(t)}>Fire</button>}
      {u.command && <button className={u.fire ? '' : 'primary'} disabled={!!used || !t.active || busy || !!u.stuck || (u.options.length > 0 && !pick)} onClick={() => command(t)}>{t.d.gives?.label ?? 'Command'}</button>}</div>
      {advice && <p className="row wrap repair-advice" role="note"><span className="warn-text">{advice.text}</span>{t.d.mobile && <button disabled={busy} onClick={() => send(t, advice.send)}>Send them to {advice.send} (one order)</button>}</p>}</Fragment>
  }
  return (
    <section className="panel"><h2>{turn.who} <span className="muted">{turn.station ? STATIONS[turn.station] : ''}</span></h2>
      <ol className="order-slots">{Array.from({ length: Math.max(ORDERS, turn.orders.length) }, (_, i) => turn.orders[i]).map((o, i) => <li key={i} className={o ? 'filled' : ''}>
        {o ? <><div><b>{o.name}</b>{o.said && <span> “{o.said}”</span>}<small className="muted">{o.result}</small>{o.landed && <small className="ok-text">{o.landed}</small>}{o.ask && <small className="warn-text">{o.ask}</small>}{!!o.bought?.length && <small className="ok-text">Spent on: {o.bought.join(', ')}</small>}
          {can && <Perks order={o} slot={slot} who={turn.who} perks={perksOf(o)} round={round} ship={ship} targets={targets} onRest={(n) => (id ? bump(id, 'strain', -n) : Promise.resolve())} run={run} />}</div>{me.isGM && <button onClick={() => run(act.takeBackOrder(slot, o.id))}>Take back</button>}</>
          : <span className="muted">Order {i + 1}: {i > 0 && !canOrder(turn.orders, 'action') ? 'command a team' : 'special action or team'}</span>}</li>)}</ol>
      {!can ? <p className="muted">{turn.by === me.name || me.isGM ? sheets ? 'No character sheet found for this officer.' : 'Loading…' : `${turn.who} is giving orders.`}</p>
        : left <= 0 ? <><p className="muted">Both orders are given. End the turn when you're ready.</p>{canFree(round.flight?.[US], round.round) && fly(true)}</>
        : <>
          {turn.station && <StationHelp key={turn.station} folded title={STATIONS[turn.station]} help={info?.help} />}
          <div className="row wrap order-setup"><input className="grow" placeholder="Say the order (optional)" aria-label="Say the order" maxLength={90} value={said} onChange={(e) => setSaid(e.target.value)} />
            <span className="stepper"><i className="die die-p" />Difficulty <button aria-label="Lower difficulty" disabled={!difficulty} onClick={() => setDifficulty(difficulty - 1)}>−</button><b>{difficulty}</b><button aria-label="Raise difficulty" disabled={difficulty >= 5} onClick={() => setDifficulty(difficulty + 1)}>+</button></span></div>
          <Joining who={turn.who} />
          <h3>Command a team</h3>
          {own.map(teamRow)}
          <details open={!own.length}><summary>{own.length ? "Another officer's team" : 'Teams'} ({others.length})</summary>{others.map(teamRow)}</details>
          {fly(false)}
          <Move teams={teams} ship={ship} onMove={send} />
          <Launch craft={craft} waiting={round.due.flatMap((d) => d.launch ?? [])} onLaunch={(c, name) => { const o = act.newId(); run(act.placeOrder(slot, { id: o, kind: 'move', name: `Launch ${name}`, said: '', result: 'Launching' }, [], { effect: null, due: { id: `${o}l`, text: `${turn.who}: launch ${name}`, strain: 0, hull: 0, zone: '', launch: c } })) }} />
          {canOrder(turn.orders, 'action') && info && <><h3>Special actions</h3>
            {info.actions.map((a, i) => skills[a.skill] && <Special key={a.name} name={a.name} effect={a.effect} idle={!!info.gives?.[i]?.fire && !targets.length} does={explain(info.gives?.[i], departments, skills)} skill={skills[a.skill].name} gives={info.gives?.[i]} teams={departments} ship={ship} targets={targets} slow={Object.entries(ship.weapons).filter(([w]) => heldFire(ship, w, round) === 'Reloading').map(([w, x]) => [w, x.name])} busy={busy}
              dice={withEffects([...ownDice(a.skill), ...helps(a.skill)], helping(effects, { skill: a.skill, officer: true }))}
              onGive={(pick) => info.gives?.[i]?.fire && targets.length ? setFiring({ kind: 'action', name: a.name, base: [...ownDice(a.skill), ...helps(a.skill)], check: { skill: a.skill, officer: true }, which: (w) => { const f = info.gives![i].fire!; return f === 'any' || f.includes(w) } }) : give('action', a.name, { skill: a.skill, officer: true }, [...ownDice(a.skill), ...helps(a.skill)], info.gives?.[i], pick, actionSound(a))} />)}</>}
        </>}
      {firing && <FireDialog who={firing.kind === 'team' ? firing.name : turn.who} dice={firing.base} sil={ship.silhouette} round={round} from={US} targets={targets} guns={gunsFor(ship, round, effects, firing.check, firing.base, firing.which)}
        onRoll={(g, t, r) => { const o = act.newId(); setOid(o)
          return act.placeOrder(slot, { id: o, kind: firing.kind, name: firing.name, said: said.trim() || `${g.name} at ${t.name}`, result: outcomeText(r), gun: g.id, ...(firing.team && { team: firing.team }) }, (g as Gun & { helped: string[] }).helped, { effect: null, due: null }).then(() => setSaid('')) }}
        onHit={(g, t, shot) => act.landHit(oid + act.newId(), `${g.name} hits ${t.name}`, t.id, shot)} onClose={() => setFiring(null)} />}
    </section>
  )
}
const skillOf = (t: Team, skills: Record<string, SkillInfo>) => t.d.commandSkill ?? Object.keys(skills).find((k) => skills[k].name === t.d.skill) ?? ''

function Special({ targets, slow, name, effect, idle, does, skill, gives, teams, ship, dice, busy, onGive }: { targets: Target[]; slow: [string, string][]; ship: Ship; name: string; effect: string; idle: boolean; does: string; skill: string; gives?: Gives; teams: Record<string, Department>; dice: Die[]; busy: boolean; onGive: (pick: Picked) => void }) {
  const [pick, setPick] = useState('')
  const choices: [string, string][] = gives?.pick === 'team' ? Object.entries(teams).map(([k, d]): [string, string] => [k, d.name]).sort(([, a], [, b]) => a.localeCompare(b)) : gives?.pick === 'zone' ? (gives.defense ? ARC_NAMES : ZONES).map((z) => [z, gives.hull ? `${z} (${zoneState(ship.zones[z])})` : z]) : gives?.pick === 'foe' ? targets.map((t) => [t.id, t.name]) : gives?.pick === 'gun' ? slow : []
  const nobody = gives?.pick === 'foe' && !choices.length ? 'No enemy ship to use it on yet' : gives?.pick === 'gun' && !choices.length ? 'No weapon is reloading' : ''
  const word = gives?.pick === 'foe' ? 'ship' : gives?.pick === 'gun' ? 'weapon' : gives?.pick
  return (
    <div className="order-row special">
      <details><summary><b>{name}</b> <small className="muted">{skill}</small><small className={`gives ${gives ? '' : 'warn-text'}`}>{idle ? 'No enemy ship to fire at yet' : nobody || does}</small></summary><p>{effect}</p></details>
      {choices.length > 0 && <select aria-label={`${word} for ${name}`} value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Which {word}?</option>{choices.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      <DicePool dice={dice} /><button className="primary" disabled={busy || idle || !!nobody || (choices.length > 0 && !pick)} onClick={() => onGive(gives?.pick === 'team' ? { team: pick } : gives?.pick === 'zone' ? { zone: pick as ZoneId } : gives?.pick === 'foe' ? { foe: pick } : gives?.pick === 'gun' ? { gun: pick } : {})}>Give</button>
    </div>
  )
}

function Move({ teams, ship, onMove }: { teams: Team[]; ship: Ship; onMove: (t: Team, zone: ZoneId) => void }) {
  const [id, setId] = useState(''), [zone, setZone] = useState('')
  const mobile = teams.filter((t) => t.d.mobile && t.active), t = mobile.find((x) => x.id === id)
  if (!mobile.length) return null
  return <details><summary>Send a team to another zone</summary><div className="row wrap">
    <select aria-label="Team to move" value={id} onChange={(e) => { setId(e.target.value); setZone('') }}><option value="">Which team?</option>{mobile.map((x) => <option key={x.id} value={x.id}>{x.d.name} (in {x.d.currentZone ?? x.d.zone})</option>)}</select>
    <select aria-label="Zone to send them to" value={zone} onChange={(e) => setZone(e.target.value)}><option value="">Where to?</option>{ZONES.filter((z) => z !== (t?.d.currentZone ?? t?.d.zone)).map((z) => <option key={z} value={z}>{z} ({zoneState(ship.zones[z])})</option>)}</select>
    <button disabled={!t || !zone} onClick={() => { onMove(t!, zone as ZoneId); setId(''); setZone('') }}>Send them (one order)</button></div></details>
}

// Every team at a glance: ready, or who used them. One nobody commands can act on its own dice.
function Teams({ ship, craft, crew, departments, round, teams, skills, effects, me, run, posted }: Shared) {
  const rollIt = useRoll()
  const alone = (t: Team) => {
    const help = helping(effects, { team: t.id, skill: skillOf(t, skills), officer: false })
    rollIt(t.d.name, 'acts alone', [...withEffects(commandDice(t.d.rank, 0, t.setback), help), 'p', 'p'], undefined, teamSound(skillOf(t, skills)), undefined, (r: RollResult) =>
      run(act.teamAlone(t.id, [outcomeText(r), askText(r)].filter(Boolean).join('. '), help.map((e) => e.id), outcome(act.aloneId(t.id) + act.newId(), t.d.name, t.d.gives, r, { zone: t.d.currentZone ?? t.d.zone, ...picked(t, picks[t.id]) }))))
  }
  const [gunTeam, setGunTeam] = useState<Team | null>(null)
  const targets = shipTargets(round)
  const [picks, setPicks] = useState<Record<string, string>>({})
  const ready = teams.filter((t) => t.active && !usedBy(round, t.id)).length
  return (
    <section className="panel"><details open={me.isGM}><summary><b>Teams</b> <span className="muted">{ready} of {teams.length} ready</span></summary>
      {teams.map((t) => { const used = usedBy(round, t.id), u = teamUse(t, { ship, round, craft, crew, teams, targets }), pick = u.options.some(([k]) => k === picks[t.id]) ? picks[t.id] : '', mine = !used && t.active > 0 && (me.isGM || (posted && t.d.station === me.station)); return <div key={t.id} className={`order-row ${used || !t.active ? 'offline' : ''}`}>
        <div><b>{t.d.name}</b><small className="muted">{!t.active ? 'Nobody left standing' : used ? `Acted ${used}${round.alone[t.id] ? `. ${round.alone[t.id]}` : ''}` : `Ready${t.d.gives?.hull ? `, repairs ${t.d.currentZone ?? t.d.zone}` : ''}${t.setback ? `, ${t.setback} setback from losses` : ''}`}</small>{mine && <><small className="gives">{u.stuck || u.idle || (u.command ? explain(t.d.gives, departments, skills) : 'Fires one of its weapons')}</small><Weapons list={u.weapons} /></>}</div>
        {mine && !u.stuck && <TeamPick t={t} options={u.options} value={pick} onPick={(v) => setPicks({ ...picks, [t.id]: v })} />}
        {mine && u.fire && <button title="The team's own dice" onClick={() => setGunTeam(t)}>Fire alone</button>}
        {mine && u.command && <button title="The team's own dice against Average difficulty" disabled={!!u.stuck || (u.options.length > 0 && !pick)} onClick={() => alone(t)}>{t.d.gives?.label ? `${t.d.gives.label} alone` : 'Act alone'}</button>}
        {me.isGM && round.alone[t.id] && <button onClick={() => run(act.freeTeam(t.id))}>Take back</button>}</div> })}</details>
      {gunTeam && <FireDialog who={gunTeam.d.name} dice={[]} sil={ship.silhouette} round={round} from={US} targets={targets} guns={gunsFor(ship, round, effects, { team: gunTeam.id, skill: skillOf(gunTeam, skills), officer: false }, commandDice(gunTeam.d.rank, 0, gunTeam.setback), (_, team) => team === gunTeam.id)}
        onRoll={(g, t, r) => act.teamAlone(gunTeam.id, `${g.name} at ${t.name}. ${outcomeText(r)}`, (g as Gun & { helped: string[] }).helped, { effect: null, due: null }, g.id)}
        onHit={(g, t, shot) => act.landHit(act.newId(), `${g.name} hits ${t.name}`, t.id, shot)} onClose={() => setGunTeam(null)} />}</section>
  )
}

export function InEffect({ effects, teams, skills, isGM, run }: { effects: Effect[]; teams: Record<string, Department>; skills: Record<string, SkillInfo>; isGM: boolean; run: Run }) {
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

interface Patient { id: string; name: string; injury?: string }
// The medical team succeeded: who goes back to work is the GM's choice.
function Rally({ due, crew, people, who, run }: { people: Patient[]; due: Due; crew: Record<string, CrewMember>; who: string; run: Run }) {
  const [id, setId] = useState(''), list = woundedCrew(crew)
  return <section className="panel row wrap" role="note"><span><b>{due.text}</b> {due.treat ? 'can treat one critical injury.' : due.rest ? 'gives one character some strain back.' : 'can get one wounded crew member back on duty.'}</span>
    {due.rally && <><select aria-label="Who goes back on duty" value={id} onChange={(e) => setId(e.target.value)}><option value="">Who?</option>{list.map(([k, c]) => <option key={k} value={k}>{c.name}, {c.role}</option>)}</select>
    <button className="primary" disabled={!list.some(([k]) => k === id)} onClick={() => run(act.rally(who, due, id))}>Back on duty</button></>}
    {people.map((p, i) => <button key={i} onClick={() => run(act.heal(who, due, p.id, p.name, p.injury))}>{p.injury ? `Treat ${p.name}: ${p.injury}` : due.rest ? `${p.name}: ${due.rest} strain back` : `Heal ${p.name} (${due.heal})`}</button>)}<button onClick={() => run(act.rally(who, due, null))}>Nobody</button></section>
}

export function Changes({ who, run }: { who: string; run: Run }) {
  const [list, setList] = useState<(act.ShipChange & { id: string })[]>([])
  const q = useMemo(() => query(collection(db, at('gm/shipChanges/list')), orderBy('at', 'desc'), limit(12)), [])
  useEffect(() => onSnapshot(q, (s) => setList(s.docs.map((d) => ({ ...(d.data() as act.ShipChange), id: d.id }))), () => setList([])), [q])
  return <section className="panel"><h2>Hits and repairs</h2>{list.length === 0 && <p className="muted">Hits on enemies and repairs land by themselves while your app is open. Each one shows here with an Undo.</p>}
    {list.map((c) => <div key={c.id} className="row item"><span>{c.text}</span><button onClick={() => run(act.undoShipChange(who, c.id))}>Undo</button></div>)}</section>
}

// The GM's app lands hits and makes repairs as they come in, whatever page is open.
export function RepairEngine({ round }: { round: ShipRound }) {
  const announce = useAnnounce()
  const busy = useRef(new Set<string>())
  useEffect(() => {
    for (const d of round.due) {
      if (d.rally || d.rest || d.treat || busy.current.has(d.id)) continue // the GM picks who, below
      busy.current.add(d.id)
      act.makeDue(d).then((t) => { if (t) announce(d.text, t) }).catch((e) => { busy.current.delete(d.id); console.error('Change not made:', e) })
    }
  }, [round.due, announce])
  return null
}
