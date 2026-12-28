import { deleteDoc, deleteField, doc, runTransaction, updateDoc } from 'firebase/firestore'
import { log } from './actions'
import { at } from './campaign'
import { db } from './firebase'
import type { Member, StationId } from './model'

const ref = (email: string) => doc(db, at(`members/${email}`))

export async function addMember(who: string, address: string, m: Member) {
  const email = address.trim().toLowerCase()
  await runTransaction(db, async (tx) => {
    if ((await tx.get(ref(email))).exists()) throw new Error(`${email} is already on the list.`)
    tx.set(ref(email), { ...m, name: m.name.trim() })
  })
  await log(who, `Added ${m.name.trim()} to the campaign as ${m.role === 'gm' ? 'a GM' : `a ${m.role}`}`)
}

export async function setRole(who: string, email: string, name: string, role: 'player' | 'guest') {
  await updateDoc(ref(email), { role, ...(role === 'guest' && { station: deleteField() }) })
  await log(who, `Made ${name} a ${role}`)
}

export async function setStation(who: string, email: string, name: string, station: StationId | '') {
  await updateDoc(ref(email), { station: station || deleteField() })
  await log(who, station ? `Put ${name} at the ${station} station` : `Took ${name} off their station`)
}

// Only takes away their access: their characters and notes stay.
export async function removeMember(who: string, email: string, name: string) {
  await deleteDoc(ref(email))
  await log(who, `Removed ${name} from the campaign`)
}
