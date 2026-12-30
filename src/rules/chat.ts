import type { Timestamp } from 'firebase/firestore'

// Private messages between two people, kept as one record for each pair. The GM can read them all.
// People go by the name they're listed under, since players never see each other's emails.
export const GM = 'GM'
export const MAX_LINE = 1000 // characters
export const KEEP = 200 // messages; the oldest drop off
export interface Line { from: string; at: Timestamp; text: string }
export interface Chat {
  between: string[]
  list: Line[]
  count: number // every message ever sent, so what's unread doesn't depend on anyone's clock
  read: Record<string, number> // the count when each person last looked
}
export interface People { names: string[]; who: Record<string, string> } // players, and the characters they play

// "&" can't appear in an encoded name, so two pairs can't share an ID.
export const chatId = (a: string, b: string) => [a, b].sort().map(encodeURIComponent).join('&')
export const otherOf = (c: Pick<Chat, 'between'>, me: string) => c.between.find((n) => n !== me) ?? me

export function addLine(c: Chat | null, from: string, to: string, text: string, at: Timestamp): Chat {
  const was = c ?? { between: [from, to].sort(), list: [], count: 0, read: {} }, count = was.count + 1
  return { ...was, list: [...was.list, { from, at, text: text.trim().slice(0, MAX_LINE) }].slice(-KEEP), count, read: { ...was.read, [from]: count } }
}
// What this person hasn't seen yet, leaving out their own.
export const unread = (c: Chat, me: string): Line[] => {
  const n = Math.min(c.list.length, Math.max(0, c.count - (c.read[me] ?? 0)))
  return n ? c.list.slice(-n).filter((l) => l.from !== me) : []
}
// The GM's count includes messages between players, since they can read those too.
export const waiting = (chats: Record<string, Chat>, me: string) => Object.values(chats).reduce((n, c) => n + unread(c, me).length, 0)
