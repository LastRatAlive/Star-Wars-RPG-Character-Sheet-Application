import { useEffect, useState } from 'react'
import * as act from './actions'
import { switchMorality } from './moralityActions'
import { at } from './campaign'
import { useDoc } from './data'
import type { Bio } from './model'
import type { Sheet } from './rules/character'
import { effect, type GmObligation, isD100, LIMIT, NO_SECRETS, type Obligation, type ObligationChange, type ObligationRoll, type ObligationRequest, partyTotal, requested, type SecretObligation, table } from './rules/obligation'
import { loadDriveNames, useSheets } from './useCharacters'

type Run = (p: Promise<unknown>) => void
const newId = () => Math.random().toString(36).slice(2, 10)

// The GM's page: the d100 table, this session's roll, and every obligation.
export function ObligationPage({ bios, on, email, who, morality }: { bios: Record<string, Bio>; on: boolean; email: string; who: string; morality: boolean }) {
  const sheets = useSheets(true, email)
  const saved = useDoc<GmObligation>(at('gm/obligation'))
  const [error, setError] = useState('')
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const [off, setOff] = useState(false)
  if (!sheets || saved === undefined) return <p className="loading">Loading obligation…</p>
  const gm = { ...NO_SECRETS, ...saved }
  const name = (id: string) => bios[id]?.name ?? id
  const rows = table(sheets, gm.secret), sum = partyTotal(rows)
  const people = Object.keys(sheets).sort((a, b) => (bios[a]?.order ?? 99) - (bios[b]?.order ?? 99))
  const asking = people.filter((id) => (sheets[id].obligationRequests ?? []).length > 0)
  if (!on) return (
    <div className="obligation-page"><section className="panel"><h2>Obligation</h2><p>Obligation is switched off in this campaign. Nothing was deleted, and players don't see it.</p>
      <button className="primary" onClick={() => run(act.switchObligation(who, true))}>Switch it on</button>{error && <p className="bad-text">{error}</p>}<MoralitySwitch on={morality} run={run} /></section></div>
  )
  return (
    <div className="obligation-page">
      {error && <div className="panel error-bar">{error}</div>}
      <section className="panel">
        <h2>This session <span>Party total {sum}</span></h2>
        {asking.length > 0 && <p className="warn-text">Requests waiting for you: {asking.map(name).join(', ')}</p>}
        {sum > LIMIT && <p className="warn-text">Over {LIMIT}: nobody can spend XP until it comes down.</p>}
        <SessionRoll roll={gm.roll} total={sum} name={name} run={run} who={who} />
      </section>
      <section className="panel">
        <h2>Obligation table</h2>
        {rows.length === 0 ? <p className="muted">Nobody has an obligation yet.</p> : <div className="obligation-table">{rows.map((r) => (
          <div key={`${r.character}-${r.id}`} className={`row item ${gm.roll?.hit && gm.roll.roll >= r.from && gm.roll.roll <= r.to ? 'hit' : ''}`}><b className="range">{r.from === r.to ? r.from : `${r.from}–${r.to}`}</b><span className="grow">{name(r.character)}<small className="muted">{r.name}{r.secret && ' · secret'}</small></span><b>{r.value}</b></div>
        ))}{sum < LIMIT && <div className="row item"><b className="range">{sum + 1}–100</b><span className="grow muted">Nothing happens</span></div>}</div>}
      </section>
      {people.map((id) => <Person key={id} id={id} name={name(id)} sheet={sheets[id]} secrets={gm.secret.filter((o) => o.character === id)} log={gm.log.filter((l) => l.character === id)} run={run} who={who} />)}
      <section className="panel">
        <h2>Use in this campaign</h2>
        <p className="muted">Switching obligation off hides it from sheets and character creation and unlocks XP. Values are kept.</p>
        {off ? <div className="row wrap"><span>Switch obligation off for everyone?</span><button onClick={() => { setOff(false); run(act.switchObligation(who, false)) }}>Yes, switch it off</button><button onClick={() => setOff(false)}>Keep it on</button></div>
          : <button onClick={() => setOff(true)}>Switch obligation off</button>}
        <MoralitySwitch on={morality} run={run} />
      </section>
    </div>
  )
}

