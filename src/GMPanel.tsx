import { useMemo, useState } from 'react'
import * as act from './actions'
import { useCollection, useDoc } from './data'
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect } from 'react'
import { db } from './firebase'
import { at } from './campaign'
import { hasStats } from './model'
import type { Craft, CrewMember, Department, Member, Ship, ZoneId } from './model'
import { suggestCasualties } from './rules/casualties'
import { weaponReady } from './rules/combat'
import { RedAlertSwitch } from './RedAlert'
import { SOUNDS } from './rules/sounds'
import { feedPath, playSound, startSounds, stopSounds, useSoundFeed } from './sound'

const ZONES: ZoneId[] = ['bridge', 'fore', 'port', 'core', 'starboard', 'aft']

// Shows an action's error instead of failing silently.
function useRun() {
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  return { run, error }
}

export function GMPanel({ ship, departments, crew, craft, who }: {
  ship: Ship; departments: Record<string, Department>; crew: Record<string, CrewMember>; craft: Record<string, Craft>; who: string
}) {
  const { run, error } = useRun()
  const drill = useDoc<{ active: boolean }>(at('gm/drill'))

  return (
    <div className="board gm">
      {error && <div className="panel error-bar">{error}</div>}
      <CombatControls ship={ship} drill={!!drill} run={run} who={who} />
      <DamageEntry ship={ship} departments={departments} crew={crew} run={run} who={who} />
      <SystemsControl ship={ship} run={run} who={who} />
      <WeaponsControl ship={ship} run={run} who={who} />
      <CritsControl ship={ship} run={run} who={who} />
      <CraftControl craft={craft} run={run} who={who} />
      <MobileTeams departments={departments} run={run} />
      <Messages run={run} />
      <DiscordSounds run={run} />
      <ChangeLog run={run} />
    </div>
  )
}

type Run = (p: Promise<unknown>) => void

