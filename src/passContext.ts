import { createContext } from 'react'
import type { Side, Sides, Waiting } from './rules/passed'

export interface Purse { advantage: number; triumph: number }
// Dice waiting for someone's next check, and who can be given one.
// Sides, turns and scenes depend on who rolls, since several fights can be going on.
export interface Passing { list: Waiting[]; player: string; sidesOf: (who: string) => Sides; turnOf: (who: string) => string; sceneFor: (who: string) => string; sideOf: (who: string) => Side | null; comingTo: (who: string) => Waiting[] }
export const PassContext = createContext<Passing>({ list: [], player: '', sidesOf: () => ({ party: [], foes: [], here: [], others: [] }), turnOf: () => '', sceneFor: () => '', sideOf: () => null, comingTo: () => [] })