// Kept beside obligation, since the two decide together how characters start.
const MoralitySwitch = ({ on, run }: { on: boolean; run: Run }) => <>
  <h3>Morality</h3>
  <p className="muted">{on ? 'New Force users choose a strength and weakness and start with a Morality.' : 'New characters are made without Morality.'} Characters already in the party don't change. You can start one's Morality from their Actions tab.</p>
  <button onClick={() => run(switchMorality(!on))}>Switch Morality {on ? 'off' : 'on'} for new characters</button>
</>

function SessionRoll({ roll: r, total, name, run, who }: { roll: ObligationRoll | null; total: number; name: (id: string) => string; run: Run; who: string }) {
  const [typed, setTyped] = useState('')
  const [text, setText] = useState<string | null>(null)
  const roll = (n: number) => { setTyped(''); setText(null); run(act.rollObligation(who, n)) }
  const dice = () => roll(1 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 100))
  const controls = (label: string) => (
    <div className="row wrap"><button className={r ? '' : 'primary'} disabled={total === 0} onClick={dice}>{label}</button>
      <span className="row tight"><input type="number" min={1} max={100} aria-label="Your own d100 roll" placeholder="Your roll" value={typed} onChange={(e) => setTyped(e.target.value)} /><button disabled={total === 0 || !typed || !isD100(+typed)} onClick={() => roll(+typed)}>Use it</button></span></div>
  )
  if (!r) return <><p className="muted">Roll at the start of a session, or at the end of the last one to plan ahead. Only you see the result until you reveal it.</p>{controls('Roll d100')}</>
  const lost = r.hit ? effect(r, r.hit.character)!.strain : 0
  const plain = `Someone's obligation is catching up with them. Strain thresholds are down this session.`
  const named = r.hit && `${name(r.hit.character)}'s obligation is catching up with them. Strain thresholds are down this session.`
  const message = text ?? (r.hit?.secret ? plain : named ?? '')
  return (
    <>
      <p className="obligation-roll"><b>{r.roll}</b> {r.hit ? <span><b>{name(r.hit.character)}</b>: {r.hit.name}{r.hit.secret && ' (secret)'}</span> : <span>Nothing comes up this session.</span>}</p>
      {r.hit && <p>{r.double && 'Doubles, so the effect is doubled. '}{name(r.hit.character)} loses {lost} from their strain threshold, and everyone else loses {lost / 2}.</p>}
      {r.hit && !r.shared && <>
        <label className="column">Message to the players <textarea rows={2} value={message} onChange={(e) => setText(e.target.value)} /></label>
        <div className="row wrap"><button onClick={() => setText(plain)}>Don't say who</button>{!r.hit.secret && <button onClick={() => setText(named || '')}>Name them</button>}</div>
        <p className="muted">{r.hit.secret ? `${name(r.hit.character)}'s sheet will show ${lost} strain lost, twice everyone else's, but not why.` : `Only ${name(r.hit.character)}'s own sheet names the obligation.`}</p>
        <button className="primary" disabled={!message.trim()} onClick={() => run(act.shareObligation(who, message.trim()))}>Reveal and lower strain</button>
      </>}
      {r.shared ? <><p className="ok-text">Revealed. Strain thresholds are lowered on every sheet.</p><button className="primary" onClick={() => run(act.endObligation(who))}>End session and restore strain</button></>
        : <>{controls('Roll again')}<button onClick={() => run(act.endObligation(who))}>Clear this roll</button></>}
    </>
  )
}

function Person({ id, name, sheet, secrets, log, run, who }: { id: string; name: string; sheet: Sheet; secrets: SecretObligation[]; log: ObligationChange[]; run: Run; who: string }) {
  const [adding, setAdding] = useState(false)
  const own = sheet.obligations ?? []
  return (
    <section className="panel">
      <h2>{name} <span>{[...own, ...secrets].reduce((a, o) => a + o.value, 0)}</span></h2>
      <Requests id={id} sheet={sheet} isGM who={who} run={run} />
      {own.length + secrets.length === 0 && <p className="muted">No obligation yet.</p>}
      {own.map((o) => <Entry key={o.id} item={o} note={sheet.obligationNotes?.[o.id]} onSave={(v, why) => run(act.setObligation(who, id, o, v, why))} />)}
      {secrets.map((o) => <Entry key={o.id} item={o} note={o.note} onSave={(v, why) => run(act.setSecretObligation(who, o, v, why))} onTell={() => run(act.tellPlayer(who, o))} />)}
      {adding ? <Add onCancel={() => setAdding(false)} onAdd={(n, value, note, secret) => {
        setAdding(false)
        const o = { id: newId(), name: n, value: 0 }
        run(secret ? act.setSecretObligation(who, { ...o, character: id, note }, value, 'Added') : act.setObligation(who, id, o, value, 'Added', note))
      }} /> : <button onClick={() => setAdding(true)}>Add obligation</button>}
      <History log={sheet.obligationLog ?? []} label="History" />
      <History log={log} label="Secret history" />
    </section>
  )
}

