import { useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { DicePool } from './Rolls'
import { type GameData, type Sheet, skillDice, talentRanks } from './rules/character'
import type { Die } from './rules/roller'
import { optionsFor, tickedDice } from './rules/talentDice'
import { Situations } from './Situations'

// Rolls a skill, stopping to ask first when a talent could change it. `rest` is everything else in the pool.
export function useSkillRoll(sheet: Sheet, data: GameData | undefined, rest: Die[], rollIt: (what: string, dice: Die[]) => void) {
  const [asking, setAsking] = useState<{ skill: string; ticked: string[] } | null>(null)
  const list = asking && data ? optionsFor(talentRanks(sheet, data.specs), asking.skill) : []
  const roll = (skill: string) => {
    if (!data) return
    const options = optionsFor(talentRanks(sheet, data.specs), skill)
    if (options.length) setAsking({ skill, ticked: options.filter((o) => o.on).map((o) => o.key) })
    else rollIt(data.skills[skill].name, [...skillDice(sheet, skill, data), ...rest])
  }
  const dice = asking && data ? [...skillDice(sheet, asking.skill, data, true), ...tickedDice(list, asking.ticked)] : []
  const dialog = asking && data && (
    <BottomSheet title={data.skills[asking.skill].name} onClose={() => setAsking(null)}>
      <div className="attack">
        <h3>Talents</h3>
        <Situations list={list} ticked={asking.ticked} onChange={(ticked) => setAsking({ ...asking, ticked })} />
        <p><DicePool dice={[...dice, ...rest]} /></p>
        <p className="muted small">Dice you set in the tray join too. Removed setback counts those.</p>
        <button className="primary roll-now" onClick={() => { setAsking(null); rollIt(data.skills[asking.skill].name, [...dice, ...rest]) }}>Roll</button>
      </div>
    </BottomSheet>)
  return { roll, dialog }
}
