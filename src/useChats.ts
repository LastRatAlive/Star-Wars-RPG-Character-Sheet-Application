import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { at } from './campaign'
import { db } from './firebase'
import type { Chat } from './rules/chat'

// The GM gets every conversation; a player asks for just their own, since the rules refuse the rest.
export function useChats(isGM: boolean, me: string, enabled: boolean) {
  const [data, setData] = useState<Record<string, Chat> | undefined>(undefined)
  useEffect(() => {
    if (!enabled) return
    const all = collection(db, at('chats'))
    return onSnapshot(isGM ? all : query(all, where('between', 'array-contains', me)), (s) => setData(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as Chat]))), () => setData({}))
  }, [isGM, me, enabled])
  return data
}
