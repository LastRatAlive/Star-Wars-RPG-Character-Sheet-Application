import { useState } from 'react'
import { byName } from './rules/order'
import * as act from './actions'
import { endShip, nextShip, startShip } from './shipRoundActions'
import { useCollection, useDoc } from './data'
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect } from 'react'
import { db } from './firebase'
import { at, campaignId } from './campaign'
import { startTable, stopTable, useTableFeed } from './table'
import { tableCode } from './rules/table'
import { hasStats } from './model'
import { PLACES, placeOf } from './rules/hangar'
import type { Craft, CrewMember, Department, Member, Ship, ZoneId } from './model'
import { Casualties } from './Casualties'
import { weaponReady } from './rules/combat'
import { ShipCrits } from './Crits'
import { hullLimit, strainLimit } from './rules/crits'
import { Parts } from './Fold'
import { RedAlertSwitch } from './RedAlert'
import { SOUNDS } from './rules/sounds'
import { Players } from './Players'
import { feedPath, playSound, startSounds, stopSounds, useSoundFeed } from './sound'

const ZONES: ZoneId[] = ['bridge', 'fore', 'port', 'core', 'starboard', 'aft']

// Shows an action's error instead of failing silently.
function useRun() {
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  return { run, error }
}

export type ShipData = { ship: Ship; departments: Record<string, Department>; crew: Record<string, CrewMember>; craft: Record<string, Craft> }

// The ship's controls show only in a campaign that has one.
export function GMPanel({ shipData, hasShip, campaignName, members, who }: {
  shipData: ShipData | null; hasShip: boolean; campaignName: string; members: Record<string, Member> | undefined; who: string
}) {
  const { run, error } = useRun()
  const drill = useDoc<{ active: boolean }>(at('gm/drill'))

  const messages = <Messages members={members} run={run} />, players = <Players members={members} hasShip={hasShip} run={run} who={who} />
  const setup = <><DiscordSounds run={run} /><TabletopPanel campaignName={campaignName} run={run} /></>, log = <ChangeLog campaignName={campaignName} run={run} />
  return (
    <div className="board gm">
      {error && <div className="panel error-bar">{error}</div>}
      <Parts label="GM control" parts={[
        ['Damage', shipData && <ShipControls {...shipData} drill={!!drill} run={run} who={who} part="damage" />],
        ['Ship', shipData && <ShipControls {...shipData} drill={!!drill} run={run} who={who} part="ship" />],
        ['Players', <>{messages}{players}</>],
        ['Setup', <>{setup}{log}</>],
      ]}>
        {shipData && <ShipControls {...shipData} drill={!!drill} run={run} who={who} />}
        {messages}{setup}{players}{log}
      </Parts>
    </div>
  )
}

type Run = (p: Promise<unknown>) => void

// `part` is the half a phone is showing. A wide screen shows both.
function ShipControls({ ship, departments, crew, craft, drill, run, who, part }: ShipData & { drill: boolean; run: Run; who: string; part?: 'damage' | 'ship' }) {
  const damage = part !== 'ship', rest = part !== 'damage'
  return (
    <>
      {damage && <CombatControls ship={ship} drill={drill} run={run} who={who} />}
      {damage && <DamageEntry ship={ship} departments={departments} crew={crew} run={run} who={who} />}
      {rest && <SystemsControl ship={ship} run={run} who={who} />}
      {rest && <WeaponsControl ship={ship} run={run} who={who} />}
      {damage && <ShipCrits ship={ship} craft={craft} run={run} who={who} />}
      {rest && <CraftControl craft={craft} run={run} who={who} />}
      {rest && <MobileTeams departments={departments} run={run} />}
    </>
  )
}

