import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, serverTimestamp, writeBatch, Timestamp } from 'firebase/firestore'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BottomSheet } from './BottomSheet'
import { spendDestiny, type Destiny } from './actions'
import { useCollection, useDoc } from './data'
import { DestinyPool, mayRoll, rollForDestiny } from './Destiny'
import { at } from './campaign'
import { db } from './firebase'
import { playSound, QuietContext, useSoundFeed } from './sound'
import { usePhone } from './usePhone'
import { type Asking, RollWindow } from './RollWindow'
import { Faces, Hints, Net } from './Symbols'
import { PassDice, WaitingDice } from './Pass'
import { PassContext, type Purse } from './passContext'
import { diceIn, joins, type Moment, type Passed, sideOf, type Sides, usedText, waitingFor } from './rules/passed'
import { canSpend, type Setting } from './rules/hints'
import { isScore, type RealDie, roll, scoreText, settle, usesDice, tally, upgrade, type Die, type RollResult } from './rules/roller'

// The table's shared dice. Every roll in the app goes through here: it adds the dice set in
// the sidebar, rolls, and saves the result so everyone sees it. A secret roll is saved under
// /gm, which players can't read.
interface Roll { at: Timestamp; player: string; who: string; what: string; faces: { die: Die; face: string }[]; damage: number | null; sound?: string }
type Shown = Roll & { id: string; secret: boolean; result: RollResult }
type Mine = { id?: string; score?: boolean; title: string; result: RollResult; damage: number | null; secret: boolean }
// `own`: the window that asked for the roll spends its results itself, so the dice tray doesn't offer to.
export type RollIt = (who: string, what: string, dice: Die[], damage?: number, sound?: string, hidden?: boolean, onResult?: (r: RollResult) => void, own?: boolean) => void

const SHOWN = 30
const DOCK_WIDTH = 1200
// Tells the table about something rolled another way, such as a critical injury.
type Announce = (who: string, what: string, hidden?: boolean) => void
export const AnnounceContext = createContext<Announce>(() => {})
export const useAnnounce = () => useContext(AnnounceContext)
export const RollContext = createContext<RollIt>(() => {})
export const useRoll = () => useContext(RollContext)
const TrayContext = createContext<{ setOpen: (open: boolean) => void; extra: number; destiny: (() => void) | null }>({ setOpen: () => {}, extra: 0, destiny: null })
export const useTray = () => useContext(TrayContext)

// Opens the roll window with these dice in it, so whoever is rolling can change them first.
export const AskContext = createContext<(a: Asking) => void>(() => {})
export const useAsk = () => useContext(AskContext)

export const EXTRAS: [RealDie, string][] = [['p', 'Difficulty'], ['r', 'Challenge'], ['b', 'Boost'], ['s', 'Setback'], ['g', 'Ability'], ['y', 'Proficiency'], ['w', 'Force']]
const NONE: Record<RealDie, number> = { p: 0, r: 0, b: 0, s: 0, g: 0, y: 0, w: 0 }

// Force dice alone neither succeed nor fail.
const tone = (r: Shown) => (!usesDice(r.faces, 'gyprbs') || isScore(r.what) ? '' : r.result.succeeded ? 'ok-text' : 'bad-text')

function useFeed(path: string, enabled: boolean) {
  const [list, setList] = useState<(Roll & { id: string })[]>([])
  useEffect(() => {
    if (!enabled) return
    return onSnapshot(query(collection(db, at(path)), orderBy('at', 'desc'), limit(SHOWN)), (s) =>
      setList(s.docs.map((d) => ({ ...(d.data({ serverTimestamps: 'estimate' }) as Roll), id: d.id }))), () => setList([]))
  }, [path, enabled])
  return list
}

