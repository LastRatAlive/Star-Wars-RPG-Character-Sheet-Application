import { collection, doc, getDocs, runTransaction } from 'firebase/firestore'
import { changeObligation, log } from './actions'
import { at } from './campaign'
import { db } from './firebase'
import type { Bio } from './model'
import type { Sheet } from './rules/character'
import type { Encounter } from './rules/encounter'
import { newCharacterId } from './rules/creation'
import { type GmObligation, NO_SECRETS } from './rules/obligation'
import { archived, type Removed, restored } from './rules/party'

// Removing a character moves everything about them to a list only the GM can read, so it can
// always be undone. Their player simply no longer has a character.
const character = (id: string) => doc(db, at(`characters/${id}`))
const sheet = (id: string) => doc(db, at(`sheets/${id}`))
const removed = (id: string) => doc(db, at(`gm/removed/list/${id}`))
const obligation = () => doc(db, at('gm/obligation'))

export async function removeCharacter(who: string, id: string) {
  const away = doc(collection(db, at('gm/removed/list'))).id
  let name = ''
  await runTransaction(db, async (tx) => {
    const bio = (await tx.get(character(id))).data() as Bio | undefined, s = (await tx.get(sheet(id))).data() as Sheet | undefined
    const fight = (await tx.get(doc(db, at('combat/state')))).data() as Encounter | undefined
    const gm = { ...NO_SECRETS, ...(await tx.get(obligation())).data() } as GmObligation
    if (!bio || !s) throw new Error('That character is already gone')
    if (fight?.init?.[`character:${id}`]) throw new Error(`${bio.name} is in the fight. End it, or take them out of the turn order, first.`)
    name = bio.name
    const out = archived(id, bio, s, gm.secret, Date.now())
    tx.set(removed(away), out.record)
    if (out.record.secrets.length) tx.set(obligation(), { ...gm, secret: out.secret })
    tx.delete(character(id))
    tx.delete(sheet(id))
  })
  await changeObligation(() => ({})) // the party total may have come down
  await log(who, `Removed ${name} from the party`)
}

export async function restoreCharacter(who: string, key: string) {
  const taken = (await getDocs(collection(db, at('characters')))).docs.map((d) => d.id)
  let name = ''
  await runTransaction(db, async (tx) => {
    const r = (await tx.get(removed(key))).data() as Removed | undefined
    if (!r) throw new Error('They were already brought back')
    const id = taken.includes(r.id) ? newCharacterId(r.bio.name, taken) : r.id
    if ((await tx.get(character(id))).exists()) throw new Error('A character with that name was just added. Try again.')
    const gm = { ...NO_SECRETS, ...(await tx.get(obligation())).data() } as GmObligation
    name = r.bio.name
    const back = restored(r, id)
    tx.set(character(id), back.bio)
    tx.set(sheet(id), back.sheet)
    if (back.secrets.length) tx.set(obligation(), { ...gm, secret: [...gm.secret, ...back.secrets] })
    tx.delete(removed(key))
  })
  await changeObligation(() => ({}))
  await log(who, `Brought ${name} back into the party`)
}
