import { useState } from 'react'
import type { Destiny } from './actions'
import { BottomSheet } from './BottomSheet'
import { at } from './campaign'
import { useDoc } from './data'
import { useEncounter } from './Encounter'
import { takeTurn } from './encounterActions'
import { type Aimed, Land, TargetPicker } from './ForceTarget'
import { useFacing } from './facing'
import { payDodge } from './encounterActions'
import { PowerTree } from './ForcePowers'
import { startMorality } from './moralityActions'
import { commitDice, type ForceUser, giveIn, setDarkSide, setNpcPowers } from './forceActions'
import { useGuest } from './guest'
import { DicePool, useAnnounce, useRoll } from './Rolls'
import { SAMPLE } from './sample'
import { type GameData, nowChars, type Sheet, type SkillInfo, talentRanks } from './rules/character'
import { addPower, commitCost, type Committed, committedDice, forceRating, pointCosts, pointsFrom, type OwnedPower, type PowerInfo, statblockForce, upgrades } from './rules/forcePower'
import { facing, findPower, type Gift, gift, isAttack, type Mode, usedDark, type User } from './rules/forceFight'
import { charsNow } from './rules/crits'
import { aimDice, aimNow, guardedNow, type Stance } from './rules/stance'
import { usePatients } from './patients'
import { usePowers } from './useCharacters'
import { type Npc, npcRank } from './rules/npc'
import type { Die, RollResult } from './rules/roller'
import { RulesText } from './Symbols'

type Run = (p: Promise<unknown>) => void
interface Part { name: string; text: string; ranks: number }
interface Source { name: string; parts: Part[]; gift?: Gift | null }
interface Props {
  who: ForceUser; name: string; hidden?: boolean
  rating: number // Force dice free to roll
  dark: boolean
  conflict?: boolean // they use Morality, so dark results also give Conflict
  skills: Record<string, SkillInfo>; dice: (skill: string) => Die[]
  sources: Source[]; first?: number
  user: User; stance?: Stance; trueName?: string // trueName: what the turn order knows an NPC by, when that isn't `name`
}

