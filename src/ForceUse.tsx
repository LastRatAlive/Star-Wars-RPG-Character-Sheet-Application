import { useState } from 'react'
import type { Destiny } from './actions'
import { BottomSheet } from './BottomSheet'
import { at } from './campaign'
import { useDoc } from './data'
import { useEncounter } from './Encounter'
import { takeTurn } from './encounterActions'
import { startMorality } from './moralityActions'
import { commitDice, type ForceUser, giveIn, setDarkSide } from './forceActions'
import { useGuest } from './guest'
import { DicePool, useAnnounce, useRoll } from './Rolls'
import { SAMPLE } from './sample'
import { type GameData, type Sheet, type SkillInfo, talentRanks } from './rules/character'
import { commitCost, committedDice, forceRating, pointCosts, pointsFrom, statblockForce, upgrades } from './rules/forcePower'
import type { Npc } from './rules/npc'
import type { Die, RollResult } from './rules/roller'

type Run = (p: Promise<unknown>) => void
interface Part { name: string; text: string; ranks: number }
interface Source { name: string; parts: Part[] }
interface Props {
  who: ForceUser; name: string; hidden?: boolean
  rating: number // Force dice free to roll
  dark: boolean
  conflict?: boolean // they use Morality, so dark results also give Conflict
  skills: Record<string, SkillInfo>; dice: (skill: string) => Die[]
  sources: Source[]; first?: number
}