function Entry({ item, note, onSave, onTell }: { item: Obligation; note?: string; onSave: (value: number, why: string) => void; onTell?: () => void }) {
  const [value, setValue] = useState<string | null>(null)
  const [why, setWhy] = useState('')
  const [telling, setTelling] = useState(false)
  const v = Number(value)
  return (
    <div className="obligation-entry">
      <div className="row item"><span>{item.name} <b>{item.value}</b>{onTell && <em className="warn-text"> Secret</em>}{note && <small className="muted">{note}</small>}</span>
        {value === null && !telling && <span className="row tight"><button onClick={() => { setValue(String(item.value)); setWhy('') }}>Change</button>{onTell && <button onClick={() => setTelling(true)}>Tell the player</button>}</span>}</div>
      {telling && <div className="row wrap"><span>Move this to their sheet, with your note?</span><button onClick={onTell}>Yes, show them</button><button onClick={() => setTelling(false)}>Keep it secret</button></div>}
      {value !== null && <div className="form">
        <label>New value <input type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <label className="full">Why <input value={why} placeholder="Took a loan from the Hutts" onChange={(e) => setWhy(e.target.value)} /></label>
        <small className="muted full">{onTell ? 'Only you can see this.' : 'The player can read the reason.'} 0 means it's paid off and removes it.</small>
        <span className="row"><button className="primary" disabled={value === '' || !(v >= 0) || Math.round(v) === item.value} onClick={() => { onSave(v, why); setValue(null) }}>{v === 0 && value !== '' ? 'Pay it off' : 'Save'}</button><button onClick={() => setValue(null)}>Cancel</button></span>
      </div>}
    </div>
  )
}

function Add({ onAdd, onCancel }: { onAdd: (name: string, value: number, note: string, secret: boolean) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [value, setValue] = useState('5')
  const [note, setNote] = useState('')
  const [secret, setSecret] = useState(false)
  const [names, setNames] = useState<string[]>([])
  useEffect(() => { loadDriveNames().then((n) => setNames(n.obligation ?? [])).catch(() => {}) }, [])
  return (
    <div className="form">
      <label className="full">Name <input value={name} list="obligation-names" placeholder="Pick a suggestion or type your own" onChange={(e) => setName(e.target.value)} /></label>
      <datalist id="obligation-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <label>Value <input type="number" min={1} value={value} onChange={(e) => setValue(e.target.value)} /></label>
      <label className="full">Details <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <label className="full secret-box"><input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} /> Keep it secret from the player</label>
      <span className="row"><button className="primary" disabled={!name.trim() || !(Math.round(+value) > 0)} onClick={() => onAdd(name.trim(), +value, note.trim(), secret)}>Add</button><button onClick={onCancel}>Cancel</button></span>
    </div>
  )
}

function History({ log, label }: { log: ObligationChange[]; label: string }) {
  if (log.length === 0) return null
  return (
    <details className="history"><summary>{label} ({log.length})</summary>
      {log.map((l, i) => <div key={i} className="row item"><span>{l.name}: {l.from} → {l.to}{l.why && <small className="muted">{l.why}</small>}</span><small className="muted">{new Date(l.at).toLocaleDateString()}</small></div>)}</details>
  )
}

// Changes the player asked for. The GM approves or declines; the player can take one back.
function Requests({ id, sheet, isGM, who, run }: { id: string; sheet: Sheet; isGM: boolean; who: string; run: Run }) {
  const list = sheet.obligationRequests ?? []
  if (list.length === 0) return null
  return (
    <div className="requests"><h3>Waiting for the GM</h3>{list.map((r) => {
      const { item, problem } = requested(sheet.obligations ?? [], r)
      return <div key={r.id} className="row item wrap"><span>{r.item ? <>{item.name !== r.name && `${item.name} → `}{r.name} <b>{item.value !== r.value && `${item.value} → `}{r.value}</b></> : <>New: {r.name} <b>{r.value}</b></>}{problem && <em className="bad-text"> {problem}</em>}{r.why && <small className="muted">{r.why}</small>}</span>
        <span className="row tight">{isGM && <button className="primary" disabled={!!problem} onClick={() => run(act.approveObligation(who, id, r.id))}>Approve</button>}
          <button onClick={() => run(act.dropObligationRequest(id, r.id))}>{isGM ? 'Decline' : 'Cancel'}</button></span></div>
    })}</div>
  )
}

