import { useAsk } from './Rolls'
import { type GameData, type Sheet, skillDice, talentRanks } from './rules/character'
import type { Die } from './rules/roller'
import { optionsFor } from './rules/talentDice'

// Opens the roll window for a skill, with any talents that could change it. `rest` is everything else in the pool.
export function useSkillRoll(who: string, sheet: Sheet, data: GameData | undefined, rest: Die[]) {
  const ask = useAsk()
  return (skill: string) => {
    if (!data) return
    const talents = optionsFor(talentRanks(sheet, data.specs), skill)
    ask({ skill, who, what: data.skills[skill].name, dice: [...skillDice(sheet, skill, data, talents.length > 0), ...rest], talents })
  }
}
