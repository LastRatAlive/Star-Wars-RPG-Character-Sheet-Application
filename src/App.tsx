import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut, type User } from 'firebase/auth'
import { useEffect, useState } from 'react'
import { BridgeBoard } from './BridgeBoard'
import { useCollection, useDoc, useSyncing } from './data'
import { auth, google, useEmulators } from './firebase'
import type { Craft, CrewMember, Department, Member, Ship } from './model'
import './App.css'

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  useEffect(() => onAuthStateChanged(auth, setUser), [])

  const email = user?.email?.toLowerCase() ?? ''
  const member = useDoc<Member>(`members/${email || '_'}`, !!email)
  const ok = !!member
  const ship = useDoc<Ship>('ship/state', ok)
  const departments = useCollection<Department>('departments', ok)
  const crew = useCollection<CrewMember>('crew', ok)
  const craft = useCollection<Craft>('craft', ok)
  const syncing = useSyncing('ship/state', ok)

  if (user === undefined) return <Splash>Connecting…</Splash>
  if (!user) return (
    <Splash>
      <button className="primary" onClick={() => signInWithPopup(auth, google)}>Sign in with Google</button>
      {useEmulators && <TestLogins />}
    </Splash>
  )
  if (member === undefined) return <Splash>Checking clearance…</Splash>
  if (!member) return <Splash><p>{user.email} isn't on the crew list. Ask the GM to add you.</p><button onClick={() => signOut(auth)}>Sign out</button></Splash>

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">IRON AEGIS <span>// Bridge Operations</span></div>
        <div className="who">
          {syncing && <span className="syncing" title="Showing the saved copy until the server answers">SYNCING…</span>}
          {ship?.combat.active && <span className="round">COMBAT · ROUND {ship.combat.round}</span>}
          <span>{member.name} · {member.role === 'gm' ? 'GM' : member.station}</span>
          <button onClick={() => signOut(auth)}>Sign out</button>
        </div>
      </header>
      {ship && departments && crew && craft
        ? <BridgeBoard ship={ship} departments={departments} crew={crew} craft={craft} />
        : <p className="loading">{ship === null ? 'No ship data yet.' : 'Loading ship status…'}</p>}
    </div>
  )
}

function Splash({ children }: { children: React.ReactNode }) {
  return <main className="splash"><div className="brand">IRON AEGIS</div><div>{children}</div></main>
}

// Local testing only: sign in to the auth emulator as a fake GM or player, no Google account needed.
// These buttons never appear on the published site.
function TestLogins() {
  const as = (email: string) => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })))
  return (
    <p className="test-logins">
      Test database: <button onClick={() => as('gm@test.example')}>Test GM</button> <button onClick={() => as('gunner@test.example')}>Test Gunner</button>
    </p>
  )
}
