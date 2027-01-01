import { initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, doc, getFirestore, onSnapshot } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { firebaseConfig, useEmulators } from '../firebaseConfig'
import { readCode, type TableFight, type TableRoll, type TableSide, type TableView } from '../rules/table'
import { saveRoomCode, useRoomCode } from './room'

// A small page shown inside an Owlbear Rodeo room. It has no sign-in and only reads one record.
const db = getFirestore(initializeApp(firebaseConfig))
if (useEmulators) connectFirestoreEmulator(db, '127.0.0.1', 8080)

type Feed = { view: TableView; at: Date | null } | 'off' | 'error' | undefined

function useFeed(code: string | null | undefined): Feed {
  const [got, setGot] = useState<{ code: string; feed: Feed }>()
  useEffect(() => {
    const c = code && readCode(code)
    if (!code || !c) return
    const put = (feed: Feed) => setGot({ code, feed })
    return onSnapshot(doc(db, `campaigns/${c.campaign}/tableFeeds/${c.feed}`), (s) => {
      if (!s.exists()) { put('off'); return }
      try { put({ view: JSON.parse(s.get('data')), at: s.get('at')?.toDate() ?? null }) } catch { put('error') }
    }, () => put('error'))
  }, [code])
  return got && got.code === code ? got.feed : undefined
}

export function Panel() {
  const { code, isGM, inRoom } = useRoomCode()
  const feed = useFeed(code)
  const [changing, setChanging] = useState(false)
  if (code === undefined) return <p className="muted">Connecting to the room…</p>
  if (code === null || changing) return isGM ? <Setup had={!!code} onDone={() => setChanging(false)} /> : <p className="muted">{inRoom ? "The GM hasn't connected this room to the campaign yet." : 'Open this panel inside an Owlbear Rodeo room.'}</p>
  const change = isGM && <button className="small-button" onClick={() => setChanging(true)}>Change code</button>
  if (!readCode(code)) return <><p className="bad-text">That code isn't right.</p>{change}</>
  if (!feed) return <p className="muted">Loading…</p>
  if (feed === 'off') return <><p className="muted">This panel is turned off. The GM can turn it on again in the app and paste in the new code.</p>{change}</>
  if (feed === 'error') return <><p className="bad-text">The panel can't reach the campaign right now.</p>{change}</>
  const { view, at } = feed
  return (
    <main>
      <header><h1>{view.title}</h1><a href={`${import.meta.env.BASE_URL}?campaign=${encodeURIComponent(readCode(code)!.campaign)}`} target="_blank" rel="noreferrer">Open the app</a></header>
      {view.scene && <p className="scene-name">{view.scene}</p>}
      {view.fight && <Fight f={view.fight} />}{view.ships && <Fight f={view.ships} ships />}{!view.fight && !view.ships && <p className="muted">No fight right now.</p>}
      {!!view.here?.length && <><h2>{view.fight ? 'Also here' : "Who's here"}</h2><ul className="side">{view.here.map((n, i) => <li key={i}><b>{n}</b></li>)}</ul></>}
      <h2>Dice</h2>
      {view.rolls.length === 0 && <p className="muted">No rolls yet.</p>}
      <ul className="rolls">{view.rolls.map((r) => <Roll key={r.id} r={r} />)}</ul>
      <footer className="muted">{at && `Updated ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`} {change}</footer>
    </main>
  )
}

function Fight({ f, ships }: { f: TableFight; ships?: boolean }) {
  return (
    <>
      <h2>{ships ? 'Ship turn order' : 'Turn order'} <span>Round {f.round}</span></h2>
      {f.order.length === 0 && <p className="muted">Nobody has rolled initiative yet.</p>}
      <ol className="turns">{f.order.map((s, i) => (
        <li key={i} className={`${s.side}${s.now ? ' now' : ''}${s.done || s.down ? ' done' : ''}`} aria-current={s.now || undefined}>
          <b>{s.name}</b>{s.roll && s.roll !== s.name && <small className="muted">{s.roll}'s roll</small>}{(s.down || s.done) && <small className="muted">{s.down ? 'down' : 'done'}</small>}
        </li>))}</ol>
      {f.allies.length > 0 && <Side title={ships ? 'Flying with you' : 'On your side'} list={f.allies} />}
      {f.foes.length > 0 && <Side title={ships ? 'Opposing ships' : 'Enemies'} list={f.foes} />}
    </>
  )
}

function Side({ title, list }: { title: string; list: TableSide[] }) {
  return <><h2>{title}</h2><ul className="side">{list.map((x, i) => <li key={i}><b>{x.name}</b><span className={x.down ? 'bad-text' : ''}>{x.state}</span></li>)}</ul></>
}

function Roll({ r }: { r: TableRoll }) {
  return (
    <li><b>{r.title}</b>
      {r.faces && <span className="dice">{[...r.faces].map((d, i) => <i key={i} className={`die die-${d}`} />)}</span>}
      {r.line && <span className={r.good === null ? '' : r.good ? 'ok-text' : 'bad-text'}>{r.line}</span>}
    </li>
  )
}

function Setup({ had, onDone }: { had: boolean; onDone: () => void }) {
  const [text, setText] = useState('')
  const [problem, setProblem] = useState('')
  const save = (code: string | undefined) => { setProblem(''); saveRoomCode(code).then(onDone, () => setProblem("Owlbear didn't save that. Try again.")) }
  return (
    <form onSubmit={(e) => { e.preventDefault(); const c = text.trim(); if (readCode(c)) save(c); else setProblem("That code isn't right. Copy it from the GM control page in the app.") }}>
      <h1>Connect this room</h1>
      <p className="muted">Paste the code from the GM control page in the app. Everyone in this room will see the panel.</p>
      <input aria-label="Code" value={text} onChange={(e) => setText(e.target.value)} />
      {problem && <p className="bad-text" role="alert">{problem}</p>}
      <div className="buttons"><button className="primary">Connect</button>{had && <><button type="button" onClick={onDone}>Cancel</button><button type="button" onClick={() => save(undefined)}>Disconnect</button></>}</div>
    </form>
  )
}