export function RollTable({ player, isGM, players, guest, fights, sidesOf, momentFor, sceneFor, children }: { sidesOf: (who: string) => Sides; momentFor: (who: string) => Moment | null; sceneFor: (who: string) => string; guest: boolean; fights: Setting[]; player: string; isGM: boolean; players: number; children: ReactNode }) {
  const [extra, setExtra] = useState(NONE)
  const [secret, setSecret] = useState(false)
  // Dice set in the tray join one roll, then go, unless they're kept.
  const [keepDice, setKeepDice] = useState(false)
  const [open, setOpen] = useState(() => window.innerWidth >= DOCK_WIDTH)
  const [error, setError] = useState('')
  // On a phone, your latest roll pops up for a few seconds, then shrinks to the strip above the tabs.
  const [mine, setMine] = useState<Mine | null>(null)
  const [pop, setPop] = useState(false)
  // What your latest roll has left to pass to someone else, until you roll again.
  const [gift, setGift] = useState<{ id: string; from: string; secret: boolean; purse: Purse } | null>(null)
  useEffect(() => { if (!pop) return; const t = setTimeout(() => setPop(false), 7000); return () => clearTimeout(t) }, [pop, mine])
  // The new result is at the top of the tray, which may be scrolled down to older rolls.
  useEffect(() => { document.querySelector('.sheet-up-body')?.scrollTo({ top: 0 }) }, [mine])
  useSoundFeed()
  const shared = useFeed('rolls', true)
  const hidden = useFeed('gm/rolls/list', isGM)
  // A guest's rolls are only for them: they show in their own list and are never saved.
  const passed = useCollection<Passed>(at('passed'))
  const waiting = useMemo(() => Object.entries(passed ?? {}).map(([id, p]) => ({ ...p, id })), [passed])
  const passing = useMemo(() => {
    const side = (who: string) => sideOf(sidesOf(who), who, isGM)
    return { list: waiting, sidesOf, player, turnOf: (who: string) => momentFor(who)?.turn ?? '', sceneFor, sideOf: side, comingTo: (who: string) => waitingFor(waiting, who, side(who), momentFor(who), sceneFor(who)) }
  }, [waiting, sidesOf, player, isGM, momentFor, sceneFor])
  // A guest's practice rolls don't use up anyone's dice.
  const coming = (who: string, what: string, dice: Die[]) => (!guest && joins(what, dice) ? passing.comingTo(who) : [])
  const [practice, setPractice] = useState<(Roll & { id: string })[]>([])
  const keep = (who: string, what: string, faces: RollResult['faces'], damage: number | null) =>
    setPractice((l) => [{ id: `practice-${Date.now()}-${l.length}`, at: Timestamp.now(), player, who, what, faces, damage }, ...l].slice(0, SHOWN))
  const rolls = useMemo<Shown[]>(() => [...shared.map((r) => ({ ...r, secret: false })), ...hidden.map((r) => ({ ...r, secret: true })), ...practice.map((r) => ({ ...r, secret: true }))]
    .sort((a, b) => b.at.toMillis() - a.at.toMillis()).slice(0, SHOWN).map((r) => ({ ...r, result: tally(r.faces) })), [shared, hidden, practice])

  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const pool = EXTRAS.flatMap(([d]) => Array<RealDie>(extra[d]).fill(d))
  const play = (sound: string) => { playSound(sound).catch((e) => console.warn('Sound not sent:', e)) }
  const destinyPool = useDoc<Destiny>(at('settings/destiny'))
  const side = isGM ? 'dark' : 'light'
  const [arm, setArm] = useState(false)
  const armed = arm && !guest && !!destinyPool && destinyPool[side] > 0
  // A secret roll makes no sound, since that would give it away. It keeps the sound for "Show everyone".
  const rollIt: RollIt = (who, what, dice, ...more) => rollThese(who, what, [...dice, ...pool, ...diceIn(coming(who, what, [...dice, ...pool]))], ...more)
  // The same, for a pool that already has the tray's dice and any passed ones in it.
  const rollThese: RollIt = (who, what, all, damage, sound, hidden, onResult, own) => {
    const using = coming(who, what, all)
    const finish = (faces: Die[], name: string) => {
      const { cleared, eased } = settle(faces), talents = [cleared && `${cleared} setback removed`, eased && `${eased} easier`, usedText(using)].filter(Boolean).join(', ')
      const label = talents ? `${name} (${talents})` : name
      const hide = guest || (isGM && (secret || !!hidden))
      const result = roll(faces)
      const saved = doc(collection(db, at(hide ? 'gm/rolls/list' : 'rolls')))
      setMine({ id: saved.id, score: isScore(what), title: who === player ? label : `${who}: ${label}`, result, damage: damage ?? null, secret: hide })
      setPop(true)
      if (!keepDice) setExtra(NONE)
      if (guest) { keep(who, label, result.faces, damage ?? null); onResult?.(result); return }
      setGift(own || isScore(what) || !canSpend(result) ? null : { id: saved.id, from: who, secret: hide, purse: { advantage: result.advantage, triumph: result.triumph } })
      const batch = writeBatch(db)
      batch.set(saved, {
        at: serverTimestamp(), player, who, what: label, faces: result.faces, damage: damage ?? null,
        ...(hide && sound ? { sound } : {}),
      })
      for (const p of using) batch.delete(doc(db, at(`passed/${p.id}`)))
      run(batch.commit())
      if (sound && !hide) play(sound)
      onResult?.(result)
    }
    // The point is spent first, so two people can't both use the last one.
    if (armed && all.some((d) => d === 'g' || d === 'y')) { setArm(false); run(spendDestiny(side, player).then(() => finish(upgrade(all), `${what} (destiny)`))) }
    else finish(all, what)
  }
  const announce: Announce = (who, what, hidden) => {
    const hide = guest || (isGM && (secret || !!hidden))
    setMine({ title: `${who}: ${what}`, result: tally([]), damage: null, secret: hide }); setPop(true)
    if (guest) { keep(who, what, [], null); return }
    run(addDoc(collection(db, at(hide ? 'gm/rolls/list' : 'rolls')), { at: serverTimestamp(), player, who, what: what.slice(0, 200), faces: [], damage: null }))
  }
  const reveal = (r: Shown) => {
    const batch = writeBatch(db)
    batch.set(doc(db, at(`rolls/${r.id}`)), { at: serverTimestamp(), player: r.player, who: r.who, what: r.what, faces: r.faces, damage: r.damage })
    batch.delete(doc(db, at(`gm/rolls/list/${r.id}`)))
    run(batch.commit().then(() => { if (r.sound) play(r.sound) }))
  }
  // Everyone sees a destiny roll, even when the GM has secret rolls on.
  const showDestiny = (result: RollResult) => {
    setMine({ title: 'Destiny', result, damage: null, secret: false }); setPop(true)
    run(addDoc(collection(db, at('rolls')), { at: serverTimestamp(), player, who: player, what: 'Destiny', faces: result.faces, damage: null }))
  }
  const destiny = destinyPool !== undefined && !guest && <DestinyPool pool={destinyPool} player={player} isGM={isGM} players={players} armed={armed} onArm={setArm} onRolled={showDestiny} run={run} />
  const canJoin = !guest && mayRoll(destinyPool, player, isGM)
  const title = (r: Roll) => (r.who === r.player ? r.what : `${r.who}: ${r.what}`)
  const latest = rolls[0]

  // Attacks get the hints for the kind of fight that's on.
  const settings = (damage: number | null): Setting[] => (damage === null ? ['any'] : fights.length ? fights : ['fight'])
  const phone = usePhone()
  const [asking, setAsking] = useState<Asking | null>(null)
  const secretBox = isGM && <label className={`secret-box ${secret ? 'warn-text' : ''}`}><input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} /> Roll in secret (only you see it)</label>
  const keepBox = <label className="secret-box"><input type="checkbox" checked={keepDice} onChange={(e) => setKeepDice(e.target.checked)} /> Keep these dice for every roll</label>
  // On a phone it's under the big result, and not again in the list.
  const pass = (id: string | undefined) => gift && gift.id === id && <PassDice key={gift.id} from={gift.from} secret={gift.secret} purse={gift.purse} onPay={(purse) => setGift({ ...gift, purse })} />
  const feed = (
    <ul className="feed">
      {rolls.length === 0 && <li className="muted">No rolls yet. {phone ? 'Tap' : 'Click'} any skill, weapon or team roll.</li>}
      {rolls.map((r) => (
        <li key={r.id} className={r.secret ? 'secret' : ''}>
          <div className="feed-head"><small>{r.player}{r.secret && (guest ? ' · ONLY YOU SEE THIS' : ' · SECRET')}</small><small>{r.at.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></div>
          <b>{title(r)}</b>
          <Faces faces={r.faces} />
          <div className={tone(r)}><Line r={r} /></div>
          <Hints r={r.result} where={settings(r.damage)} />
          {!(phone && mine?.id === r.id) && pass(r.id)}
          {r.secret && !guest && <><button className="copy" onClick={() => reveal(r)}>Show everyone</button><button className="copy" onClick={() => run(deleteDoc(doc(db, at(`gm/rolls/list/${r.id}`))))}>Delete</button></>}
        </li>
      ))}
    </ul>
  )
  const add = (d: RealDie, by: number) => setExtra((x) => ({ ...x, [d]: Math.min(6, Math.max(0, x[d] + by)) }))
  const tray = useMemo(() => ({ setOpen, extra: Object.values(extra).reduce((a, b) => a + b, 0), destiny: canJoin ? () => run(rollForDestiny(player, showDestiny)) : null }), [extra, canJoin, player])

  return (
    <RollContext.Provider value={rollIt}>
     <AnnounceContext.Provider value={announce}>
     <QuietContext.Provider value={guest || (isGM && secret)}>
     <TrayContext.Provider value={tray}>
     <AskContext.Provider value={setAsking}>
     <PassContext.Provider value={passing}>
      <div className={`shell ${phone ? 'on-phone' : open ? 'docked' : 'with-bar'}`}>{children}</div>
      {phone && !open && (pop || error
        ? <div className="roll-pop" role="status">
            <button className="roll-pop-main" onClick={() => { setPop(false); setOpen(true) }}>
              {error ? <span className="bad-text">That roll didn't save: {error}</span> : mine && <BigResult r={mine} guest={guest} />}</button>
            <button aria-label="Dismiss" onClick={() => { setPop(false); setError('') }}>✕</button>
          </div>
        : (latest || pool.length > 0 || armed) && (
          <button className="roll-strip" onClick={() => setOpen(true)}>
            {pool.length > 0 && <b>+{pool.length} dice</b>}{armed && <b className="ok-text">DESTINY</b>}{isGM && secret && <b className="warn-text">SECRET</b>}
            {latest && <span>{latest.faces.length > 0 && <><em className={tone(latest)}><Line r={latest} short /></em> · </>}{title(latest)}</span>}
          </button>))}
      {phone && open && (
        <BottomSheet title="Dice" onClose={() => setOpen(false)} footer={<>
          <button disabled={!pool.length} onClick={() => setExtra(NONE)}>Clear</button>
          <button className="primary roll-now" disabled={!pool.length} onClick={() => rollIt(player, 'Dice', [])}>{pool.length ? `Roll ${pool.length} ${pool.length === 1 ? 'die' : 'dice'}` : 'Tap dice to add them'}</button></>}>
          {error && <p className="bad-text">{error}</p>}
          <div role="status">{mine && <div className="tray-result"><BigResult r={mine} guest={guest} /><Hints r={mine.result} where={settings(mine.damage)} />{pass(mine.id)}</div>}</div>
          <WaitingDice run={run} />
          {destiny}
          <div className="dice-grid">
            {EXTRAS.map(([d, label]) => (
              <button key={d} disabled={extra[d] === 6} aria-label={`Add ${label}, ${extra[d]} set`} onClick={() => add(d, 1)}><i className={`big-die die-${d}`} />{label}{extra[d] > 0 && <b className="badge">{extra[d]}</b>}</button>
            ))}
          </div>
          <div className="dice-set">
            {pool.length === 0 ? <span className="muted">Dice you add here also join your next skill, weapon or team roll.</span>
              : pool.map((d, i) => <button key={i} aria-label={`Remove ${EXTRAS.find(([k]) => k === d)?.[1]}`} onClick={() => add(d, -1)}><i className={`big-die die-${d}`} /></button>)}
          </div>
          {pool.length > 0 && <p className="muted small">Tap a die above to remove it. These also join {keepDice ? 'every skill, weapon and team roll until you clear them' : 'your next skill, weapon or team roll'}.</p>}
          {keepBox}
          {secretBox}
          <h3>Recent rolls</h3>
          {feed}
        </BottomSheet>
      )}
      {!phone && !open && (
        <button className="roll-bar" onClick={() => setOpen(true)}>
          <b>Rolls{pool.length > 0 && ` · ${pool.length} extra dice set`}{armed && ' · DESTINY'}{isGM && secret && ' · SECRET'}</b>
          {latest && <span>{title(latest)}{latest.faces.length > 0 && ': '}<em className={tone(latest)}><Line r={latest} short /></em></span>}
        </button>
      )}
      {!phone && open && (
        <aside className="roll-side">
          <h2>Rolls <button onClick={() => setOpen(false)}>Hide</button></h2>
          {destiny}
          <p className="muted small">These dice are added to {keepDice ? 'every roll you make' : 'your next roll'}:</p>
          {EXTRAS.map(([d, label]) => (
            <div key={d} className="stepper"><i className={`die die-${d}`} /><span>{label}</span>
              <button aria-label={`Less ${label}`} disabled={extra[d] === 0} onClick={() => add(d, -1)}>−</button><b>{extra[d]}</b>
              <button aria-label={`More ${label}`} disabled={extra[d] === 6} onClick={() => add(d, 1)}>+</button></div>
          ))}
          <div className="row wrap">
            <button disabled={!pool.length} onClick={() => rollIt(player, 'Dice', [])}>Roll just these</button>
            <button disabled={!pool.length} onClick={() => setExtra(NONE)}>Clear</button>
          </div>
          {keepBox}
          {secretBox}
          {error && <p className="bad-text">{error}</p>}
          <WaitingDice run={run} />
          {feed}
        </aside>
      )}
      {asking && <RollWindow ask={asking} isGM={isGM} tray={pool} passed={diceIn(coming(asking.who, asking.what, asking.dice))} secret={asking.hidden ? <p className="warn-text small">Only you see this roll.</p> : secretBox}
        destiny={destinyPool && !guest && destinyPool.light + destinyPool.dark > 0 ? { left: destinyPool[side], side, armed, onArm: setArm } : null} onClose={() => setAsking(null)}
        onRoll={(dice, what, hidden) => { setAsking(null); setOpen((o) => o && !phone); rollThese(asking.who, what, dice, asking.damage, asking.sound, asking.hidden || hidden) }} />}
     </PassContext.Provider>
     </AskContext.Provider>
     </TrayContext.Provider>
     </QuietContext.Provider>
     </AnnounceContext.Provider>
    </RollContext.Provider>
  )
}

// One line for the feed: success or failure, the net symbols, and any damage.
function Line({ r, short }: { r: Shown; short?: boolean }) {
  if (!r.faces.length) return null
  const check = usesDice(r.faces, 'gyprbs')
  if (isScore(r.what)) return <>{scoreText(r.result)}</>
  return <>{check && `${r.result.succeeded ? 'Success' : 'Failure'} `}<Net r={r.result} short={short} />{check && r.result.succeeded && r.damage !== null && ` · ${r.damage + r.result.success} damage`}</>
}

// Your own roll, large enough to read across a table.
function BigResult({ r, guest }: { r: Mine; guest: boolean }) {
  const only = guest ? 'ONLY YOU SEE THIS' : 'SECRET'
  const force = !usesDice(r.result.faces, 'gyprbs')
  if (!r.result.faces.length) return <span className="big-result">{r.secret && <small>{only}</small>}<strong>{r.title}</strong></span>
  return (
    <span className="big-result">
      <small>{r.title}{r.secret && ` · ${only}`}</small>
      {r.score ? <strong>{scoreText(r.result)}</strong> : <><strong className={force ? '' : r.result.succeeded ? 'ok-text' : 'bad-text'}>{force ? 'Force' : r.result.succeeded ? 'Success' : 'Failure'}{r.damage !== null && r.result.succeeded && ` · ${r.damage + r.result.success} damage`}</strong>
      <Net r={r.result} /></>}
      <Faces faces={r.result.faces} big />
    </span>
  )
}

// Shown on every page until the player has rolled for the session's destiny pool.
export function DestinyCall() {
  const { destiny } = useTray()
  const [busy, setBusy] = useState(false)
  if (!destiny) return null
  return <div className="gm-message lent"><span><b>New session.</b> Roll one Force die for the destiny pool.</span> <button className="primary" disabled={busy} onClick={() => { setBusy(true); destiny(); setTimeout(() => setBusy(false), 3000) }}>Roll for destiny</button></div>
}

export function DicePool({ dice }: { dice: Die[] }) {
  return <span className="pool" title={settle(dice).dice.join('')}>{settle(dice).dice.map((d, i) => <i key={i} className={`die die-${d}`} />)}</span>
}
