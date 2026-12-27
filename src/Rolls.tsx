import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, serverTimestamp, writeBatch, type Timestamp } from 'firebase/firestore'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { at } from './campaign'
import { db } from './firebase'
import { playSound, useSoundFeed } from './sound'
import { describe, roll, usesDice, summary, tally, type Die, type RollResult } from './rules/roller'

// The table's shared dice. Every roll in the app goes through here: it adds the dice set in
// the sidebar, rolls, and saves the result so everyone sees it. A secret roll is saved under
// /gm, which players can't read.
interface Roll { at: Timestamp; by: string; player: string; who: string; what: string; faces: { die: Die; face: string }[]; damage: number | null; sound?: string }
type Shown = Roll & { id: string; secret: boolean; result: RollResult }
export type RollIt = (who: string, what: string, dice: Die[], damage?: number, sound?: string, hidden?: boolean) => void

const SHOWN = 30
const DOCK_WIDTH = 1200
const RollContext = createContext<RollIt>(() => {})
export const useRoll = () => useContext(RollContext)

const EXTRAS: [Die, string][] = [['p', 'Difficulty'], ['r', 'Challenge'], ['b', 'Boost'], ['s', 'Setback'], ['g', 'Ability'], ['y', 'Proficiency'], ['w', 'Force']]
const NONE: Record<Die, number> = { p: 0, r: 0, b: 0, s: 0, g: 0, y: 0, w: 0 }

function useFeed(path: string, enabled: boolean) {
  const [list, setList] = useState<(Roll & { id: string })[]>([])
  useEffect(() => {
    if (!enabled) return
    return onSnapshot(query(collection(db, at(path)), orderBy('at', 'desc'), limit(SHOWN)), (s) =>
      setList(s.docs.map((d) => ({ ...(d.data({ serverTimestamps: 'estimate' }) as Roll), id: d.id }))), () => setList([]))
  }, [path, enabled])
  return list
}

export function RollTable({ email, player, isGM, children }: { email: string; player: string; isGM: boolean; children: ReactNode }) {
  const [extra, setExtra] = useState(NONE)
  const [secret, setSecret] = useState(false)
  const [open, setOpen] = useState(() => window.innerWidth >= DOCK_WIDTH)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  useSoundFeed()
  const shared = useFeed('rolls', true)
  const hidden = useFeed('gm/rolls/list', isGM)
  const rolls = useMemo<Shown[]>(() => [...shared.map((r) => ({ ...r, secret: false })), ...hidden.map((r) => ({ ...r, secret: true }))]
    .sort((a, b) => b.at.toMillis() - a.at.toMillis()).slice(0, SHOWN).map((r) => ({ ...r, result: tally(r.faces) })), [shared, hidden])

  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const pool = EXTRAS.flatMap(([d]) => Array<Die>(extra[d]).fill(d))
  const play = (sound: string) => { playSound(sound).catch((e) => console.warn('Sound not sent:', e)) }
  // A secret roll makes no sound, since that would give it away. It keeps the sound for "Show everyone".
  const rollIt: RollIt = (who, what, dice, damage, sound, hidden) => {
    const hide = isGM && (secret || !!hidden)
    run(addDoc(collection(db, at(hide ? 'gm/rolls/list' : 'rolls')), {
      at: serverTimestamp(), by: email, player, who, what, faces: roll([...dice, ...pool]).faces, damage: damage ?? null,
      ...(hide && sound ? { sound } : {}),
    }))
    if (sound && !hide) play(sound)
  }
  const reveal = (r: Shown) => {
    const batch = writeBatch(db)
    batch.set(doc(db, at(`rolls/${r.id}`)), { at: serverTimestamp(), by: r.by, player: r.player, who: r.who, what: r.what, faces: r.faces, damage: r.damage })
    batch.delete(doc(db, at(`gm/rolls/list/${r.id}`)))
    run(batch.commit().then(() => { if (r.sound) play(r.sound) }))
  }
  const title = (r: Roll) => (r.who === r.player ? r.what : `${r.who}: ${r.what}`)
  const latest = rolls[0]

  return (
    <RollContext.Provider value={rollIt}>
      <div className={`shell ${open ? 'docked' : 'with-bar'}`}>{children}</div>
      {!open && (
        <button className="roll-bar" onClick={() => setOpen(true)}>
          <b>Rolls{pool.length > 0 && ` · ${pool.length} extra dice set`}{isGM && secret && ' · SECRET'}</b>
          {latest && <span>{title(latest)}: <em className={latest.result.succeeded ? 'ok-text' : 'bad-text'}>{summary(latest.result, latest.damage)}</em></span>}
        </button>
      )}
      {open && (
        <aside className="roll-side">
          <h2>Rolls <button onClick={() => setOpen(false)}>Hide</button></h2>
          <p className="muted small">These dice are added to every roll you make:</p>
          {EXTRAS.map(([d, label]) => (
            <div key={d} className="stepper"><i className={`die die-${d}`} /><span>{label}</span>
              <button aria-label={`Less ${label}`} disabled={extra[d] === 0} onClick={() => setExtra((x) => ({ ...x, [d]: Math.min(6, Math.max(0, x[d] - 1)) }))}>−</button><b>{extra[d]}</b>
              <button aria-label={`More ${label}`} disabled={extra[d] === 6} onClick={() => setExtra((x) => ({ ...x, [d]: Math.min(6, Math.max(0, x[d] + 1)) }))}>+</button></div>
          ))}
          <div className="row wrap">
            <button disabled={!pool.length} onClick={() => rollIt(player, 'Dice', [])}>Roll just these</button>
            <button disabled={!pool.length} onClick={() => setExtra(NONE)}>Clear</button>
          </div>
          {isGM && <label className={secret ? 'warn-text' : ''}><input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} /> Roll in secret (only you see it)</label>}
          {error && <p className="bad-text">{error}</p>}
          <ul className="feed">
            {rolls.length === 0 && <li className="muted">No rolls yet. Click any skill, weapon or team roll.</li>}
            {rolls.map((r) => (
              <li key={r.id} className={r.secret ? 'secret' : ''}>
                <div className="feed-head"><small>{r.player}{r.secret && ' · SECRET'}</small><small>{r.at.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></div>
                <b>{title(r)}</b>
                <span className="pool">{r.faces.map((f, i) => <i key={i} className={`die die-${f.die}`} title={f.face ? describe(tally([f])) : 'blank'} />)}</span>
                <div className={r.result.succeeded || !usesDice(r.faces, 'gyprbs') ? 'ok-text' : 'bad-text'}>{summary(r.result, r.damage)}</div>
                <button className="copy" onClick={() => navigator.clipboard.writeText(`${r.player} rolled ${title(r)}. ${summary(r.result, r.damage)}`).then(() => setCopied(r.id), () => {})}>{copied === r.id ? 'Copied' : 'Copy result'}</button>
                {r.secret && <><button className="copy" onClick={() => reveal(r)}>Show everyone</button><button className="copy" onClick={() => run(deleteDoc(doc(db, at(`gm/rolls/list/${r.id}`))))}>Delete</button></>}
              </li>
            ))}
          </ul>
        </aside>
      )}
    </RollContext.Provider>
  )
}

export function DicePool({ dice }: { dice: Die[] }) {
  return <span className="pool" title={dice.join('')}>{dice.map((d, i) => <i key={i} className={`die die-${d}`} />)}</span>
}
