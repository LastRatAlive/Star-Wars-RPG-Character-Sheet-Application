import type { Die } from './roller'

// Rules text names dice and results in brackets, like "Add [Boost] per [Success]". The text is
// stored that way and some rules read it, so only the display swaps in pictures.
export type Piece = { text: string } | { word: string; syms: string } | { word: string; die: Die }

export const RESULTS: Record<string, string> = {
  success: 'S', advantage: 'A', triumph: 'R', failure: 'F', threat: 'T', despair: 'D', light: 'L', dark: 'N', 'force point': 'LN',
}
export const DICE: Record<string, Die> = {
  boost: 'b', ability: 'g', proficiency: 'y', setback: 's', difficulty: 'p', challenge: 'r', force: 'w',
}
export const wordFor = (key: string) => {
  const name = key[0].toUpperCase() + key.slice(1)
  return key in DICE ? `${name} die` : key === 'light' || key === 'dark' ? `${name} side point` : key === 'force point' ? 'Force point (light or dark)' : name
}

// Anything in brackets that isn't a die or a result stays as it was written.
export function pieces(text: string): Piece[] {
  return text.split(/(\[[^[\]]+\])/).filter(Boolean).map((part): Piece => {
    const key = part.startsWith('[') ? part.slice(1, -1).trim().toLowerCase() : ''
    if (Object.hasOwn(RESULTS, key)) return { word: wordFor(key), syms: RESULTS[key] }
    if (Object.hasOwn(DICE, key)) return { word: wordFor(key), die: DICE[key] }
    return { text: part }
  })
}
