import { type Opponent, RESISTS } from './rules/opposed'
import { useEveryone, useKnown } from './useOpponents'
import { useScenes } from './scenesContext'
import { useSkills } from './useCharacters'

export interface Facing { id: string; who: Opponent; skill: string }
interface Props { who: string; skill: string; facing: Facing | null; onPick: (f: Facing | null) => void }

// Who a check is against. Picking someone puts their dice in the roll.
export const Against = ({ isGM, ...p }: Props & { isGM: boolean }) => (isGM ? <All {...p} /> : <Known {...p} />)
const All = (p: Props) => <Pick {...p} list={useEveryone() ?? {}} isGM />
const Known = (p: Props) => <Pick {...p} list={useKnown()} />

function Pick({ who, skill, facing, onPick, list, isGM }: Props & { list: Record<string, Opponent>; isGM?: boolean }) {
  const { skills } = useSkills()
  const ways = RESISTS[skill] ?? []
  // Those in the scene with them come first.
  const { all, live, lurking, named } = useScenes(), scene = named(who), cast = scene ? Object.keys((all ?? live).list[scene]?.cast ?? {}) : []
  const here = ([id, o]: [string, Opponent]) => cast.includes(`${o.npc ? 'npc' : 'character'}:${id}`)
  const people = Object.entries(list).filter(([, o]) => o.name !== who).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const group = (label: string, some: typeof people) => some.length > 0 && <optgroup label={label}>{some.map(([id, o]) => <option key={id} value={id}>{o.name}{o.hidden ? ' (hidden from players)' : lurking.includes(id) && ' (hiding here)'}</option>)}</optgroup>
  const near = people.filter(here), rest = people.filter((p) => !here(p)), more = near.length > 0
  return (
    <div className="against">
      <label className="row">Against <select value={facing?.id ?? ''} onChange={(e) => onPick(list[e.target.value] ? { id: e.target.value, who: list[e.target.value], skill: ways[0] } : null)}>
        <option value="">Nobody in particular</option>
        {group('In this scene', near)}{group(more ? 'Other NPCs' : 'NPCs', rest.filter(([, o]) => o.npc))}{group(more ? 'Other characters' : 'Characters', rest.filter(([, o]) => !o.npc))}</select></label>
      {facing && ways.length > 1 && <div className="row wrap"><span className="small muted">They resist with</span>{ways.map((k) => <button key={k} aria-pressed={facing.skill === k} onClick={() => onPick({ ...facing, skill: k })}>{skills?.[k]?.name ?? k}</button>)}</div>}
      {facing && ways.length === 1 && <p className="muted small">They resist with {skills?.[ways[0]]?.name ?? ways[0]}. Their dice are in.</p>}
      {!facing && !isGM && <p className="muted small">Not listed? Ask the GM how hard it is.</p>}
    </div>
  )
}
