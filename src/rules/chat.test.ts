import type { Timestamp } from 'firebase/firestore'
import { describe, expect, it } from 'vitest'
import { addLine, type Chat, chatId, GM, KEEP, MAX_LINE, otherOf, unread, waiting } from './chat'

const at = {} as Timestamp
const say = (c: Chat | null, from: string, to: string, text = 'Hello') => addLine(c, from, to, text, at)

describe('messages', () => {
  it('keep one record for each pair, whoever writes first', () => {
    expect(chatId('Ann', 'Bo')).toBe(chatId('Bo', 'Ann'))
    expect(chatId('A&B', 'C')).not.toBe(chatId('A', 'B&C'))
    expect(chatId('A/B', 'C')).not.toContain('/')
    expect(otherOf(say(null, 'Bo', 'Ann'), 'Bo')).toBe('Ann')
  })
  it('are unread for the other person until they look or answer', () => {
    let c = say(say(null, 'Ann', GM, ' One '), 'Ann', GM, 'Two')
    expect([unread(c, GM).map((l) => l.text), unread(c, 'Ann')]).toEqual([['One', 'Two'], []])
    c = say(c, GM, 'Ann')
    expect([unread(c, GM).length, unread(c, 'Ann').length]).toEqual([0, 1])
    expect(unread({ ...c, read: { ...c.read, Ann: c.count } }, 'Ann')).toEqual([])
  })
  it('count as waiting, and for the GM what players said to each other', () => {
    const chats = { a: say(null, 'Ann', 'Bo'), b: say(null, 'Bo', GM) }
    expect([waiting(chats, GM), waiting(chats, 'Bo'), waiting({ a: chats.a }, 'Ann')]).toEqual([2, 1, 0])
  })
  it('drop the oldest and trim long ones', () => {
    let c: Chat | null = null
    for (let i = 0; i <= KEEP; i++) c = say(c, 'Ann', 'Bo', String(i))
    expect([c!.list.length, c!.list[0].text, c!.count]).toEqual([KEEP, '1', KEEP + 1])
    expect(unread(c!, 'Bo').length).toBe(KEEP)
    expect(say(null, 'Ann', 'Bo', 'x'.repeat(2000)).list[0].text.length).toBe(MAX_LINE)
  })
})