function Stepper({ label, value, min = 0, max, onChange }: { label: string; value: number; min?: number; max: number; onChange: (n: number) => void }) {
  return <span className="stepper">{label} <button aria-label={`Fewer: ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button><b>{value}</b><button aria-label={`More: ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button></span>
}

// A Force power check: roll, choose whether to use the tempting results, then spend the points.
function ForceDialog({ who, name, hidden, rating, dark, conflict, skills, dice, sources, first = 0, onClose }: Props & { onClose: () => void }) {
  const { enc, people: { isGM, player } } = useEncounter()
  const guest = useGuest(), rollIt = useRoll(), announce = useAnnounce()
  const pool = useDoc<Destiny>(at('settings/destiny'), !guest)
  const [picked, setSource] = useState(first)
  const [force, setForce] = useState(rating)
  const [skill, setSkill] = useState('')
  const [difficulty, setDifficulty] = useState(2)
  const [challenge, setChallenge] = useState(0)
  const [action, setAction] = useState(true)
  const [rolling, setRolling] = useState(false)
  const [r, setR] = useState<RollResult | null>(null)
  const [want, setWant] = useState(1)
  const [used, setUsed] = useState(0) // tempting results paid for
  const [busy, setBusy] = useState(false)
  const [spent, setSpent] = useState<{ name: string; cost: number }[]>([])
  const [error, setError] = useState('')
  const source = sources[picked]
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const all: Die[] = [...Array<Die>(force).fill('w'), ...(skill ? [...dice(skill), ...Array<Die>(difficulty).fill('p'), ...Array<Die>(challenge).fill('r')] : [])]
  // Dark side characters the GM runs flip a dark side point; everyone else flips a light one.
  const side = dark && isGM && who.kind === 'npc' ? 'dark' : 'light'
  const go = () => {
    setRolling(true); setError('')
    if (enc && action) run(takeTurn(who.kind, who.id, enc, { actions: 1 }))
    rollIt(name, `${source?.name ?? 'Force power'}${skill ? ` with ${skills[skill].name}` : ''}`, all, undefined, undefined, hidden, setR)
  }
  const { free, tempting } = r ? pointsFrom(r, dark) : { free: 0, tempting: 0 }
  const total = free + used, left = total - spent.reduce((n, s) => n + s.cost, 0)
  const other = dark ? 'light' : 'dark', none = !!pool && pool[side] < 1
  const take = () => { setBusy(true); run(giveIn(who, want, dark, side, player).then(() => setUsed(want)).finally(() => setBusy(false))) }
  const buy = (what: string, cost: number) => setSpent((l) => [...l, { name: what, cost }])
  const undo = (what: string) => setSpent((l) => { const i = l.map((s) => s.name).lastIndexOf(what); return l.filter((_, j) => j !== i) })
  const count = (what: string) => spent.filter((s) => s.name === what).length
  const done = () => {
    const names = [...new Set(spent.map((s) => s.name))].map((n) => (count(n) > 1 ? `${n} ×${count(n)}` : n))
    if (names.length) announce(name, `${source?.name ?? 'The Force'}: ${names.join(', ')}`, hidden)
    onClose()
  }
  const spend = (what: string, costs: number[]) => <span className="row tight">
    {count(what) > 0 && <><b>×{count(what)}</b><button aria-label={`Undo ${what}`} onClick={() => undo(what)}>Undo</button></>}
    {costs.map((c) => <button key={c} disabled={left < c} aria-label={`Spend ${c} on ${what}`} onClick={() => buy(what, c)}>Spend {c}</button>)}</span>
  const parts = (use: boolean) => source?.parts.map((p) => <div key={p.name} className="force-part"><div className="row wrap"><b>{p.name}{p.ranks > 1 && ` (${p.ranks} bought)`}</b>{use && spend(p.name, pointCosts(p.text))}</div><p className="small">{p.text}</p></div>)
  return (
    <BottomSheet wide title={`${name} uses the Force`} onClose={onClose} footer={r ? <><span role="status"><b>{left}</b> of {total} Force {total === 1 ? 'point' : 'points'} left</span><button className="primary" onClick={done}>Done</button></>
      : <><DicePool dice={all} /><button className="primary" disabled={rolling || force < 1} onClick={go}>{rolling ? 'Rolling…' : 'Roll'}</button></>}>
      {error && <p className="bad-text" role="alert">{error}</p>}
      {!r ? <>
        <div className="form">
          {sources.length > 1 && <label className="full">Power <select value={picked} onChange={(e) => setSource(+e.target.value)}>{sources.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>}
          <label className="full">Together with <select value={skill} onChange={(e) => setSkill(e.target.value)}><option value="">Just the Force dice</option>
            {Object.entries(skills).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>
        </div>
        <div className="row wrap"><Stepper label="Force dice" value={force} min={1} max={rating} onChange={setForce} />
          {skill && <><Stepper label="Difficulty" value={difficulty} max={5} onChange={setDifficulty} /><Stepper label="Challenge" value={challenge} max={5} onChange={setChallenge} /></>}</div>
        <p className="muted small">{skill ? "For an opposed check, set these from the target's skill." : 'Against a player character, or a strong enemy, add a skill to make it opposed: usually Discipline.'}</p>
        {enc && <label className="row"><input type="checkbox" checked={action} onChange={(e) => setAction(e.target.checked)} /> Uses their action this turn</label>}
      </> : <>
        {skill && !r.succeeded && <p className="warn-text">The check failed, so the power doesn't do what they were trying to do.</p>}
        <p>{free} {dark ? 'dark' : 'light'}, {tempting} {other}. {used > 0 ? `They used ${used} ${other}.` : ''}</p>
        {tempting > 0 && used === 0 && <div className={`tempt ${dark ? '' : 'dark'}`}>
          <b>Use the {other} side too?</b>
          <p className="small">Each one is another Force point and costs 1 strain{!dark && conflict && ' and 1 Conflict'}. It also flips one destiny point from {side} to {side === 'light' ? 'dark' : 'light'}, however many they use.{pool === null && " The app's destiny pool isn't running, so flip it at the table."}</p>
          {none ? <p className="warn-text">There are no {side} side destiny points left, so they can't.</p>
            : <div className="row wrap"><Stepper label={`${other[0].toUpperCase()}${other.slice(1)} results`} value={Math.min(want, tempting)} min={1} max={tempting} onChange={setWant} /><button disabled={busy} onClick={take}>Use {want}: {want} strain{!dark && conflict && `, ${want} Conflict`}</button></div>}
        </div>}
        {total === 0 && tempting === 0 && <p>No Force points this time.</p>}
      </>}
      {parts(!!r)}
      {r && <div className="force-part"><div className="row wrap"><b>Something else</b>{spend('Something else', [1])}</div></div>}
      {r && total > 0 && <p className="muted small">Points left over are lost. The app doesn't change the target, so apply the effects by hand.</p>}
    </BottomSheet>
  )
}

// A character's Force powers during play: dice, ongoing effects, and a button to use each one.
export function ForcePanel({ id, name, sheet, data, dice, run }: { id: string; name: string; sheet: Sheet; data: GameData; dice: (skill: string) => Die[]; run: Run }) {
  const { people: { isGM } } = useEncounter()
  const [open, setOpen] = useState<number | null>(null)
  const rating = forceRating(sheet, data), mine = (sheet.powers ?? []).flatMap((p) => { const info = data.powers?.[p.key]; return info ? [{ ...p, info }] : [] })
  if (rating < 1 && mine.length === 0) return null
  const held = sheet.committed ?? [], free = Math.max(0, rating - committedDice(held))
  const talents = talentRanks(sheet, data.specs).map(({ cell, ranks }): Part => ({ name: cell.name, text: cell.text, ranks }))
  const powers = mine.map(({ info, bought }): Source => ({ name: info.name, parts: [{ name: info.cells[0].name, text: info.cells[0].text, ranks: 1 }, ...upgrades(info, bought).map(({ cell, ranks }) => ({ name: cell.name, text: cell.text, ranks }))] }))
  const withPoints = talents.filter((t) => pointCosts(t.text).length > 0)
  const sources = [...powers, ...(withPoints.length ? [{ name: 'Force talents', parts: withPoints }] : []), ...(powers.length + withPoints.length === 0 ? [{ name: 'Force check', parts: [] }] : [])]
  const ongoing = [...powers.flatMap((s) => s.parts.map((p) => ({ name: `${s.name}: ${p.name.replace(/^Control: /, '')}`, text: p.text }))), ...talents]
    .map((o) => ({ ...o, dice: commitCost(o.text) })).filter((o) => o.dice > 0 && !held.some((c) => c.name === o.name))
  const change = (what: string, by: number) => run(commitDice(id, what, by, rating))
  const use = (i: number) => <button className="primary" disabled={free < 1} title={free < 1 ? 'All of their Force dice are committed' : ''} onClick={() => setOpen(i)}>Use {sources[i].name}</button>
  return <>
    <h3>The Force</h3>
    <p className="row wrap"><span><b>{free}</b> of {rating} Force dice free</span>{sheet.darkSide && <em className="bad-text">Dark side Force user</em>}
      {sheet.morality && <span>Conflict <b>{sheet.conflict ?? 0}</b></span>}
      {isGM && id !== SAMPLE && !sheet.morality && <><button onClick={() => run(startMorality(id))}>Use Morality</button><label><input type="checkbox" checked={!!sheet.darkSide} onChange={(e) => run(setDarkSide(id, e.target.checked))} /> Dark side Force user</label></>}</p>
    {held.map((c) => <div key={c.name} className="row item"><span><b>{c.name}</b> <small className="muted">ongoing</small></span>
      <span className="row tight"><span className="stepper"><button aria-label={`Free a die from ${c.name}`} onClick={() => change(c.name, -1)}>−</button><b>{c.dice}</b><button aria-label={`Commit another die to ${c.name}`} disabled={free < 1} onClick={() => change(c.name, 1)}>+</button></span><button onClick={() => change(c.name, -c.dice)}>End</button></span></div>)}
    {ongoing.length > 0 && <div className="row wrap"><span className="muted">Commit dice:</span>{ongoing.map((o) => <button key={o.name} disabled={o.dice > free} title={o.text} onClick={() => change(o.name, o.dice)}>{o.name} ({o.dice})</button>)}</div>}
    {sources.map((s, i) => <div key={s.name} className="talent-line"><div className="row wrap"><b>{s.name}</b>{use(i)}</div>
      {i < powers.length && <><p>{s.parts[0].text}</p>{s.parts.length > 1 && <ul>{s.parts.slice(1).map((p) => <li key={p.name}><b>{p.name}{p.ranks > 1 && ` ×${p.ranks}`}</b> {p.text}</li>)}</ul>}</>}</div>)}
    {open !== null && <ForceDialog who={{ kind: 'character', id }} name={name} rating={free} dark={!!sheet.darkSide} conflict={!!sheet.morality} skills={data.skills} dice={dice} sources={sources} first={open} onClose={() => setOpen(null)} />}
  </>
}

// The same check for an NPC whose statblock lists a Force rating.
export function NpcForce({ id, npc, name, skills, dice, hidden }: { id: string; npc: Npc; name: string; skills: Record<string, SkillInfo>; dice: (skill: string) => Die[]; hidden: boolean }) {
  const [open, setOpen] = useState(false)
  const force = statblockForce(npc.talents)
  const [dark, setDark] = useState(force.dark)
  if (force.rating < 1) return null
  const sources = force.powers.length ? force.powers.map((p): Source => ({ name: p.name, parts: [{ ...p, ranks: 1 }] })) : [{ name: 'Force check', parts: [] }]
  return <div className="row wrap"><button onClick={() => setOpen(true)}>Use the Force…</button><label><input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} /> Dark side</label><span className="muted small">Force rating {force.rating}</span>
    {open && <ForceDialog who={{ kind: 'npc', id }} name={name} hidden={hidden} rating={force.rating} dark={dark} skills={skills} dice={dice} sources={sources} onClose={() => setOpen(false)} />}</div>
}
