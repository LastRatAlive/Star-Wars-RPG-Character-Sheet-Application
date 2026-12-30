import { useEffect, useRef, useState } from 'react'
import { at } from './campaign'
import { clearChat, markRead, moveOldMessages, savePeople, sendTo } from './chatActions'
import { useCollection, useDoc } from './data'
import type { Bio, Member } from './model'
import { type Chat, chatId, GM, type Line, MAX_LINE, otherOf, type People, unread } from './rules/chat'
import { usePhone } from './usePhone'

type Chats = Record<string, Chat>

// Runs in the GM's open app: keeps the list of who can be written to, without anyone's email.
export function PeopleEngine({ members, bios }: { members: Record<string, Member> | undefined; bios: Record<string, Bio> | undefined }) {
  const sheets = useCollection<{ owner?: string }>(at('sheets')), saved = useDoc<People>(at('settings/people'))
  useEffect(() => {
    if (!members || !bios || !sheets || saved === undefined) return
    const players = Object.entries(members).filter(([, m]) => m.role === 'player').sort(([, a], [, b]) => a.name.localeCompare(b.name))
    const who = Object.fromEntries(players.map(([email, m]) => [m.name, Object.keys(sheets).filter((id) => sheets[id].owner === email && bios[id]).map((id) => bios[id].name).sort().join(', ')]))
    const names = players.map(([, m]) => m.name)
    if (saved && JSON.stringify([saved.names, names.map((n) => saved.who[n])]) === JSON.stringify([names, names.map((n) => who[n])])) return
    savePeople({ names, who }).catch((e) => console.warn('Player list not saved:', e))
  }, [members, bios, sheets, saved])
  const moved = useRef(false)
  useEffect(() => {
    if (!members || moved.current) return
    moved.current = true
    moveOldMessages(members).catch((e) => console.warn('Old messages not moved:', e))
  }, [members])
  return null
}

