import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { createContext, useContext, useEffect, useState } from 'react'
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

// Whether rolls are being kept from the table, so a sound mustn't give one away.
export const QuietContext = createContext(false)

// One at a time, so a stop can't overtake its start, or a start the stop before it.
let sending: Promise<unknown> = Promise.resolve()
const inOrder = (sound: string) => { sending = sending.then(() => playSound(sound)).catch((e) => console.warn('Sound not sent:', e)) }

// Plays a sound for as long as it's given, then cuts it off. If this page closes first, the
// sound plays to its end, so it can't be left running.
export function useHeldSound(sound: string | undefined) {
  const quiet = useContext(QuietContext)
  useEffect(() => {
    if (!sound || quiet) return
    inOrder(sound)
    return () => inOrder(`stop-${sound}`)
  }, [sound, quiet])
}

export const startSounds = () => setDoc(setting(), { feed: newFeedId() })
export const stopSounds = () => deleteDoc(setting())
