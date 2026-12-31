import { createContext } from 'react'
import type { Side, Sides, Waiting } from './rules/passed'

export interface Purse { advantage: number; triumph: number }
// Dice waiting for someone's next check, and who can be given one.
export const PassContext = createContext<{ list: Waiting[]; sides: Sides; player: string; turn: string; sideOf: (who: string) => Side | null; comingTo: (who: string) => Waiting[] }>({ list: [], sides: { party: [], foes: [], others: [] }, player: '', turn: '', sideOf: () => null, comingTo: () => [] })
