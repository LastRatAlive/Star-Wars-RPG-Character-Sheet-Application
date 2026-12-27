import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { at } from './campaign'
import { db } from './firebase'
import { newFeedId } from './rules/sounds'

// Sounds for the table's voice channel. The app only writes down that a sound should play; a
// sound player such as BardBoard listens to the feed and plays it. The player has no account,
// so anyone who knows the feed's random ID can read it: it holds sound names and nothing else.
let feed: string | null = null
const setting = () => doc(db, at('settings/sounds'))

export function useSoundFeed() {
  const [id, setId] = useState<string | null>(null)
  useEffect(() => {
    const use = (next: string | null) => { feed = next; setId(next) }
    return onSnapshot(setting(), (s) => use(s.get('feed') ?? null), () => use(null))
  }, [])
  return id
}

export const feedPath = (id: string) => at(`soundFeeds/${id}/events`)

export async function playSound(sound: string) {
  if (feed) await addDoc(collection(db, feedPath(feed)), { sound, at: serverTimestamp() })
}

export const startSounds = () => setDoc(setting(), { feed: newFeedId() })
export const stopSounds = () => deleteDoc(setting())
