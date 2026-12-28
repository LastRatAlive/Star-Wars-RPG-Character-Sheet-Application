import { useState } from 'react'
import { campaignId } from './campaign'
import * as act from './memberActions'
import type { Member, StationId } from './model'
import { memberProblem } from './rules/members'
import { STATIONS } from './Station'

type Run = (p: Promise<unknown>) => void
type NewRole = 'player' | 'guest'
const ROLE_ORDER = { gm: 0, player: 1, guest: 2 }

function StationPick({ value, label, onPick }: { value: StationId | undefined; label: string; onPick: (s: StationId | '') => void }) {
  return (
    <select aria-label={label} value={value ?? ''} onChange={(e) => onPick(e.target.value as StationId | '')}>
      <option value="">No station</option>
      {Object.entries(STATIONS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  )
}

function RolePick({ value, label, onPick }: { value: NewRole; label: string; onPick: (r: NewRole) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value as NewRole)}>
      <option value="player">Player</option>
      <option value="guest">Guest (looks only)</option>
    </select>
  )
}

// Who can open this campaign. GMs are listed but not changed here, so nobody can lock themselves out.
export function Players({ members, hasShip, run, who }: { members: Record<string, Member> | undefined; hasShip: boolean; run: Run; who: string }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<NewRole>('player')
  const [station, setStation] = useState<StationId | ''>('')
  const [problem, setProblem] = useState('')
  const [removing, setRemoving] = useState('')
  const link = `${window.location.origin}${window.location.pathname}?campaign=${encodeURIComponent(campaignId)}`

  const add = () => {
    const wrong = memberProblem(email, name, members ?? {})
    setProblem(wrong)
    if (wrong) return
    run(act.addMember(who, email, { role, name, ...(hasShip && role === 'player' && station && { station }) })
      .then(() => { setEmail(''); setName(''); setRole('player'); setStation('') }))
  }

  return (
    <section className="panel gm-players">
      <h2>Players and guests <button onClick={() => run(navigator.clipboard.writeText(link))}>Copy link</button></h2>
      {!members && <p className="muted">Loading…</p>}
      {Object.entries(members ?? {}).sort(([, a], [, b]) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name)).map(([id, m]) => (
        <div key={id} className="row wrap">
          <span className="grow"><b>{m.name}</b> <span className="muted small">{id}</span></span>
          {m.role === 'gm' ? <span>GM</span> : <>
            <RolePick value={m.role} label={`Role for ${m.name}`} onPick={(r) => run(act.setRole(who, id, m.name, r))} />
            {hasShip && m.role === 'player' && <StationPick value={m.station} label={`Station for ${m.name}`} onPick={(s) => run(act.setStation(who, id, m.name, s))} />}
            {removing === id
              ? <><button className="danger" onClick={() => { setRemoving(''); run(act.removeMember(who, id, m.name)) }}>Remove {m.name}</button><button onClick={() => setRemoving('')}>Keep</button></>
              : <button onClick={() => setRemoving(id)}>Remove</button>}
          </>}
        </div>
      ))}
      <form className="row wrap" onSubmit={(e) => { e.preventDefault(); add() }}>
        <input className="grow" type="email" aria-label="Email" placeholder="Email they sign in with" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="grow" aria-label="Name" placeholder="Name to show" value={name} onChange={(e) => setName(e.target.value)} />
        <RolePick value={role} label="Role" onPick={setRole} />
        {hasShip && role === 'player' && <StationPick value={station || undefined} label="Station" onPick={setStation} />}
        <button className="primary" disabled={!members}>Add</button>
      </form>
      {problem && <p className="bad-text" role="alert">{problem}</p>}
      <p className="muted small">The app doesn't email anyone: copy the link and send it to them. Removing someone only stops them opening the campaign. Their characters and notes stay.</p>
    </section>
  )
}
