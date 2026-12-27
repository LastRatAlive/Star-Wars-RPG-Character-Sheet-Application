import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { doc, onSnapshot } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { auth, db, google } from './firebase'
import type { Member, Ship } from './model'
import './App.css'

// Placeholder shell: sign-in, membership check and a live hull readout.
// The Bridge Board and stations come next (milestone 1).
export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  const [member, setMember] = useState<Member | null | undefined>(undefined)
  const [ship, setShip] = useState<Ship | null>(null)

  useEffect(() => onAuthStateChanged(auth, setUser), [])

  useEffect(() => {
    if (!user?.email) return
    return onSnapshot(
      doc(db, 'members', user.email.toLowerCase()),
      (snap) => setMember(snap.exists() ? (snap.data() as Member) : null),
      () => setMember(null),
    )
  }, [user])

  useEffect(() => {
    if (!member) return
    return onSnapshot(doc(db, 'ship', 'state'), (snap) => setShip(snap.exists() ? (snap.data() as Ship) : null))
  }, [member])

  if (user === undefined) return <main>Connecting…</main>
  if (!user) return <main><h1>Iron Aegis</h1><button onClick={() => signInWithPopup(auth, google)}>Sign in with Google</button></main>
  if (member === undefined) return <main>Checking clearance…</main>
  if (!member) return <main><p>{user.email} isn't on the crew list. Ask the GM to add you.</p><button onClick={() => signOut(auth)}>Sign out</button></main>

  return (
    <main>
      <h1>{ship?.name ?? 'Iron Aegis'}</h1>
      <p>{member.name}, {member.role === 'gm' ? 'GM' : member.station}</p>
      {ship ? <p>Hull trauma {ship.hullTrauma} / {ship.hullThreshold} · System strain {ship.systemStrain} / {ship.strainThreshold}</p> : <p>No ship data yet.</p>}
      <button onClick={() => signOut(auth)}>Sign out</button>
    </main>
  )
}
