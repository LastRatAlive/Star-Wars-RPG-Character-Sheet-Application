import { useState } from 'react'
import * as act from './actions'
import { BottomSheet } from './BottomSheet'
import { markTalent } from './careActions'
import { takeTurn } from './encounterActions'
import { type Run, useEncounter } from './Encounter'
import { DicePool, useRoll } from './Rolls'
import { Joining } from './Pass'
import { type GameData, nowChars, type Sheet, skillDice, talentRanks } from './rules/character'
import { DEFENSIVE_KEYS } from './rules/defend'
import { effectsNow, hinder } from './rules/effects'
import type { Die } from './rules/roller'
import { optionsFor, tickedDice } from './rules/talentDice'
import { canPress, type TalentUse, talentUses, WHEN, type When } from './rules/talentUse'
import { actionsUsed, spentNow } from './rules/turn'
import { SAMPLE } from './sample'
import { Situations } from './Situations'
import { RulesText } from './Symbols'

interface Props { id: string; name: string; sheet: Sheet; data: GameData; run: Run }
const strainText = (u: TalentUse) => u.strain && (u.strain.least === u.strain.most ? `${u.strain.least} strain` : `up to ${u.strain.most} strain`)

// Everything a character can choose to do with their talents. `turn` groups it for a fight and
// adds what anyone can do.
export function TalentList({ id, name, sheet, data, run, turn = false }: Props & { turn?: boolean }) {
  const { enc } = useEncounter()
  const [using, setUsing] = useState('')
  const [said, setSaid] = useState('')
  const uses = talentUses(talentRanks(sheet, data.specs), { chars: nowChars(sheet), skills: sheet.skills }, data.skills)
  const open = uses.find((u) => u.talent.cell.key === using)

  // Counts the action or maneuver in a fight, and suffers the strain.
  const pay = async (u: TalentUse, strain: number) => {
    if (enc && u.when === 'action') await takeTurn('character', id, enc, { actions: 1 })
    if (enc && u.when === 'maneuver') await takeTurn('character', id, enc, { moves: 1 })
    if (strain) await act.bump(id, 'strain', strain)
    if (u.often) await markTalent(id, u.talent.cell.key, u.often, true)
    const did = [enc && u.when === 'action' && 'your action', enc && u.when === 'maneuver' && 'a maneuver', strain > 0 && `${strain} strain`].filter(Boolean).join(' and ')
    setSaid(`${u.talent.cell.name} used${did && `, for ${did}`}.`)
  }
  const line = (u: TalentUse) => {
    const { cell, ranks } = u.talent, gone = !!sheet.used?.includes(cell.key), tags = [!turn && WHEN[u.when], u.check && u.check.skills.map((k) => data.skills[k].name).slice(0, 3).join(' or ') + (u.check.skills.length > 3 ? '…' : ''), strainText(u), !u.often && u.limit].filter(Boolean).join(' · ')
    return (
      <div key={cell.key} className={`talent-use-line ${gone ? 'used' : ''}`}><div className="grow">
        <p className="talent-line"><b>{cell.name}{ranks > 1 && ` ${ranks}`}</b> <em className="muted">{tags}</em> <RulesText text={cell.text} /></p>
        {u.often && id !== SAMPLE && <label className="toggle small"><input type="checkbox" checked={gone} aria-label={`${cell.name} used this ${u.often}`} onChange={(e) => run(markTalent(id, cell.key, u.often!, e.target.checked))} /> Used this {u.often}</label>}</div>
        {enc && DEFENSIVE_KEYS.includes(cell.key) ? <small className="muted">Under When attacked</small> : canPress(u, !!enc) && <button aria-label={`Use ${cell.name}`} disabled={gone} title={gone ? `Untick Used this ${u.often} to use it again` : ''} onClick={() => { setSaid(''); setUsing(cell.key) }}>Use</button>}
      </div>)
  }
  const spent = enc && spentNow(sheet.spent, enc)
  const gone: Partial<Record<When, string>> = spent ? { ...(actionsUsed(spent) > 0 && { action: 'used this turn' }), ...(spent.moves > 0 && { maneuver: spent.moves > 1 ? 'both used this turn' : 'one used; a second usually costs 2 strain' }) } : {}
  const anyone: Partial<Record<When, string>> = {
    action: 'Anyone can attack, make a skill check, or treat someone.',
    maneuver: 'Anyone can move, aim, take cover, guard, stand up, draw or reload a weapon, or use a stimpack.',
  }
  return (
    <>
      {said && <p className="note" role="status">{said}</p>}
      {!turn ? uses.map(line) : (Object.keys(WHEN) as When[]).map((w) => {
        const list = uses.filter((u) => u.when === w)
        return (list.length > 0 || anyone[w]) && <div key={w} className="can-do"><h4>{WHEN[w]}{gone[w] && <small className="muted"> {gone[w]}</small>}</h4>{anyone[w] && <p className="muted small">{anyone[w]}</p>}{list.map(line)}</div>
      })}
      {open && <UseWindow key={using} use={open} name={name} sheet={sheet} data={data} fighting={!!enc} hindered={hinder(effectsNow(sheet.effects, enc, name))} onClose={() => setUsing('')} onPay={(strain) => run(pay(open, strain))} />}
    </>
  )
}

