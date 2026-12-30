import type { Member } from '../model'

// What's wrong with a new member's details, or '' when they can be added. Names must differ
// because a shared note belongs to the name of whoever wrote it.
export function memberProblem(email: string, name: string, members: Record<string, Member>): string {
  const e = email.trim().toLowerCase(), n = name.trim()
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e)) return 'Enter the full email address they sign in with.'
  if (!n) return 'Enter the name to show for them.'
  if (n.toLowerCase() === 'gm') return 'That name is kept for the GM. Pick a different name.'
  if (members[e]) return `${e} is already on the list.`
  if (Object.values(members).some((m) => m.name.trim().toLowerCase() === n.toLowerCase())) return `Someone is already called ${n}. Pick a different name.`
  return ''
}
