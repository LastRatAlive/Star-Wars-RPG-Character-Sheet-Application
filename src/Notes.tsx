import { useGuest } from './guest'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as act from './actions'
import { at } from './campaign'
import { useCollection } from './data'
import type { Member } from './model'
import { MAX_TEXT, MAX_TITLE, newestFirst, noteName, outdated, type Note, type SharedNote } from './rules/notes'
import { ABOUT, sharedAbout } from './rules/people'
import { useNotes } from './useCharacters'

type Run = (p: Promise<unknown>) => void
type Open = { space: 'mine' | 'theirs' | 'shared'; id: string }
const newId = () => Math.random().toString(36).slice(2, 14)
const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

// Everyone's own notes, and the notes the table shares. The GM can also read each player's.
export function NotesPage({ email, isGM, who, members }: { email: string; isGM: boolean; who: string; members: Record<string, Member> | undefined }) {
  const guest = useGuest()
  const notes = useNotes(isGM, email)
  const shared = useCollection<SharedNote>(at('sharedNotes'))
  const [open, setOpen] = useState<Open | null>(null)
  const [error, setError] = useState('')
  const run: Run = useCallback((p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }, [])
  if (!notes || !shared) return <p className="loading">Loading notes…</p>
  const own = newestFirst(notes).filter(([, n]) => n.owner === email)
  const others = newestFirst(notes).filter(([, n]) => n.owner !== email)
  const owners = [...new Set(others.map(([, n]) => n.owner))].map((o) => [o, members?.[o]?.name ?? o] as const).sort(([, a], [, b]) => a.localeCompare(b))
  const row = (space: Open['space'], id: string, n: Note | SharedNote, by?: string) => (
    <button key={id} className="note-row" aria-current={open?.id === id ? 'true' : undefined} onClick={() => setOpen({ space, id })}>
      <span>{noteName(n)}</span><small className="muted">{by ? `${by} · ` : 'about' in n && n.about ? 'person · ' : ''}{when(n.at)}</small></button>
  )
  return (
    <div className={`notes-page ${open ? 'reading' : ''}`}>
      {error && <div className="panel error-bar">{error}</div>}
      <section className="panel note-list">
        {!guest && <><h2>My notes <button onClick={() => setOpen({ space: 'mine', id: newId() })}>New note</button></h2>
        <small className="muted">{isGM ? 'Only you can read these.' : 'Only you and the GM can read these.'}</small>
        {own.length === 0 && <p className="muted">Nothing yet.</p>}
        {own.map(([id, n]) => row('mine', id, n))}</>}
        <h2>Shared notes {!guest && <button onClick={() => setOpen({ space: 'shared', id: newId() })}>New shared note</button>}</h2>
        <small className="muted">{guest ? 'Every player can read and edit these. You can read them.' : 'Everyone can read and edit these.'}</small>
        {Object.keys(shared).length === 0 && <p className="muted">Nothing yet.</p>}
        {newestFirst(shared).map(([id, n]) => row('shared', id, n, id.startsWith(ABOUT) ? 'person' : n.author))}
        {isGM && <h2>Players' notes</h2>}
        {isGM && owners.length === 0 && <p className="muted">Nothing yet.</p>}
        {isGM && owners.map(([o, name]) => <div key={o}><h3>{name}</h3>{others.filter(([, n]) => n.owner === o).map(([id, n]) => row('theirs', id, n))}</div>)}
      </section>
      <section className="panel note-open">
        {!open ? <p className="muted">{guest ? 'Pick a note to read it.' : 'Pick a note, or start a new one.'}</p>
          : guest ? <Reader note={shared[open.id]} onBack={() => setOpen(null)} />
          : open.space === 'theirs' ? <Reader note={notes[open.id]} onBack={() => setOpen(null)} />
          : open.space === 'mine' ? <Mine key={open.id} id={open.id} note={notes[open.id]} email={email} who={who} run={run} onBack={() => setOpen(null)} onShared={() => setOpen({ space: 'shared', id: open.id })} />
          : <Shared key={open.id} id={open.id} note={shared[open.id]} email={email} who={who} isGM={isGM} run={run} onOpen={setOpen} />}
      </section>
    </div>
  )
}

// The Notes section of a character sheet when the GM is reading it.
export function PlayerNotes({ owner }: { owner: string }) {
  const notes = useNotes(false, owner)
  if (!notes) return <p className="muted">Loading notes…</p>
  const list = newestFirst(notes)
  return <>{list.length === 0 && <p className="muted">No notes yet.</p>}{list.map(([id, n]) => <details key={id}><summary>{noteName(n)} <small className="muted">{when(n.at)}</small></summary><p className="pre">{n.text}</p></details>)}</>
}

function Reader({ note, onBack }: { note: Note | SharedNote | undefined; onBack: () => void }) {
  return <><h2>{note ? noteName(note) : 'Deleted'} <button className="note-back" onClick={onBack}>All notes</button></h2><p className="pre">{note?.text || <span className="muted">Nothing in it.</span>}</p></>
}

function Fields({ title, text, onChange }: { title: string; text: string; onChange: (title: string, text: string) => void }) {
  return <>
    <input className="note-title" aria-label="Title" placeholder="Title" maxLength={MAX_TITLE} value={title} onChange={(e) => onChange(e.target.value, text)} />
    <textarea aria-label="Note" placeholder="Start writing…" maxLength={MAX_TEXT} value={text} onChange={(e) => onChange(title, e.target.value)} />
  </>
}

function Delete({ onDelete }: { onDelete: () => void }) {
  const [sure, setSure] = useState(false)
  return sure ? <><button className="bad-text" onClick={onDelete}>Delete for good</button><button onClick={() => setSure(false)}>Keep</button></> : <button onClick={() => setSure(true)}>Delete</button>
}

// A private note saves itself shortly after the person stops typing, and when they leave it.
type Words = { title: string; text: string }
function useOwnNote(id: string, note: Note | undefined, email: string, run: Run, about = note?.about) {
  const [edit, setEdit] = useState<Words | null>(null)
  const waiting = useRef<Words | null>(null)
  const flush = useCallback(() => {
    const w = waiting.current
    waiting.current = null
    if (w) run(act.saveNote(id, { owner: email, ...w, at: Date.now(), ...(about ? { about } : {}) }))
  }, [id, email, about, run])
  useEffect(() => {
    const hide = () => { if (document.hidden) flush() }
    document.addEventListener('visibilitychange', hide)
    return () => { document.removeEventListener('visibilitychange', hide); flush() }
  }, [flush])
  useEffect(() => { if (edit) { const t = setTimeout(flush, 1000); return () => clearTimeout(t) } }, [edit, flush])
  const now = edit ?? { title: note?.title ?? '', text: note?.text ?? '' }
  return { now, edit, change: (w: Words) => { waiting.current = w; setEdit(w) }, drop: () => { waiting.current = null } }
}

function Mine({ id, note, email, who, run, onBack, onShared }: { id: string; note: Note | undefined; email: string; who: string; run: Run; onBack: () => void; onShared: () => void }) {
  const { now, edit, change, drop } = useOwnNote(id, note, email, run)
  const saved = !!note && note.title === now.title && note.text === now.text
  const blank = !now.title.trim() && !now.text.trim()
  return <>
    <h2>My note <button className="note-back" onClick={onBack}>All notes</button></h2>
    <Fields {...now} onChange={(title, text) => change({ title, text })} />
    <div className="row wrap"><small className="muted" role="status">{saved ? 'Saved' : edit ? 'Saving…' : 'Saves by itself as you type'}</small>
      <button disabled={blank} title="Moves it to the shared notes" onClick={() => { drop(); run(act.shareNote(id, now, who).then(onShared)) }}>Share with everyone</button>
      {note && <Delete onDelete={() => { drop(); run(act.deleteNote(id)); onBack() }} />}</div>
  </>
}

// One person's private note about someone, shown next to them. `notes` is undefined while loading.
export function AboutNote({ about, name, notes, email, isGM }: { about: string; name: string; notes: Record<string, Note> | undefined; email: string; isGM: boolean }) {
  const guest = useGuest()
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [fresh] = useState(newId)
  const run: Run = useCallback((p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }, [])
  const found = Object.entries(notes ?? {}).find(([, n]) => n.about === about && n.owner === email)
  const { now, edit, change } = useOwnNote(found?.[0] ?? fresh, found?.[1], email, run, about)
  if (!notes || guest) return null
  if (!found && !open) return <button onClick={() => setOpen(true)}>Add a private note</button>
  return (
    <label className="column about-note">My note <small className="muted">{error || (edit && edit.text !== found?.[1].text ? 'Saving…' : isGM ? 'Only you can read this' : 'Only you and the GM can read this')}</small>
      <textarea rows={3} maxLength={MAX_TEXT} value={now.text} placeholder={`What do you think of ${name}?`} onChange={(e) => change({ title: found?.[1].title || name, text: e.target.value })} /></label>
  )
}

// What the table knows about someone: one note that everyone reads and edits, shown next to them.
// `notes` is undefined while loading.
export function TableNote({ about, name, notes, who }: { about: string; name: string; notes: Record<string, SharedNote> | undefined; who: string }) {
  const guest = useGuest(), id = sharedAbout(about), note = notes?.[id]
  const [edit, setEdit] = useState<{ text: string; base: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!notes) return null
  const rev = note?.rev ?? 0, clash = !!edit && !busy && edit.base !== rev
  if (!edit) {
    const start = () => setEdit({ text: note?.text ?? '', base: rev })
    if (!note?.text.trim()) return guest ? null : <button onClick={start}>Add a shared note</button>
    return <div className="table-note"><small className="muted">Shared note · last changed by {note.editor}</small><p>{note.text}</p>{!guest && <button onClick={start}>Edit shared note</button>}</div>
  }
  const save = () => {
    setBusy(true); setError('')
    act.saveShared(id, { title: note?.title || name.slice(0, MAX_TITLE), text: edit.text.trim() }, edit.base, who).then(() => setEdit(null)).catch((e) => setError(e.message ?? String(e))).finally(() => setBusy(false))
  }
  return (
    <div className="table-note">
      <label className="column about-note">Shared note <small className="muted">Everyone can read and edit this</small>
        <textarea autoFocus rows={4} maxLength={MAX_TEXT} value={edit.text} placeholder={`What does the group know about ${name}?`} onChange={(e) => setEdit({ ...edit, text: e.target.value })} /></label>
      {clash && <p className="warn-text" role="alert">{note ? `${note.editor} saved a newer version while you were writing.` : 'Someone deleted this note while you were writing.'} Your text is still here. <button onClick={() => setEdit({ text: note ? `${note.text}\n\n${edit.text}` : edit.text, base: rev })}>{note ? 'Put theirs above mine' : 'Keep mine'}</button></p>}
      {error && <p className="bad-text">{error}</p>}
      <div className="row wrap"><button className="primary" disabled={busy || clash || edit.text === (note?.text ?? '')} onClick={save}>Save</button><button disabled={busy} onClick={() => setEdit(null)}>Cancel</button></div>
    </div>
  )
}

// A shared note is saved with a button. If someone else saved it first, nobody's text is lost.
function Shared({ id, note, email, who, isGM, run, onOpen }: { id: string; note: SharedNote | undefined; email: string; who: string; isGM: boolean; run: Run; onOpen: (o: Open | null) => void }) {
  const [edit, setEdit] = useState<{ title: string; text: string; base: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const now = edit ?? { title: note?.title ?? '', text: note?.text ?? '' }
  const clash = !!edit && !busy && outdated(note, edit.base)
  const blank = !now.title.trim() && !now.text.trim()
  const save = () => { if (!edit) return; setBusy(true); run(act.saveShared(id, edit, edit.base, who).then(() => setEdit(null)).finally(() => setBusy(false))) }
  const mine = note?.author === who
  return <>
    <h2>Shared note <button className="note-back" onClick={() => onOpen(null)}>All notes</button></h2>
    {clash && <div className="gm-message" role="alert"><span>{note ? <><b>{note.editor}</b> saved a newer version while you were writing.</> : 'Someone deleted this note while you were writing.'} Your text is still here.</span>
      <span className="row wrap"><button onClick={() => { const next = newId(); run(act.saveShared(next, { title: `${noteName(now)} (${who})`.slice(0, MAX_TITLE), text: now.text }, 0, who).then(() => onOpen({ space: 'shared', id: next }))) }}>Save mine as a new note</button>
        <button onClick={() => { setEdit(null); if (!note) onOpen(null) }}>Drop mine</button></span></div>}
    <Fields title={now.title} text={now.text} onChange={(title, text) => setEdit({ title, text, base: edit?.base ?? note?.rev ?? 0 })} />
    <div className="row wrap">
      <button className="primary" disabled={!edit || busy || clash || blank} onClick={save}>Save</button>
      <small className="muted" role="status">{edit ? 'Not saved yet' : note ? `By ${note.author}${note.editor !== note.author ? `, last changed by ${note.editor}` : ''}` : 'Everyone will see this once you save it'}</small>
      {note && mine && !id.startsWith(ABOUT) && <button disabled={!!edit} title="Moves it back to your own notes" onClick={() => run(act.unshareNote(id, note, email).then(() => onOpen({ space: 'mine', id })))}>Make private</button>}
      {note && (mine || isGM) && <Delete onDelete={() => { run(act.deleteShared(id)); onOpen(null) }} />}
    </div>
  </>
}