function AskForm({ list, onAsk, onCancel }: { list: Obligation[]; onAsk: (r: ObligationRequest) => void; onCancel: () => void }) {
  const [item, setItem] = useState(list[0]?.id ?? '')
  const [name, setName] = useState(list[0]?.name ?? '')
  const [value, setValue] = useState(String(list[0]?.value ?? 5))
  const pick = (id: string) => { const o = list.find((x) => x.id === id); setItem(id); setName(o?.name ?? ''); setValue(String(o?.value ?? 5)) }
  const [why, setWhy] = useState('')
  const [names, setNames] = useState<string[]>([])
  useEffect(() => { loadDriveNames().then((n) => setNames(n.obligation ?? [])).catch(() => {}) }, [])
  const r: ObligationRequest = { id: newId(), item, name: name.trim(), value: Math.round(Number(value)), why: why.trim() }
  const problem = value === '' ? 'Enter a value' : requested(list, r).problem
  return (
    <div className="form">
      <label className="full">Obligation <select value={item} onChange={(e) => pick(e.target.value)}>{list.map((o) => <option key={o.id} value={o.id}>{o.name}, now {o.value}</option>)}<option value="">A new one</option></select></label>
      <label className="full">Name <input value={name} list="obligation-names" placeholder="Pick a suggestion or type your own" onChange={(e) => setName(e.target.value)} /></label>
        <datalist id="obligation-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      <label>Value <input type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} /></label>
      <label className="full">{item ? 'What happened' : 'The story behind it'} <textarea rows={3} value={why} placeholder={item ? 'Paid the Hutts 2,000 credits' : ''} onChange={(e) => setWhy(e.target.value)} /></label>
      <small className="muted full">{(problem.startsWith("It's already") ? 'Change the name or the value.' : problem) || (item && r.value === 0 ? '0 means it is fully paid off.' : 'The GM approves this before anything changes.')}</small>
      <span className="row"><button className="primary" disabled={!!problem || !r.name || !r.why} onClick={() => onAsk(r)}>Ask the GM</button><button onClick={onCancel}>Cancel</button></span>
    </div>
  )
}

// On the character sheet: values are read-only, and the player tells the story behind each one.
export function SheetObligation({ id, sheet, isGM, who, run }: { id: string; sheet: Sheet; isGM: boolean; who: string; run: Run }) {
  const [asking, setAsking] = useState(false)
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null)
  const list = sheet.obligations ?? []
  return (
    <div className="drives">
      <h3>Obligation · {list.reduce((a, o) => a + o.value, 0)}</h3>
      <p className="muted">{isGM ? 'Change values on the Obligation page.' : 'You write the story behind each one. Ask the GM to change a value or add a new one.'}</p>
      <Requests id={id} sheet={sheet} isGM={isGM} who={who} run={run} />
      {list.length === 0 && <p className="muted">No obligation yet.</p>}
      {list.map((o) => (
        <div key={o.id}><div className="row item"><span>{o.name} <b>{o.value}</b>{edit?.id !== o.id && sheet.obligationNotes?.[o.id] && <small className="muted">{sheet.obligationNotes[o.id]}</small>}</span>
          {!edit && <button onClick={() => setEdit({ id: o.id, text: sheet.obligationNotes?.[o.id] ?? '' })}>Edit story</button>}</div>
          {edit?.id === o.id && <div className="form"><label className="full">In your words <textarea rows={3} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} /></label>
            <span className="row"><button className="primary" onClick={() => { run(act.saveObligationNote(id, o.id, edit.text.trim())); setEdit(null) }}>Save story</button><button onClick={() => setEdit(null)}>Cancel</button></span></div>}</div>
      ))}
      {!isGM && (asking ? <AskForm list={list} onCancel={() => setAsking(false)} onAsk={(r) => { setAsking(false); run(act.askObligation(id, r)) }} /> : <button onClick={() => setAsking(true)}>Ask for a change</button>)}
      <History log={sheet.obligationLog ?? []} label="History" />
    </div>
  )
}