function CombatControls({ ship, drill, run, who }: { ship: Ship; drill: boolean; run: Run; who: string }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <section className="panel gm-combat">
      <h2>Combat {drill && <span className="sim">SIMULATION · only you see this</span>}</h2>
      <div className="row">
        {ship.combat.active
          ? <><b className="round">Round {ship.combat.round}</b>
              <button className="primary" onClick={() => run(act.advanceRound(who))}>Next round</button>
              <button onClick={() => run(act.finishCombat(who))}>End combat</button></>
          : <button className="primary" onClick={() => run(act.beginCombat(who))}>Start combat</button>}
      </div>
      <RedAlertSwitch on={!!ship.redAlert} />
      <div className="row">
        <span>Power tokens this round</span>
        <button onClick={() => run(act.setPowerPool(ship.power.pool - 1))}>−</button>
        <b>{ship.power.pool}</b>
        <button onClick={() => run(act.setPowerPool(ship.power.pool + 1))}>+</button>
      </div>
      <div className="row">
        <span>Hull {ship.hullTrauma}/{ship.hullThreshold}</span>
        <button onClick={() => run(act.adjustHull(who, -1))}>Repair 1</button>
        <button onClick={() => run(act.adjustHull(who, -3))}>Repair 3</button>
        <span>Strain {ship.systemStrain}/{ship.strainThreshold}</span>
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
  const [count, setCount] = useState(1)
  const [suggested, setSuggested] = useState<CrewMember[]>([])

  // Mobile teams are hit where they are now, not where they're based.
  const whereNow = useMemo(() => (c: CrewMember) => {
    const d = c.team ? departments[c.team] : undefined
    return d?.mobile && d.currentZone ? d.currentZone : c.zone
  }, [departments])

  const hit = () => run(act.recordHit(who, zone, damage).then((r) => {
    setNote(`${ship.zones[zone].name} took ${damage}. Hull ${r.ship.hullTrauma}/${r.ship.hullThreshold}.${r.zoneDisabled ? ` ${ship.zones[zone].name} zone knocked out: its systems are offline.` : ''}${r.shipLost ? ' HULL TRAUMA PAST THRESHOLD: SHIP LOST.' : ''}`)
    setSuggested([])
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
      <h3>Casualties in {ship.zones[zone].name}</h3>
      <div className="row">
        <label>How many <input type="number" min={0} value={count} onChange={(e) => setCount(+e.target.value)} /></label>
        <button onClick={() => setSuggested(suggestCasualties(Object.values(crew).filter((c) => c.team), zone, count, whereNow))}>Suggest who</button>
      </div>
      {suggested.length > 0 && (
        <ul className="casualties">
          {suggested.map((c) => (
            <li key={c.serviceId}>
              <span>{c.name} <small className="muted">{c.role} · {c.team && departments[c.team]?.name}</small></span>
              <button onClick={() => run(act.setDuty(who, c.serviceId, c.name, 'WOUNDED').then(() => setSuggested((s) => s.filter((x) => x !== c))))}>Wounded</button>
              <button className="danger" onClick={() => run(act.setDuty(who, c.serviceId, c.name, 'KIA').then(() => setSuggested((s) => s.filter((x) => x !== c))))}>KIA</button>
              <button onClick={() => setSuggested((s) => s.filter((x) => x !== c))}>Skip</button>
            </li>
          ))}
        </ul>
      )}
      {suggested.length === 0 && count > 0 && <p className="muted">Suggestions come only from on-duty crew in this zone, including mobile teams sent here.</p>}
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
            {Object.entries(ship.zones[z].systems).map(([id, s]) => (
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
          {Object.entries(ship.weapons).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, w]) => (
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

function CritsControl({ ship, run, who }: { ship: Ship; run: Run; who: string }) {
  const [name, setName] = useState('')
  const [zone, setZone] = useState<ZoneId>('core')
  const [effect, setEffect] = useState('')
  const [repair, setRepair] = useState('Mechanics (Average)')
  return (
    <section className="panel gm-crits">
      <h2>Critical hits</h2>
      <ul className="crits">
        {ship.crits.map((c, i) => <li key={i}><b>{c.name}</b> ({c.zone}): {c.effect} <button onClick={() => run(act.removeCrit(who, i))}>Repaired</button></li>)}
      </ul>
      <div className="row wrap">
        <input placeholder="Critical hit" value={name} onChange={(e) => setName(e.target.value)} />
        <select value={zone} onChange={(e) => setZone(e.target.value as ZoneId)}>{ZONES.map((z) => <option key={z}>{z}</option>)}</select>
        <input placeholder="Effect" value={effect} onChange={(e) => setEffect(e.target.value)} />
        <input placeholder="Repair check" value={repair} onChange={(e) => setRepair(e.target.value)} />
        <button disabled={!name} onClick={() => run(act.addCrit(who, { name, zone, effect, repair }).then(() => { setName(''); setEffect('') }))}>Add</button>
      </div>
    </section>
  )
}

function CraftControl({ craft, run, who }: { craft: Record<string, Craft>; run: Run; who: string }) {
  return (
    <section className="panel gm-craft">
      <h2>Small craft</h2>
      {Object.entries(craft).filter(([, c]) => hasStats(c)).sort(([a], [b]) => a.localeCompare(b)).map(([id, c]) => (
        <div key={id} className="row wrap craft-row">
          <b>{c.name}</b>
          <span className="muted">HT {c.hullTrauma}/{c.hullThreshold} · SS {c.systemStrain}/{c.strainThreshold}{c.destroyed && ' · DESTROYED'}</span>
          <button onClick={() => run(act.changeCraft(who, id, (x) => ({ ...x, launched: !x.launched }), c.launched ? 'docked' : 'launched'))}>{c.launched ? 'Dock' : 'Launch'}</button>
          <button onClick={() => run(act.damageCraft(who, id, 1, 0))}>Hull +1</button>
          <button onClick={() => run(act.damageCraft(who, id, -1, 0))}>Hull −1</button>
          <button onClick={() => run(act.damageCraft(who, id, 0, 1))}>Strain +1</button>
          <button onClick={() => run(act.damageCraft(who, id, 0, -1))}>Strain −1</button>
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

function Messages({ run }: { run: Run }) {
  const members = useCollection<Member>(at('members'))
  const messages = useCollection<{ text: string }>(at('messages'))
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const players = Object.entries(members ?? {}).filter(([, m]) => m.role === 'player')
  return (
    <section className="panel gm-messages">
      <h2>Messages to players</h2>
      {players.length === 0 && <p className="muted">No players on the crew list yet.</p>}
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

// The last 40 changes, newest first, plus a backup download.
function ChangeLog({ run }: { run: Run }) {
  const [entries, setEntries] = useState<{ id: string; who: string; what: string; at?: { toDate(): Date } }[]>([])
  useEffect(() => onSnapshot(query(collection(db, at('log')), orderBy('at', 'desc'), limit(40)), (s) =>
    setEntries(s.docs.map((d) => ({ id: d.id, ...(d.data() as { who: string; what: string; at?: { toDate(): Date } }) })))), [])
  return (
    <section className="panel gm-log">
      <h2>Change log <button onClick={() => run(act.downloadBackup('campaign'))}>Download backup</button></h2>
      <ul className="log-list">
        {entries.map((e) => (
          <li key={e.id}><span className="muted">{e.at?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) ?? '…'}</span> <b>{e.who}</b> {e.what}</li>
        ))}
      </ul>
    </section>
  )
}
