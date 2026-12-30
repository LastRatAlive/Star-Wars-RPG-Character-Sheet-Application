import { collection, deleteDoc, doc, FieldPath, getDocs, runTransaction, setDoc, Timestamp, updateDoc } from 'firebase/firestore'
import { at } from './campaign'
import { db } from './firebase'
import type { Member } from './model'
import { addLine, type Chat, chatId, GM, type People } from './rules/chat'

const chatRef = (id: string) => doc(db, at(`chats/${id}`))

export async function sendTo(from: string, to: string, text: string, when = Timestamp.now()) {
  if (!text.trim()) return
  const ref = chatRef(chatId(from, to))
  await runTransaction(db, async (tx) => { const s = await tx.get(ref); tx.set(ref, addLine(s.exists() ? s.data() as Chat : null, from, to, text, when)) })
}
export const markRead = (id: string, me: string, count: number) => updateDoc(chatRef(id), new FieldPath('read', me), count)
export const clearChat = (id: string) => deleteDoc(chatRef(id))
export const savePeople = (p: People) => setDoc(doc(db, at('settings/people')), p)

// Messages used to be one note per player. Any still waiting become the start of a conversation.
export async function moveOldMessages(members: Record<string, Member>) {
  for (const d of (await getDocs(collection(db, at('messages')))).docs) {
    const m = members[d.id], old = d.data() as { text?: string; at?: Timestamp }
    if (m?.role !== 'player') continue
    if (old.text) await sendTo(GM, m.name, old.text, old.at ?? Timestamp.now())
    await deleteDoc(d.ref)
  }
}
