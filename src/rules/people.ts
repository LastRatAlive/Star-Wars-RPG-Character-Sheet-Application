import type { Bio, CrewMember } from '../model'

// The player character a roster entry stands for, or null. The roster puts a rank before the
// name ("Captain Ada Flint"), so the entry has to end with the character's whole name.
export function characterOf(c: Pick<CrewMember, 'name'>, bios: Record<string, Bio>): string | null {
  const full = ` ${c.name.trim().toLowerCase()}`
  return Object.entries(bios).find(([, b]) => b.name.trim() && full.endsWith(` ${b.name.trim().toLowerCase()}`))?.[0] ?? null
}