function CombatControls({ ship, drill, run, who }: { ship: Ship; drill: boolean; run: Run; who: string }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <section className="panel gm-combat">
      <h2>Combat {drill && <span className="sim">SIMULATION · only you see this</span>}</h2>
      <div className="row">
        {ship.combat.active
          ? <><b className="round">Round {ship.combat.round}</b>
              <button className="primary" onClick={() => run(nextShip(who))}>Next round</button>
              <button onClick={() => run(endShip(who))}>End combat</button></>
          : <button className="primary" onClick={() => run(startShip(who))}>Start ship combat</button>}
      </div>
      <RedAlertSwitch on={!!ship.redAlert} />
      <div className="row">
        <span>Power tokens this round</span>
        <button onClick={() => run(act.setPowerPool(ship.power.pool - 1))}>−</button>
        <b>{ship.power.pool}</b>
        <button onClick={() => run(act.setPowerPool(ship.power.pool + 1))}>+</button>
      </div>
      <div className="row">
        <span>Hull {ship.hullTrauma}/{hullLimit(ship)}</span>
        <button onClick={() => run(act.adjustHull(who, -1))}>Repair 1</button>
        <button onClick={() => run(act.adjustHull(who, -3))}>Repair 3</button>
        <span>Strain {ship.systemStrain}/{strainLimit(ship)}</span>
        <button onClick={() => run(act.adjustStrain(who, 1))}>+1</button>
        <button onClick={() => run(act.adjustStrain(who, -1))}>−1</button>
      </div>
      <div className="row drill-row">
        <span className="muted">Drill mode runs the fight on a saved copy; ending it restores the real ship, crew and craft.</span>
        {drill
          ? confirming
            ? <><button className="danger" onClick={() => { setConfirming(false); run(act.endDrill(who)) }}>Yes, end the drill and restore</button>
                <button onClick={() => setConfirming(false)}>Keep drilling</button></>
            : <button onClick={() => setConfirming(true)}>End drill and restore</button>
          : <button onClick={() => run(act.startDrill(who))}>Start drill</button>}
      </div>
    </section>
  )
}

function DamageEntry({ ship, departments, crew, run, who }: {
  ship: Ship; departments: Record<string, Department>; crew: Record<string, CrewMember>; run: Run; who: string
}) {
  const [zone, setZone] = useState<ZoneId>('port')
  const [damage, setDamage] = useState(3)
  const [note, setNote] = useState('')

  const hit = () => run(act.recordHit(who, zone, damage).then((r) => {
    setNote(`${ship.zones[zone].name} took ${damage}. Hull ${r.ship.hullTrauma}/${hullLimit(r.ship)}.${r.zoneDisabled ? ` ${ship.zones[zone].name} zone knocked out: its systems are offline.` : ''}${r.shipLost ? ' HULL TRAUMA PAST THRESHOLD: SHIP LOST.' : ''}`)
  }))

  return (
    <section className="panel gm-damage">
      <h2>Damage entry</h2>
      <div className="row">
        <label>Zone <select value={zone} onChange={(e) => setZone(e.target.value as ZoneId)}>
          {ZONES.map((z) => <option key={z} value={z}>{ship.zones[z].name} ({ship.zones[z].integrity}/{ship.zones[z].maxIntegrity})</option>)}
        </select></label>
        <label>Damage <input type="number" min={0} value={damage} onChange={(e) => setDamage(+e.target.value)} /></label>
        <button className="primary" onClick={hit}>Apply hit</button>
      </div>
      {note && <p className="note">{note}</p>}
      <Casualties ship={ship} zone={zone} departments={departments} crew={crew} run={run} who={who} />
      <div className="row">
        <button onClick={() => run(act.repair(who, zone, 1))}>Repair zone +1</button>
        <button onClick={() => run(act.repair(who, zone, 3))}>Repair zone +3</button>
      </div>
    </section>
  )
}