const time = (l: Line) => {
  const d = l.at.toDate(), today = d.toDateString() === new Date().toDateString()
  return d.toLocaleString(undefined, today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// A strip on every page for each conversation with something new, with room to answer there.
export function ChatStrips({ chats, me, people, onOpen }: { chats: Chats; me: string; people: People | null | undefined; onOpen: (id: string) => void }) {
  return <>{Object.entries(chats).filter(([, c]) => c.between.includes(me) && unread(c, me).length > 0).map(([id, c]) => <Strip key={id} id={id} chat={c} me={me} people={people} onOpen={() => onOpen(id)} />)}</>
}

function Strip({ id, chat, me, people, onOpen }: { id: string; chat: Chat; me: string; people: People | null | undefined; onOpen: () => void }) {
  const lines = unread(chat, me), other = otherOf(chat, me)
  return (
    <div className="gm-message chat-strip" role="status">
      <div className="chat-new"><b>{nameOf(other, people)}</b>{lines.length > 3 && <small className="muted"> {lines.length} new messages</small>}{lines.slice(-3).map((l, i) => <p key={i} className="pre">{l.text}</p>)}</div>
      <Write me={me} to={other} onDone={() => markRead(id, me, chat.count)} onOpen={onOpen} />
    </div>
  )
}

function Write({ me, to, onDone, onOpen }: { me: string; to: string; onDone?: () => Promise<unknown>; onOpen?: () => void }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const phone = usePhone()
  const run = (p: Promise<unknown>, then?: () => void) => { setBusy(true); setError(''); p.then(then).catch((e) => setError(`Not sent: ${e.message ?? e}`)).finally(() => setBusy(false)) }
  const send = () => { if (text.trim() && !busy) run(sendTo(me, to, text), () => setText('')) }
  return (
    <form className="chat-write" onSubmit={(e) => { e.preventDefault(); send() }}>
      <textarea rows={onOpen ? 1 : 2} aria-label={`Message to ${to}`} placeholder={onOpen ? 'Reply…' : `Message ${to}…`} maxLength={MAX_LINE} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !phone && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
      <button className="primary" disabled={busy || !text.trim()}>Send</button>
      {onDone && <button type="button" disabled={busy} onClick={() => run(onDone())}>Got it</button>}
      {onOpen && <button type="button" onClick={onOpen}>Open</button>}
      {error && <p className="bad-text" role="alert">{error}</p>}
    </form>
  )
}

const nameOf = (n: string, people: People | null | undefined) => (n === GM ? 'The GM' : people?.who[n] ? `${people.who[n]} (${n})` : n)

export function MessagesPage({ chats, me, people, open, setOpen }: {
  chats: Chats; me: string; people: People | null | undefined; open: string | null; setOpen: (id: string | null) => void
}) {
  const isGM = me === GM
  const others = [...(isGM ? [] : [GM]), ...(people?.names ?? []).filter((n) => n !== me)]
  // Someone who has left the campaign keeps their conversation in the list, but can't be written to.
  const gone = Object.values(chats).filter((c) => c.between.includes(me)).map((c) => otherOf(c, me)).filter((n) => !others.includes(n))
  const overheard = isGM ? Object.entries(chats).filter(([, c]) => !c.between.includes(GM)).sort(([, a], [, b]) => (b.list.at(-1)?.at.toMillis() ?? 0) - (a.list.at(-1)?.at.toMillis() ?? 0)) : []
  const row = (id: string, name: string) => {
    const c = chats[id], n = c ? unread(c, me).length : 0, last = c?.list.at(-1)
    return <button key={id} className="note-row" aria-current={open === id} onClick={() => setOpen(id)}><span><b>{name}</b>{n > 0 && <i className="chat-count" aria-label={`${n} new`}>{n}</i>}{last && <small className="muted chat-last">{last.from === me ? 'You: ' : ''}{last.text}</small>}</span>{last && <small className="muted">{time(last)}</small>}</button>
  }
  const mine = [...others, ...gone].find((n) => chatId(me, n) === open), chat = open ? chats[open] : undefined
  const title = mine ? nameOf(mine, people) : chat?.between.map((n) => nameOf(n, people)).join(' and ')
  return (
    <div className={`notes-page ${title ? 'reading' : ''}`}>
      <section className="panel note-list">
        <h2>Messages</h2>
        <small className="muted">{isGM ? 'Players are told that you can read every message.' : 'The GM can read every message, including the ones between players.'}</small>
        {others.length === 0 && <p className="muted">No players yet. Add them on the GM control page.</p>}
        {[...others, ...gone].map((n) => row(chatId(me, n), nameOf(n, people)))}
        {isGM && <><h2>Between players</h2>{overheard.length === 0 && <p className="muted">Nothing yet.</p>}{overheard.map(([id, c]) => row(id, c.between.map((n) => people?.who[n] || n).join(' and ')))}</>}
      </section>
      <section className="panel note-open">
        {!title || !open ? <p className="muted">Pick someone to read or write to.</p>
          : <Talk key={open} id={open} chat={chat} me={me} title={title} to={mine && others.includes(mine) ? mine : null} onBack={() => setOpen(null)} />}
      </section>
    </div>
  )
}

function Talk({ id, chat, me, title, to, onBack }: { id: string; chat: Chat | undefined; me: string; title: string; to: string | null; onBack: () => void }) {
  const count = chat?.count ?? 0, waiting = chat ? unread(chat, me).length : 0
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollTo({ top: end.current.scrollHeight }) }, [count])
  // Only counts as read when the page is really in front of them.
  useEffect(() => {
    if (!waiting) return
    const look = () => { if (document.visibilityState === 'visible') markRead(id, me, count).catch((e) => console.warn('Not marked as read:', e)) }
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [id, me, count, waiting])
  const [sure, setSure] = useState(false), [error, setError] = useState('')
  const clear = () => { setSure(false); clearChat(id).then(onBack).catch((e) => setError(e.message ?? String(e))) }
  return <>
    <h2>{title} <button className="note-back" onClick={onBack}>All messages</button></h2>
    <div className="chat-lines" ref={end} role="log" aria-label={`Messages: ${title}`}>
      {!chat?.list.length && <p className="muted">Nothing yet.</p>}
      {chat?.list.map((l, i) => <div key={i} className={`chat-line ${l.from === me ? 'own' : ''}`}><small className="muted">{l.from === me ? 'You' : l.from === GM ? 'The GM' : l.from} · {time(l)}</small><p className="pre">{l.text}</p></div>)}
    </div>
    {to && <Write me={me} to={to === GM ? 'GM' : to} />}
    {to && me !== GM && to !== GM && <small className="muted">The GM can read this too.</small>}
    {error && <p className="bad-text" role="alert">{error}</p>}
    {me === GM && chat && <div>{sure ? <><button className="bad-text" onClick={clear}>Delete it for everyone</button> <button onClick={() => setSure(false)}>Keep</button></> : <button onClick={() => setSure(true)}>Clear conversation</button>}</div>}
  </>
}