function Stepper({ label, value, min = 0, max, onChange }: { label: string; value: number; min?: number; max: number; onChange: (n: number) => void }) {
  return <span className="stepper">{label} <button aria-label={`Fewer: ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button><b>{value}</b><button aria-label={`More: ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button></span>
}

// A Force power check: roll, choose whether to use the tempting results, then spend the points.
function ForceDialog({ who, name, hidden, rating, dark, conflict, skills, dice, sources, first = 0, user, stance, trueName, onClose }: Props & { onClose: () => void }) {
  const { enc, targetsOf, people: { isGM, player, email, npcs } } = useEncounter()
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
  const [aimed, setAimed] = useState<Aimed | null>(null)
  const [paid, setPaid] = useState(0) // points that went into what landed on a target
  const source = sources[picked], power = who.id === SAMPLE ? null : source?.gift
  const patients = usePatients({ who: { kind: who.kind === 'npc' ? 'npc' : 'pc', id: who.id }, name, droid: false })
  // An NPC the GM runs goes for the players' side; everyone else goes for the enemy.
  const list = (m: Mode) => (m === 'heal' ? patients.flatMap(([, l]) => l).filter((p) => !p.droid).map((p) => ({ id: p.who.id, name: p.name, state: '', kind: p.who.kind === 'pc' ? 'pc' as const : 'foe' as const }))
    : targetsOf(who.kind === 'npc' && isGM && !npcs[who.id]?.player ? 'pc' : 'foe'))
  const met = useFacing(aimed && aimed.mode !== 'heal' ? aimed.targets : [])
  const attack = !!aimed && isAttack(aimed.mode), foes = aimed && met ? facing(aimed.mode, aimed.plan, met) : []
  const check = attack || foes.length > 0 // a skill check they can't leave out
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const hands: Die[] = attack ? [...aimDice(aimNow(stance, enc), false), ...(guardedNow(stance, enc, trueName ?? name, who.kind === 'npc' ? who.id : undefined) ? ['s' as const] : [])] : []
  const all: Die[] = [...Array<Die>(force).fill('w'), ...(check ? [...dice(skill || 'DISC'), ...foes, ...hands] : skill ? [...dice(skill), ...Array<Die>(difficulty).fill('p'), ...Array<Die>(challenge).fill('r')] : [])]
  // Dark side characters the GM runs flip a dark side point; everyone else flips a light one.
  const side = dark && isGM && who.kind === 'npc' ? 'dark' : 'light'
  const go = () => {
    setRolling(true); setError('')
    if (enc && action) run(takeTurn(who.kind, who.id, enc, { actions: 1 }))
    const t = attack ? aimed!.targets[0] : undefined, dodge = met?.[0]?.dodge
    if (enc && t && dodge) run(payDodge({ encounter: enc.id, by: email, player, attacker: hidden ? 'Someone' : name, weapon: hidden ? '' : source?.name ?? '', kind: t.kind, target: t.id }, dodge))
    rollIt(name, `${source?.name ?? 'Force power'}${aimed?.targets.length ? ` on ${aimed.targets.map((t) => t.name).join(', ')}` : ''}${check || skill ? ` with ${skills[skill || 'DISC']?.name}` : ''}`, all, undefined, undefined, hidden, setR)
  }
  const { free, tempting } = r ? pointsFrom(r, dark) : { free: 0, tempting: 0 }
  const total = free + used, left = total - paid - spent.reduce((n, s) => n + s.cost, 0)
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
  const parts = (use: boolean) => source?.parts.map((p) => <div key={p.name} className="force-part"><div className="row wrap"><b>{p.name}{p.ranks > 1 && ` (${p.ranks} bought)`}</b>{use && spend(p.name, pointCosts(p.text))}</div><p className="small"><RulesText text={p.text} /></p></div>)
  return (
    <BottomSheet wide title={`${name} uses the Force`} onClose={onClose} footer={r ? <><span role="status"><b>{left}</b> of {total} Force {total === 1 ? 'point' : 'points'} left</span><button className="primary" onClick={done}>Done</button></>
      : <><DicePool dice={all} /><button className="primary" disabled={rolling || force < 1 || (!!aimed && (!aimed.targets.length || !met))} onClick={go}>{rolling ? 'Rolling…' : aimed && !aimed.targets.length ? 'Pick a target' : 'Roll'}</button></>}>
      {error && <p className="bad-text" role="alert">{error}</p>}
      {!r ? <>
        <div className="form">
          {sources.length > 1 && <label className="full">Power <select value={picked} onChange={(e) => { setSource(+e.target.value); setAimed(null) }}>{sources.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>}
          {power && <div className="full"><TargetPicker gift={power} aimed={aimed} list={list} onChange={setAimed} /></div>}
          <label className="full">Together with <select value={check ? skill || 'DISC' : skill} onChange={(e) => setSkill(e.target.value)}>{!check && <option value="">Just the Force dice</option>}
            {Object.entries(skills).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>
        </div>
        <div className="row wrap"><Stepper label="Force dice" value={force} min={1} max={rating} onChange={setForce} />
          {skill && !check && <><Stepper label="Difficulty" value={difficulty} max={5} onChange={setDifficulty} /><Stepper label="Challenge" value={challenge} max={5} onChange={setChallenge} /></>}</div>
        <p className="muted small">{attack ? 'An attack: difficulty, their defense and any aiming are already in. Discipline is usual, but the GM can pick another skill.' : check ? 'They can resist, so this is opposed by their Discipline. The dice are already in.' : aimed ? 'If the GM lets them resist, add a skill and set the difficulty.' : skill ? "For an opposed check, set these from the target's skill." : 'Against a player character, or a strong enemy, add a skill to make it opposed: usually Discipline.'}</p>
        {enc && <label className="row"><input type="checkbox" checked={action} onChange={(e) => setAction(e.target.checked)} /> Uses their action this turn</label>}
      </> : <>
        {skill && !aimed && !r.succeeded && <p className="warn-text">The check failed, so the power doesn't do what they were trying to do.</p>}
        <p>{free} {dark ? 'dark' : 'light'}, {tempting} {other}. {used > 0 ? `They used ${used} ${other}.` : ''}</p>
        {tempting > 0 && used === 0 && <div className={`tempt ${dark ? '' : 'dark'}`}>
          <b>Use the {other} side too?</b>
          <p className="small">Each one is another Force point and costs 1 strain{!dark && conflict && ' and 1 Conflict'}. It also flips one destiny point from {side} to {side === 'light' ? 'dark' : 'light'}, however many they use.{pool === null && " The app's destiny pool isn't running, so flip it at the table."}</p>
          {none ? <p className="warn-text">There are no {side} side destiny points left, so they can't.</p>
            : <div className="row wrap"><Stepper label={`${other[0].toUpperCase()}${other.slice(1)} results`} value={Math.min(want, tempting)} min={1} max={tempting} onChange={setWant} /><button disabled={busy} onClick={take}>Use {want}: {want} strain{!dark && conflict && `, ${want} Conflict`}</button></div>}
        </div>}
        {total === 0 && tempting === 0 && <p>No Force points this time.</p>}
        {aimed && power && <Land who={who} name={name} hidden={hidden} power={source.name} gift={power} user={user} aimed={aimed} r={r} left={left} dark={usedDark(dark, free, used)} darkUser={dark} conflict={!!conflict} blocked={check && !r.succeeded}
          master={aimed.mode === 'bind' && power.has('MASTERY') && (check || !!skill) && r.succeeded} onAim={setAimed} onPaid={setPaid} />}
      </>}
      {aimed ? <details><summary>{r ? 'Spend points on something else' : 'What it can do'}</summary>{parts(!!r)}</details> : parts(!!r)}
      {r && <div className="force-part"><div className="row wrap"><b>Something else</b>{spend('Something else', [1])}</div></div>}
      {r && total > 0 && !aimed && <p className="muted small">Points left over are lost. The app doesn't change the target, so apply the effects by hand.</p>}
    </BottomSheet>
  )
}

// A power as the dialog needs it, with what they've bought.
const sourceFrom = (key: string, info: PowerInfo, bought: number[], dark: boolean): Source => ({
  name: info.name, gift: gift(key, info, bought, dark), parts: [{ name: info.cells[0].name, text: info.cells[0].text, ranks: 1 }, ...upgrades(info, bought).map(({ cell, ranks }) => ({ name: cell.name, text: cell.text, ranks }))],
})
interface Lasting { name: string; text: string; dice: number }
const lasting = (sources: Source[], more: Part[], held: Committed[]): Lasting[] => [...sources.flatMap((s) => s.parts.map((p) => ({ name: `${s.name}: ${p.name.replace(/^Control: /, '')}`, text: p.text }))), ...more]
  .map((o) => ({ ...o, dice: commitCost(o.text) })).filter((o) => o.dice > 0 && !held.some((c) => c.name === o.name))

// Dice held on ongoing effects, and the effects they could hold more on.
function Ongoing({ held, free, more, onChange }: { held: Committed[]; free: number; more: Lasting[]; onChange: (what: string, by: number) => void }) {
  return <>
    {held.map((c) => <div key={c.name} className="row item"><span><b>{c.name}</b> <small className="muted">ongoing</small></span>
      <span className="row tight"><span className="stepper"><button aria-label={`Free a die from ${c.name}`} onClick={() => onChange(c.name, -1)}>−</button><b>{c.dice}</b><button aria-label={`Commit another die to ${c.name}`} disabled={free < 1} onClick={() => onChange(c.name, 1)}>+</button></span><button onClick={() => onChange(c.name, -c.dice)}>End</button></span></div>)}
    {more.length > 0 && <div className="row wrap"><span className="muted">Commit dice:</span>{more.map((o) => <button key={o.name} disabled={o.dice > free} title={o.text} onClick={() => onChange(o.name, o.dice)}>{o.name} ({o.dice})</button>)}</div>}
  </>
}

// A character's Force powers during play: dice, ongoing effects, and a button to use each one.
export function ForcePanel({ id, name, sheet, data, dice, run }: { id: string; name: string; sheet: Sheet; data: GameData; dice: (skill: string) => Die[]; run: Run }) {
  const { people: { isGM } } = useEncounter()
  const [open, setOpen] = useState<number | null>(null)
  const rating = forceRating(sheet, data), mine = (sheet.powers ?? []).flatMap((p) => { const info = data.powers?.[p.key]; return info ? [{ ...p, info }] : [] })
  if (rating < 1 && mine.length === 0) return null
  const now = nowChars(sheet), held = sheet.committed ?? [], free = Math.max(0, rating - committedDice(held))
  const talents = talentRanks(sheet, data.specs).map(({ cell, ranks }): Part => ({ name: cell.name, text: cell.text, ranks }))
  const powers = mine.map(({ key, info, bought }) => sourceFrom(key, info, bought, !!sheet.darkSide))
  const withPoints = talents.filter((t) => pointCosts(t.text).length > 0)
  const sources = [...powers, ...(withPoints.length ? [{ name: 'Force talents', parts: withPoints }] : []), ...(powers.length + withPoints.length === 0 ? [{ name: 'Force check', parts: [] }] : [])]
  const change = (what: string, by: number) => run(commitDice({ kind: 'character', id }, what, by, rating))
  const use = (i: number) => <button className="primary" disabled={free < 1} title={free < 1 ? 'All of their Force dice are committed' : ''} onClick={() => setOpen(i)}>Use {sources[i].name}</button>
  return <>
    <h3>The Force</h3>
    <p className="row wrap"><span><b>{free}</b> of {rating} Force dice free</span>{sheet.darkSide && <em className="bad-text">Dark side Force user</em>}
      {sheet.morality && <span>Conflict <b>{sheet.conflict ?? 0}</b></span>}
      {isGM && id !== SAMPLE && !sheet.morality && <><button onClick={() => run(startMorality(id))}>Use Morality</button><label><input type="checkbox" checked={!!sheet.darkSide} onChange={(e) => run(setDarkSide(id, e.target.checked))} /> Dark side Force user</label></>}</p>
    <Ongoing held={held} free={free} more={lasting(powers, talents, held)} onChange={change} />
    {sources.map((s, i) => <div key={s.name} className="talent-line"><div className="row wrap"><b>{s.name}</b>{use(i)}</div>
      {i < powers.length && <><p><RulesText text={s.parts[0].text} /></p>{s.parts.length > 1 && <ul>{s.parts.slice(1).map((p) => <li key={p.name}><b>{p.name}{p.ranks > 1 && ` ×${p.ranks}`}</b> <RulesText text={p.text} /></li>)}</ul>}</>}</div>)}
    {open !== null && <ForceDialog who={{ kind: 'character', id }} name={name} rating={free} dark={!!sheet.darkSide} conflict={!!sheet.morality} skills={data.skills} dice={dice} sources={sources} first={open} user={{ will: now.WIL, intellect: now.INT, medicine: sheet.skills.MED ?? 0 }} stance={sheet.stance} onClose={() => setOpen(null)} />}
  </>
}

// The same for an NPC. Its statblock gives the Force rating and may just name its powers; the GM
// can also give it whole trees, as player characters have.
export function NpcForce({ id, npc, name, skills, dice, hidden }: { id: string; npc: Npc; name: string; skills: Record<string, SkillInfo>; dice: (skill: string) => Die[]; hidden: boolean }) {
  const { people: { isGM } } = useEncounter()
  const [open, setOpen] = useState<number | null>(null)
  const [edit, setEdit] = useState(false)
  const [error, setError] = useState('')
  const force = statblockForce(npc.talents)
  const [dark, setDark] = useState(force.dark)
  const all = usePowers(force.rating > 0)
  if (force.rating < 1) return null
  const own = (npc.powers ?? []).filter((p) => all[p.key]), now = charsNow(npc.chars, npc.crits)
  const trees = own.map((p) => sourceFrom(p.key, all[p.key], p.bought, dark))
  const named = force.powers.flatMap((p): Source[] => {
    const key = findPower(all, p.name)
    if (key && own.some((o) => o.key === key)) return []
    // Nothing says which upgrades it has, except when it's plainly throwing things.
    const throws = key === 'MOVE' && /hurl|throw|damage/i.test(p.text) ? all[key].cells.findIndex((c) => c.key === 'MOVECONTROL1') : -1
    return [{ name: p.name, parts: [{ ...p, ranks: 1 }], gift: key ? gift(key, all[key], throws > 0 ? [0, throws] : [0], dark) : null }]
  })
  const sources = trees.length + named.length ? [...trees, ...named] : [{ name: 'Force check', parts: [] }]
  const held = npc.committed ?? [], free = Math.max(0, force.rating - committedDice(held))
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  return <div className="npc-force">
    <h3>The Force</h3>
    {error && <p className="bad-text">{error}</p>}
    <div className="row wrap"><span><b>{free}</b> of {force.rating} Force dice free</span><label><input type="checkbox" checked={dark} onChange={(e) => setDark(e.target.checked)} /> Dark side</label>{isGM && <button onClick={() => setEdit(true)}>Edit Force powers</button>}</div>
    <div className="row wrap">{sources.map((s, i) => <button key={i} className="primary" disabled={free < 1} onClick={() => setOpen(i)}>Use {s.name}</button>)}</div>
    <Ongoing held={held} free={free} more={lasting(trees, [], held)} onChange={(what, by) => run(commitDice({ kind: 'npc', id }, what, by, force.rating))} />
    {open !== null && <ForceDialog who={{ kind: 'npc', id }} name={name} trueName={npc.name} hidden={hidden} rating={free} dark={dark} skills={skills} dice={dice} sources={sources} first={open} user={{ will: now.WIL, intellect: now.INT, medicine: npcRank(npc, 'MED') }} stance={npc.stance} onClose={() => setOpen(null)} />}
    {edit && <PowerEditor name={npc.name} all={all} own={npc.powers ?? []} onSave={(l) => run(setNpcPowers(id, l))} onClose={() => setEdit(false)} />}
  </div>
}

// The GM ticks what an NPC knows. There's no XP to pay, so any upgrade will do.
function PowerEditor({ name, all, own, onSave, onClose }: { name: string; all: Record<string, PowerInfo>; own: OwnedPower[]; onSave: (l: OwnedPower[]) => void; onClose: () => void }) {
  const toggle = (key: string, i: number) => onSave(own.map((p) => (p.key !== key ? p : { ...p, bought: p.bought.includes(i) ? p.bought.filter((x) => x !== i) : [...p.bought, i].sort((a, b) => a - b) })))
  return <BottomSheet wide title={`${name}: Force powers`} onClose={onClose}>
    <label className="row">Add a power <select value="" onChange={(e) => onSave(addPower(own, e.target.value, 0))}><option value="" disabled>Choose one</option>
      {Object.entries(all).filter(([k]) => !own.some((p) => p.key === k)).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
    <p className="muted small">Tap an upgrade to add it or take it off. The Force rating comes from the statblock's "Force Rating" talent.</p>
    {own.filter((p) => all[p.key]).map((p) => <div key={p.key}><div className="row wrap"><h3>{all[p.key].name}</h3><button onClick={() => onSave(own.filter((x) => x !== p))}>Remove {all[p.key].name}</button></div>
      <PowerTree info={all[p.key]} onPick={(i) => toggle(p.key, i)} cell={(i) => ({ look: p.bought.includes(i) ? 'bought' : 'open', can: true, title: p.bought.includes(i) ? 'Take it off' : 'Add it' })} /></div>)}
  </BottomSheet>
}
