import { useGuest } from './guest'
import { useState } from 'react'
import * as act from './actions'
import type { Member, Pick, Thread } from './model'
import { fillBoxes } from './rules/logistics'

// Downtime threads (design plan, section 3.5). Players see OPEN and RESOLVED threads, pick one
// and say how they work on it. The GM records the result by filling boxes.
// GM-only notes about threads stay in the vault, never here.
export function Threads({ threads, picks, members, email, isGM, who }: {
  threads: Record<string, Thread>; picks: Record<string, Pick>; members: Record<string, Member> | undefined
  email: string; isGM: boolean; who: string
}) {
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const guest = useGuest()
  const mine = picks[email]
  const [approach, setApproach] = useState(mine?.approach ?? '')
  const list = Object.entries(threads).sort(([, a], [, b]) => a.order - b.order)

  return (
    <div className="board">
      {error && <div className="panel error-bar">{error}</div>}
      <section className="panel threads">
        <h2>Downtime threads</h2>
        {list.map(([id, t]) => {
          const pickers = Object.entries(picks).filter(([, p]) => p.thread === id)
          return (
            <div key={id} className={`thread ${t.status.toLowerCase()} ${mine?.thread === id ? 'picked' : ''}`}>
              <div className="team-head">
                <span><span className="muted">{t.code}</span> <b>{t.title}</b> <small className="muted inline">{t.type}</small></span>
                <span className="boxes" title={`${t.filled} of ${t.needed}`}>{'■'.repeat(t.filled)}{'□'.repeat(Math.max(0, t.needed - t.filled))}</span>
              </div>
              <p>{t.known}</p>
              <p className="muted">Ways to pull on it: {t.ways}</p>
              {pickers.length > 0 && <p className="pickers">{pickers.map(([e, p]) => <span key={e}><b>{p.name}</b>: {p.approach}{isGM && <button onClick={() => run(act.clearPick(e))}>Clear</button>}</span>)}</p>}
              <div className="row wrap">
                {t.status === 'RESOLVED' && <em className="ok-text">RESOLVED</em>}
                {t.status === 'HIDDEN' && <em className="muted">HIDDEN from players</em>}
                {!isGM && !guest && t.status === 'OPEN' && mine?.thread !== id && (
                  <button onClick={() => run(act.pickThread(email, { thread: id, approach, name: who }))}>Work on this thread</button>
                )}
                {isGM && <>
                  <button onClick={() => run(act.changeThread(who, id, (x) => ({ ...x, filled: fillBoxes(x.filled, x.needed, 1).filled }), 'box filled'))}>Fill a box</button>
                  <button onClick={() => run(act.changeThread(who, id, (x) => ({ ...x, filled: fillBoxes(x.filled, x.needed, -1).filled }), 'box cleared'))}>Clear a box</button>
                  <select value={t.status} onChange={(e) => run(act.changeThread(who, id, (x) => ({ ...x, status: e.target.value as Thread['status'] }), `status ${e.target.value}`))}>
                    <option>OPEN</option><option>RESOLVED</option><option>HIDDEN</option>
                  </select>
                </>}
              </div>
            </div>
          )
        })}
      </section>
      {!isGM && !guest && (
        <section className="panel my-pick">
          <h2>My downtime pick</h2>
          <p>{mine ? <>Working on <b>{threads[mine.thread]?.title ?? mine.thread}</b>.</> : 'Pick one thread to work on between episodes.'}</p>
          <label className="column">How are you working on it?
            <textarea rows={4} value={approach} onChange={(e) => setApproach(e.target.value)} placeholder="For example: slicing the station's shipping logs to see who changed the route" />
          </label>
          <div className="row">
            {mine && <button className="primary" onClick={() => run(act.pickThread(email, { ...mine, approach, name: who }))}>Save write-up</button>}
            {mine && <button onClick={() => run(act.clearPick(email))}>Drop pick</button>}
          </div>
          <p className="muted">The GM rolls with you at the table and records the result.</p>
        </section>
      )}
      {isGM && members && (
        <section className="panel my-pick">
          <h2>Who hasn't picked</h2>
          {Object.entries(members).filter(([e, m]) => m.role === 'player' && !picks[e]).map(([e, m]) => <p key={e}>{m.name}</p>)}
        </section>
      )}
    </div>
  )
}
