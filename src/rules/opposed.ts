import { type GameData, type Sheet, type SkillInfo, skillDice } from './character'
import type { Encounter } from './encounter'
import { isHidden, type Npc, npcDice, standing } from './npc'
import type { Die, RealDie } from './roller'

// What usually resists each skill, best guess first. The GM can always call for something else.
export const RESISTS: Record<string, string[]> = {
  CHARM: ['COOL'], COERC: ['DISC'], DECEP: ['DISC'], LEAD: ['DISC'], NEG: ['NEG', 'COOL'],
  SKUL: ['PERC', 'VIGIL'], STEAL: ['PERC', 'VIGIL'], PERC: ['STEAL', 'SKUL'],
}
const RESISTING = [...new Set(Object.values(RESISTS).flat())].sort()

// Someone a check can be made against, with the dice they put in the way.
export interface Opponent { name: string; npc: boolean; dice: Record<string, string>; hidden?: boolean }

// Their own pool, turned against whoever is rolling: ability dice become difficulty, proficiency challenge.
export const oppose = (pool: Die[]): string => pool.filter((d) => d === 'y').map(() => 'r').join('') + pool.filter((d) => d === 'g').map(() => 'p').join('')
export const resisting = (o: Opponent | undefined, skill: string): RealDie[] => [...(o?.dice[skill] ?? '')] as RealDie[]
const all = (of: (skill: string) => Die[]) => Object.fromEntries(RESISTING.map((k) => [k, oppose(of(k))]))

// Everyone on their feet. `hidden` marks those players don't know about, who are never shared.
export function opponents(npcs: Record<string, Npc>, sheets: Record<string, Sheet>, bios: Record<string, { name: string }>, enc: Encounter | null, skills: Record<string, SkillInfo>): Record<string, Opponent> {
  const out: Record<string, Opponent> = {}
  for (const [id, s] of Object.entries(sheets)) if (bios[id]) out[id] = { name: bios[id].name, npc: false, dice: all((k) => skillDice(s, k, { skills, specs: {} } as unknown as GameData, true)) }
  for (const [id, n] of Object.entries(npcs)) {
    const seen = enc?.foes[id]
    if (standing(n)) out[id] = { name: seen?.name ?? n.name, npc: true, dice: all((k) => npcDice(n, k, skills)), ...(isHidden(n) && !seen && { hidden: true }) }
  }
  return out
}
export const known = (list: Record<string, Opponent>) => Object.fromEntries(Object.entries(list).filter(([, o]) => !o.hidden).sort(([a], [b]) => a.localeCompare(b)))
