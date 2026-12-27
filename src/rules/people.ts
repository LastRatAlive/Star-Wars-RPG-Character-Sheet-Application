import type { Bio, CrewMember, NpcCard } from '../model'

// The player character a roster entry stands for, or null. The roster puts a rank before the
// name ("Captain Ada Flint"), so the entry has to end with the character's whole name.
export function characterOf(c: Pick<CrewMember, 'name'>, bios: Record<string, Bio>): string | null {
  const full = ` ${c.name.trim().toLowerCase()}`
  return Object.entries(bios).find(([, b]) => b.name.trim() && full.endsWith(` ${b.name.trim().toLowerCase()}`))?.[0] ?? null
}

// Who a private note is about. The same person gets the same key wherever they appear: a player
// character on the roster is that character, and an NPC on the roster is that crew member.
export const aboutCharacter = (id: string) => `character:${id}`
export const aboutCrew = (c: Pick<CrewMember, 'name' | 'serviceId'>, bios: Record<string, Bio>) => {
  const id = characterOf(c, bios)
  return id ? aboutCharacter(id) : `crew:${c.serviceId}`
}
export const aboutNpc = (id: string, card: Pick<NpcCard, 'crewId'>) => (card.crewId ? `crew:${card.crewId}` : `npc:${id}`)
