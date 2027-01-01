import { nowChars, type Sheet, type SkillInfo } from './rules/character'
import { commandDice } from './rules/dice'
import { drugged } from './rules/drugs'
import type { Die } from './rules/roller'

// A character's own dice for a skill, with their wounds and drugs counted.
export const officerDice = (s: Sheet, skill: string, skills: Record<string, SkillInfo>): Die[] => drugged(commandDice(nowChars(s)[skills[skill].char], s.skills[skill] ?? 0, 0), s.under, skill, skills[skill].char)
