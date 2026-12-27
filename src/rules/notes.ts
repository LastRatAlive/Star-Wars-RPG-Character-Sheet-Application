// A private note: only its owner and the GM can read it. `about` is set when it is about a person.
export interface Note { owner: string; title: string; text: string; at: number; about?: string }
// A shared note: everyone in the campaign can read and edit it. `rev` goes up by one with each
// save, so a save based on an older version can be noticed instead of overwriting someone.
export interface SharedNote { author: string; editor: string; title: string; text: string; at: number; rev: number }

export const MAX_TITLE = 120
export const MAX_TEXT = 50000

// What to call a note in a list: its title, or else its first line.
export function noteName(n: { title: string; text: string }): string {
  const line = n.title.trim() || n.text.trim().split('\n')[0].trim()
  return !line ? 'Untitled' : line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line
}

export const newestFirst = <T extends { at: number }>(notes: Record<string, T>): [string, T][] =>
  Object.entries(notes).sort(([, a], [, b]) => b.at - a.at)

// Someone else saved (or deleted) the shared note after this person started editing it.
export const outdated = (now: { rev: number } | undefined, base: number) => base > 0 && now?.rev !== base
