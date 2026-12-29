import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { at } from './campaign'
import { useDoc } from './data'
import { db } from './firebase'
import type { Craft } from './model'
import type { Encounter } from './rules/encounter'
import type { ShipRound } from './rules/shipRound'
import { newFeedId } from './rules/sounds'
import { type SharedRoll, tableView } from './rules/table'

// Feeds a panel in Owlbear Rodeo (src/owlbear). Its feed's ID is kept with the GM's records.
const setting = () => doc(db, at('gm/table'))
const feedDoc = (id: string) => doc(db, at(`tableFeeds/${id}`))
const SHOWN = 8

export const useTableFeed = (isGM: boolean) => useDoc<{ feed: string }>(at('gm/table'), isGM)

export async function startTable(title: string) {
  const id = newFeedId(), batch = writeBatch(db)
  batch.set(setting(), { feed: id })
  batch.set(feedDoc(id), { data: JSON.stringify(tableView(title, null, [])), at: serverTimestamp() })
  await batch.commit()
}
export async function stopTable(id: string) {
  const batch = writeBatch(db)
  batch.delete(setting())
  batch.delete(feedDoc(id))
  await batch.commit()
}

// Runs in the GM's open app. It writes only when the view differs from what's there, so two
// open tabs don't answer each other. The update fails, harmlessly, once the feed is gone.
export function useSendTable(isGM: boolean, title: string | undefined, enc: Encounter | null | undefined, ships: ShipRound | null | undefined, craft: Record<string, Craft> | undefined) {
  const feed = useTableFeed(isGM)?.feed
  const [rolls, setRolls] = useState<SharedRoll[]>()
  const [sent, setSent] = useState<string>()
  useEffect(() => {
    if (!feed) return
    const stops = [
      onSnapshot(query(collection(db, at('rolls')), orderBy('at', 'desc'), limit(SHOWN)), (s) => setRolls(s.docs.map((d) => ({ ...(d.data() as Omit<SharedRoll, 'id'>), id: d.id }))), () => {}),
      onSnapshot(feedDoc(feed), (s) => setSent(s.get('data')), () => {}),
    ]
    return () => { stops.forEach((stop) => stop()); setRolls(undefined); setSent(undefined) }
  }, [feed])
  const next = title !== undefined && enc !== undefined && ships !== undefined && rolls ? JSON.stringify(tableView(title, enc, rolls, ships, craft)) : undefined
  useEffect(() => {
    if (!feed || !next || sent === undefined || next === sent) return
    const t = setTimeout(() => { updateDoc(feedDoc(feed), { data: next, at: serverTimestamp() }).catch((e) => console.warn('Tabletop panel not updated:', e)) }, 400)
    return () => clearTimeout(t)
  }, [feed, next, sent])
}
