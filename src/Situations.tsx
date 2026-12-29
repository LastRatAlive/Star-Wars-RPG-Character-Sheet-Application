import { type Ranked, rerollGone, says, type Situation, skillNotes } from './rules/talentDice'
import { RulesText } from './Symbols'

// A checkbox for each talent that could change this roll. Whoever is rolling decides.
export function Situations({ list, ticked, onChange }: { list: Situation[]; ticked: string[]; onChange: (keys: string[]) => void }) {
  return <>{list.map((s) => (
    <label key={s.key} className="toggle talent-use"><input type="checkbox" checked={ticked.includes(s.key)} onChange={(e) => onChange(e.target.checked ? [...ticked, s.key] : ticked.filter((k) => k !== s.key))} />
      <span><b>{s.name}</b> {says(s.dice)}<small className="muted"><RulesText text={s.text} /></small></span></label>))}</>
}

// Under a skill's name: talents that can change the roll, and any reroll they have.
export const TalentNotes = ({ talents, skill, used }: { talents: Ranked[]; skill: string; used?: string[] }) =>
  <>{skillNotes(talents, skill, used).map((n) => <small key={n} className={`${rerollGone(n) ? 'muted' : 'ok-text'} talent-note`}>{n}</small>)}</>