function UseWindow({ use, name, sheet, data, fighting, hindered, onClose, onPay }: { use: TalentUse; name: string; sheet: Sheet; data: GameData; fighting: boolean; hindered: Die[]; onClose: () => void; onPay: (strain: number) => void }) {
  const rollIt = useRoll()
  const { check, strain, talent: { cell }, when } = use
  const [skill, setSkill] = useState(check?.skills[0] ?? '')
  const [difficulty, setDifficulty] = useState(check?.difficulty ?? 0)
  const [suffer, setSuffer] = useState(strain?.least ?? 0)
  const offered = skill ? optionsFor(talentRanks(sheet, data.specs), skill) : []
  const [ticks, setTicks] = useState<Record<string, string[]>>({})
  const ticked = ticks[skill] ?? offered.filter((o) => o.on).map((o) => o.key)
  // A few talents roll a skill with a different characteristic.
  const rules = check?.char ? { ...data, skills: { ...data.skills, [skill]: { ...data.skills[skill], char: check.char } } } : data
  const dice: Die[] = check ? [...skillDice(sheet, skill, rules, true), ...tickedDice(offered, ticked), ...Array<Die>(difficulty).fill('p'), ...Array<Die>(check.challenge).fill('r'), ...hindered] : []
  const cost = [fighting && when === 'action' && 'your action', fighting && when === 'maneuver' && 'a maneuver', suffer > 0 && `${suffer} strain`].filter(Boolean).join(' and ')
  const go = () => {
    onClose()
    if (check) rollIt(name, `${cell.name} (${data.skills[skill].name})`, dice, undefined, undefined, undefined, () => onPay(suffer))
    else onPay(suffer)
  }
  return (
    <BottomSheet title={cell.name} onClose={onClose}>
      <div className="attack">
        <p><RulesText text={cell.text} /></p>
        {check && check.skills.length > 1 && <><h3>Skill</h3><div className="targets">{check.skills.map((k) => <button key={k} aria-pressed={k === skill} onClick={() => setSkill(k)}>{data.skills[k].name}</button>)}</div></>}
        {check && <p><span className="stepper"><i className="die die-p" />Difficulty <button aria-label="Less difficulty" disabled={!difficulty} onClick={() => setDifficulty(difficulty - 1)}>−</button><b>{difficulty}</b><button aria-label="More difficulty" disabled={difficulty > 4} onClick={() => setDifficulty(difficulty + 1)}>+</button></span></p>}
        {strain && strain.most > strain.least && <label className="row">Strain to suffer <select value={suffer} onChange={(e) => setSuffer(+e.target.value)}>{Array.from({ length: strain.most - strain.least + 1 }, (_, i) => strain.least + i).map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
        {offered.length > 0 && <><h3>Talents</h3><Situations list={offered} ticked={ticked} onChange={(t) => setTicks({ ...ticks, [skill]: t })} /></>}
        {check && <><p><DicePool dice={dice} /></p><Joining who={name} /></>}
        {check?.force && <p className="muted small">This one also adds Force dice. Add them in the dice tray first.</p>}
        {check && <p className="muted small">The difficulty is from the talent. Dice you set in the tray join too.</p>}
        <p className="small">{cost ? `Uses ${cost}.` : 'Costs nothing.'}{use.often ? ` It works ${use.limit}, so this checks it off.` : use.limit && ` It works ${use.limit}, so keep track of that yourself.`}</p>
        <button className="primary roll-now" onClick={go}>{check ? 'Roll' : 'Use it'}</button>
      </div>
    </BottomSheet>
  )
}
