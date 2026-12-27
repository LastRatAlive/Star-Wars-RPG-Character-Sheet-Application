import { collection, doc, onSnapshot } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { db } from './firebase'

// Live views of Firestore records. Each updates within a second when the GM changes something.
export function useDoc<T>(path: string, enabled = true) {
  const [data, setData] = useState<T | null | undefined>(undefined)
  useEffect(() => {
    setData(undefined)
    if (!enabled) return
    return onSnapshot(doc(db, path), (s) => setData(s.exists() ? (s.data() as T) : null), () => setData(null))
  }, [path, enabled])
  return data
}

export function useCollection<T>(path: string, enabled = true) {
  const [data, setData] = useState<Record<string, T> | undefined>(undefined)
  useEffect(() => {
    setData(undefined)
    if (!enabled) return
    return onSnapshot(collection(db, path), (s) => {
      const out: Record<string, T> = {}
      s.forEach((d) => { out[d.id] = d.data() as T })
      setData(out)
    }, () => setData({}))
  }, [path, enabled])
  return data
}

// True while the board is showing the browser's saved copy and hasn't heard from the server yet
// (just after a reload, or while offline).
export function useSyncing(path: string, enabled = true) {
  const [syncing, setSyncing] = useState(true)
  useEffect(() => {
    if (!enabled) return
    return onSnapshot(doc(db, path), { includeMetadataChanges: true }, (s) => setSyncing(s.metadata.fromCache), () => setSyncing(true))
  }, [path, enabled])
  return syncing
}