function SystemsControl({ ship, run, who }: { ship: Ship; run: Run; who: string }) {
  return (
    <section className="panel gm-systems">
      <h2>Systems</h2>
      <div className="zone-grid">
        {ZONES.map((z) => (
          <div key={z} className="zone">
            <b>{ship.zones[z].name}</b>
            {byName(ship.zones[z].systems).map(([id, s]) => (
              <label key={id} className="toggle">
                <input type="checkbox" checked={s.online} onChange={(e) => run(act.setSystem(who, z, id, e.target.checked))} />
                <span>{s.name}</span>
              </label>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}

function WeaponsControl({ ship, run, who }: { ship: Ship; run: Run; who: string }) {
  return (
    <section className="panel gm-weapons">
      <h2>Weapons</h2>
      <table>
        <tbody>
          {byName(ship.weapons).map(([id, w]) => (
            <tr key={id}>
              <td><label className="toggle"><input type="checkbox" checked={w.online} onChange={(e) => run(act.setWeaponOnline(who, id, e.target.checked))} /> {w.name}</label></td>
              <td>{weaponReady(ship, id) ? <em className="ok-text">READY</em> : <em className="bad-text">CAN'T FIRE</em>}</td>
              <td>{w.maxAmmo === null ? '—' : <span className="row tight">
                <button onClick={() => run(act.adjustAmmo(id, -1))}>−</button>{w.ammo}/{w.maxAmmo}<button onClick={() => run(act.adjustAmmo(id, 1))}>+</button>
              </span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function CraftControl({ craft, run, who }: { craft: Record<string, Craft>; run: Run; who: string }) {
  return (
    <section className="panel gm-craft">
      <h2>Small craft</h2>
      <p className="muted small">Launch, dock and add ships on the Bridge page.</p>
      {Object.entries(craft).filter(([, c]) => hasStats(c)).sort(([a], [b]) => a.localeCompare(b)).map(([id, c]) => (
        <div key={id} className="row wrap craft-row">
          <b>{c.name}</b>
          <span className="muted">HT {c.hullTrauma}/{hullLimit(c)} · SS {c.systemStrain}/{strainLimit(c)}{' · '}{c.destroyed ? 'DESTROYED' : PLACES[placeOf(c)]}</span>
          <span className="craft-buttons"><button onClick={() => run(act.damageCraft(who, id, 1, 0))}>Hull +1</button>
          <button onClick={() => run(act.damageCraft(who, id, -1, 0))}>Hull −1</button>
          <button onClick={() => run(act.damageCraft(who, id, 0, 1))}>Strain +1</button>
          <button onClick={() => run(act.damageCraft(who, id, 0, -1))}>Strain −1</button></span>
          {c.destroyed && <button onClick={() => run(act.changeCraft(who, id, (x) => ({ ...x, destroyed: false }), 'restored'))}>Restore</button>}
        </div>
      ))}
    </section>
  )
}

function MobileTeams({ departments, run }: { departments: Record<string, Department>; run: Run }) {
  const mobile = Object.entries(departments).filter(([, d]) => d.mobile)
  return (
    <section className="panel gm-mobile">
      <h2>Mobile teams: where are they now?</h2>
      {mobile.map(([id, d]) => (
        <label key={id} className="row">
          <span>{d.name}</span>
          <select value={d.currentZone ?? d.zone} onChange={(e) => run(act.setTeamZone(id, e.target.value as ZoneId))}>
            {ZONES.map((z) => <option key={z}>{z}</option>)}
          </select>
        </label>
      ))}
    </section>
  )
}

function Messages({ members, run }: { members: Record<string, Member> | undefined; run: Run }) {
  const messages = useCollection<{ text: string }>(at('messages'))
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const players = Object.entries(members ?? {}).filter(([, m]) => m.role === 'player')
  return (
    <section className="panel gm-messages">
      <h2>Messages to players</h2>
      {players.length === 0 && <p className="muted">No players yet. Add them under Players and guests.</p>}
      {players.map(([email, m]) => (
        <div key={email} className="row wrap">
          <b>{m.name}</b>
          <input className="grow" placeholder={messages?.[email]?.text ?? 'No message'} value={drafts[email] ?? ''} onChange={(e) => setDrafts({ ...drafts, [email]: e.target.value })} />
          <button onClick={() => run(act.sendMessage(email, drafts[email] ?? '').then(() => setDrafts({ ...drafts, [email]: '' })))}>{drafts[email] ? 'Send' : 'Clear'}</button>
        </div>
      ))}
    </section>
  )
}

// Sends attacks and hyperspace jumps to BardBoard, which plays them in Discord.
function DiscordSounds({ run }: { run: Run }) {
  const feed = useSoundFeed()
  return (
    <section className="panel gm-sounds">
      <h2>Discord sounds <span>{feed ? 'ON' : 'OFF'}</span></h2>
      {!feed && <>
        <p className="muted">When this is on, attacks and hyperspace jumps play in Discord through BardBoard. Secret rolls stay silent.</p>
        <button className="primary" onClick={() => run(startSounds())}>Turn on</button>
      </>}
      {feed && <>
        <p className="muted small">BardBoard settings: Event Source is <b>firestore</b>, Firestore Project is <b>{db.app.options.projectId}</b>, and Firestore Collection is:</p>
        <code className="feed-path">{feedPath(feed)}</code>
        <button className="copy" onClick={() => run(navigator.clipboard.writeText(feedPath(feed)))}>Copy collection</button>
        <p className="muted small">Test each sound:</p>
        <div className="row wrap">{Object.entries(SOUNDS).map(([id, title]) => <button key={id} title={title} onClick={() => run(playSound(id))}>{id}</button>)}</div>
        <button onClick={() => run(stopSounds())}>Turn off</button>
      </>}
    </section>
  )
}

// A panel for Owlbear Rodeo that shows the fight and the dice, with no sign-in.
function TabletopPanel({ campaignName, run }: { campaignName: string; run: Run }) {
  const table = useTableFeed(true)
  const install = new URL(`${import.meta.env.BASE_URL}owlbear.json`, window.location.href).href
  const code = table ? tableCode(campaignId, table.feed) : ''
  return (
    <section className="panel gm-sounds">
      <h2>Owlbear Rodeo panel <span>{table ? 'ON' : 'OFF'}</span></h2>
      <p className="muted">Shows the turn order in fights between people and ships, how hurt everyone looks, and dice results inside an Owlbear room. Players don't sign in. Secret rolls and hidden NPCs stay out.</p>
      {!table && <button className="primary" disabled={table === undefined} onClick={() => run(startTable(campaignName))}>Turn on</button>}
      {table && <>
        <p className="muted small">1. In your Owlbear profile, press <b>Add Extension</b> and paste this link. Then turn the extension on for your room.</p>
        <code className="feed-path">{install}</code>
        <button className="copy" onClick={() => run(navigator.clipboard.writeText(install))}>Copy link</button>
        <p className="muted small">2. Open the panel in the room and paste this code. Everyone in the room then sees it.</p>
        <code className="feed-path">{code}</code>
        <button className="copy" onClick={() => run(navigator.clipboard.writeText(code))}>Copy code</button>
        <p className="muted small">It updates while your app is open. Anyone with the code can watch. Turning it off ends that code.</p>
        <button onClick={() => run(stopTable(table.feed))}>Turn off</button>
      </>}
    </section>
  )
}

// The last 40 changes, newest first, plus a backup download.
function ChangeLog({ campaignName, run }: { campaignName: string; run: Run }) {
  const [entries, setEntries] = useState<{ id: string; who: string; what: string; at?: { toDate(): Date } }[]>([])
  useEffect(() => onSnapshot(query(collection(db, at('log')), orderBy('at', 'desc'), limit(40)), (s) =>
    setEntries(s.docs.map((d) => ({ id: d.id, ...(d.data() as { who: string; what: string; at?: { toDate(): Date } }) })))), [])
  return (
    <section className="panel gm-log">
      <h2>Change log <button onClick={() => run(act.downloadBackup(campaignName))}>Download backup</button></h2>
      <ul className="log-list">
        {entries.map((e) => (
          <li key={e.id}><span className="muted">{e.at?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) ?? '…'}</span> <b>{e.who}</b> {e.what}</li>
        ))}
      </ul>
    </section>
  )
}
