import { Portrait } from './Portrait'
import { SAMPLE } from './sample'
import { useMemo, useRef, useState } from 'react'
import * as act from './actions'
import { OwnerSelect } from './Characters'
import { RemoveCharacter } from './Removed'
import { DicePool, useRoll } from './Rolls'
import { Turn, useEncounter } from './Encounter'
import type { Bio, Member } from './model'
import {
  careerSkills, carried, CHARACTERISTICS, DEDICATION, derive, preview, skillDice, skillPrice, specPrice, talentPrice, talentRanks, wear,
  type CharKey, type Derived, type GameData, type Gear, type Request, type Sheet, type Weapon,
  nowChars,
} from './rules/character'
import type { Die } from './rules/roller'
import { fightSituations, ranksOf, rerollGone, rerolls, talentDamage, talentDice } from './rules/talentDice'
import { useSkillRoll } from './useSkillRoll'
import { TalentNotes } from './Situations'
import { TalentList } from './UseTalent'
import { useArmory, useGameData, type SpecIndex } from './useCharacters'
import { usePhone } from './usePhone'
import { GearCatalog, RulesLink, WeaponCatalog } from './Catalog'
import { addGear, limitOf, overLimit, toWeapon } from './rules/catalog'
import { Injuries } from './Crits'
import { isDroid, kitFrom, TALENTS } from './rules/medicine'
import { isClose, lessStrain, pairDice } from './rules/encounter'
import { effectsNow, hinder } from './rules/effects'
import { burden, heldDefense, qualities } from './rules/qualities'
import { skilledIn } from './rules/defend'
import { defenseNow, guardedNow } from './rules/stance'
import { Recover, Treat } from './Treat'
import { Drives } from './Drives'
import { SheetMorality } from './Morality'
import { Fold } from './Fold'
import { NotesPage, PlayerNotes } from './Notes'
import { SheetObligation } from './Obligation'
import { TalentTree } from './TalentTree'
import { committedDice } from './rules/forcePower'
import { ForcePowers } from './ForcePowers'
import { ForcePanel } from './ForceUse'
import { OwnedSignature, SignatureBrowser } from './Signatures'
import { TreeBrowser } from './TreeBrowser'
import { BLANK_WEAPON, WeaponForm } from './WeaponForm'
import { UsePoison } from './Poison'
import { OnDrugs, UseDrug } from './Drugs'
import { RulesText, SymbolKey } from './Symbols'

type Tab = 'actions' | 'talents' | 'equipment' | 'background' | 'notes'
const TABS: Record<Tab, string> = { actions: 'Actions', talents: 'Talents', equipment: 'Equipment', background: 'Background', notes: 'Notes' }
// On a phone the skills are a section of their own, and the labels have to fit six across.
const PHONE_TABS: Record<Tab | 'skills', string> = { skills: 'Skills', actions: 'Actions', talents: 'Talents', equipment: 'Gear', background: 'Bio', notes: 'Notes' }
type Run = (p: Promise<unknown>) => void

export function CharacterSheet({ id, bio, sheet, members, isGM, who, obligation, onBack }: {
  id: string; bio: Bio; sheet: Sheet; members: Record<string, Member> | undefined; isGM: boolean; who: string; obligation: { on: boolean; locked: boolean }; onBack: () => void
}) {
  const { data, index, error: dataError } = useGameData(sheet)
  const phone = usePhone()
  const [picked, setTab] = useState<Tab | 'skills' | null>(null)
  const tab = !picked || (picked === 'skills' && !phone) ? (phone ? 'skills' : 'actions') : picked
  const top = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const rollFor = useRoll()
  const { enc } = useEncounter()
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const stats = useMemo(() => data && derive(sheet, data.specs), [sheet, data])
  if (dataError) return <p className="loading">Couldn't load the rules data: {dataError}</p>
  // A newly approved specialization's tree may still be on its way.
  if (!data || !index || !stats || sheet.specs.some((s) => !data.specs[s.key])) return <p className="loading">Loading sheet…</p>

  const rollIt = (what: string, dice: Die[]) => rollFor(bio.name, what, [...dice, ...hinder(effectsNow(sheet.effects, enc, bio.name))])

  const section = <>
    {tab === 'actions' && <Actions id={id} name={bio.name} species={bio.species} sheet={sheet} data={data} run={run} />}
    {tab === 'talents' && <Talents id={id} sheet={sheet} data={data} index={index} locked={obligation.locked} run={run} />}
    {tab === 'equipment' && <Equipment id={id} name={bio.name} sheet={sheet} data={data} limit={stats.encumbrance} isGM={isGM} who={who} run={run} />}
    {tab === 'background' && <Background id={id} bio={bio} sheet={sheet} isGM={isGM} who={who} obligationOn={obligation.on} run={run} />}
    {tab === 'notes' && (id === SAMPLE ? <p className="muted">Players keep private notes here, which only they and the GM can read, and notes the whole table shares.</p> : isGM ? <PlayerNotes owner={sheet.owner} /> : <NotesPage email={sheet.owner} isGM={false} who={who} members={members} />)}
  </>
  const now = nowChars(sheet)
  const chars = (
    <div className="chars">
      {(Object.keys(CHARACTERISTICS) as CharKey[]).map((k) => <div key={k} className="char"><b className={now[k] < sheet.chars[k] ? 'bad-text' : now[k] > sheet.chars[k] ? 'ok-text' : ''} title={now[k] === sheet.chars[k] ? '' : `Usually ${sheet.chars[k]}`}>{now[k]}</b><span>{CHARACTERISTICS[k]}</span></div>)}
    </div>
  )
  const wounds = <Tracker label="Wounds" now={sheet.wounds} max={stats.wounds} over="Incapacitated" onBump={(d) => run(act.bump(id, 'wounds', d))} />
  const strain = <Tracker label="Strain" now={sheet.strain} max={stats.strain} over="Incapacitated" onBump={(d) => run(act.bump(id, 'strain', d))} />
  // Committed dice lower it for as long as they're held.
  const held = committedDice(sheet.committed)
  const rating = held ? { value: Math.max(0, stats.forceRating.value - held), parts: [...stats.forceRating.parts, { label: 'Committed', amount: -held }] } : stats.forceRating
  const defenses = <>
    <Stat label="Melee defense" stat={stats.meleeDefense} /><Stat label="Ranged defense" stat={stats.rangedDefense} />
    {stats.forceRating.value > 0 && <Stat label="Force rating" stat={rating} />}
  </>
  const goTo = (t: Tab | 'skills') => {
    setTab(t)
    // Start the new section from its top if the last one was scrolled.
    if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView()
  }

  return (
    <div className="sheet">
      {error && <div className="panel error-bar">{error}</div>}
      <section className="panel sheet-head">
        <Portrait name={bio.name} art={bio.art} onChange={(art) => act.updateBio(id, { art })} note={id === SAMPLE ? undefined : 'Everyone in the campaign can see it.'} />
        <div className="bio-main">
          <h1>{bio.name}</h1>
          <div className="muted">{[bio.rank, sheet.trueSpecies ? `${sheet.trueSpecies} (others see ${bio.species})` : bio.species, bio.career, bio.specs.join(', ')].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="xp"><b>{sheet.xpAvailable}</b> XP to spend<small className="muted">{sheet.xpTotal} earned</small></div>
        <div className="row wrap">
          {isGM && <OwnerSelect id={id} owner={sheet.owner} members={members} who={who} run={run} />}
          {isGM && <AwardXp onAward={(n) => run(act.awardXp(who, id, n))} />}
          <button onClick={onBack}>All characters</button>
          {isGM && id !== SAMPLE && <RemoveCharacter id={id} name={bio.name} who={who} run={run} onGone={onBack} />}
        </div>
      </section>

      {phone ? <>
        <div ref={top} className="section-top" />
        <div className="sheet-sticky">
          <div className="vitals-bar">{wounds}<Stat label="Soak" stat={stats.soak} />{strain}</div>
          <nav className="sections" aria-label="Character sheet sections">{(Object.keys(PHONE_TABS) as (Tab | 'skills')[]).map((t) => <button key={t} aria-current={tab === t ? 'true' : undefined} onClick={() => goTo(t)}>{PHONE_TABS[t]}</button>)}</nav>
        </div>
      </> : <>
        {chars}
        <div className="trackers">{wounds}{strain}<Stat label="Soak" stat={stats.soak} />{defenses}</div>
      </>}

      {obligation.locked && <p className="panel warn-text">The party's obligation is over 100, so nobody can spend XP until it comes down.</p>}
      {sheet.obligationNow?.mine && <p className="panel warn-text">{sheet.obligationNow.name ? `Your ${sheet.obligationNow.name} obligation is weighing on you` : 'Something is weighing on you'} this session. Strain threshold −{sheet.obligationNow.strain}.</p>}

      <Requests locked={obligation.locked} id={id} sheet={sheet} data={data} index={index} isGM={isGM} who={who} run={run} />

      {phone ? (tab === 'skills' ? <>{chars}<Skills id={id} sheet={sheet} data={data} rollIt={rollIt} locked={obligation.locked} run={run} /></>
        : <>{tab === 'actions' && <div className="trackers">{defenses}</div>}<section className="panel">{section}</section></>)
      : <div className="sheet-cols">
        <Skills id={id} sheet={sheet} data={data} rollIt={rollIt} locked={obligation.locked} run={run} />
        <div className="sheet-right">
          <section className="panel">
            <nav className="subtabs">{(Object.keys(TABS) as Tab[]).map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{TABS[t]}</button>)}</nav>
            {section}
          </section>
        </div>
      </div>}
    </div>
  )
}

const why = (d: Derived) => d.parts.map((p) => `${p.label} ${p.amount > 0 ? '+' : ''}${p.amount}`).join('\n') || 'Nothing adds to this'
const newId = () => Math.random().toString(36).slice(2, 10)

function Stat({ label, stat }: { label: string; stat: Derived }) {
  return <div className="tracker" title={why(stat)}><span>{label}</span><b>{stat.value}</b></div>
}

function Tracker({ label, now, max, over, onBump }: { label: string; now: number; max: Derived; over: string; onBump: (d: number) => void }) {
  const f = max.value ? now / max.value : 0
  return (
    <div className="tracker wide">
      <span title={why(max)}>{label}</span>
      <div className="row"><button aria-label={`Remove 1 ${label.toLowerCase()}`} disabled={now === 0} onClick={() => onBump(-1)}>−</button><b>{now} / {max.value}</b><button aria-label={`Add 1 ${label.toLowerCase()}`} onClick={() => onBump(1)}>+</button></div>
      <div className="bar"><div className={`bar-fill ${f < 0.5 ? 'ok' : f <= 1 ? 'warn' : 'bad'}`} style={{ width: `${Math.min(100, f * 100)}%` }} /></div>
      {now > max.value && <em className="bad-text">{over}</em>}
    </div>
  )
}

function AwardXp({ onAward }: { onAward: (n: number) => void }) {
  const [n, setN] = useState(10)
  return <span className="row tight"><input type="number" aria-label="XP to award" value={n} onChange={(e) => setN(+e.target.value)} /><button disabled={!n} onClick={() => onAward(n)}>Award XP</button></span>
}

function Skills({ id, sheet, data, rollIt, locked, run }: { locked: boolean; id: string; sheet: Sheet; data: GameData; rollIt: (what: string, dice: Die[]) => void; run: Run }) {
  const career = careerSkills(sheet, data)
  const [buying, setBuying] = useState(false)
  // Prices follow on from what is already waiting for approval.
  const after = preview(sheet, data).after
  const talents = talentRanks(sheet, data.specs), { roll, dialog } = useSkillRoll(sheet, data, [], rollIt)
  return (
    <section className="panel skills">
      <h2>Skills <button disabled={locked && !buying} onClick={() => setBuying(!buying)}>{buying ? 'Done' : 'Spend XP'}</button></h2>
      {dialog}
      {(['General', 'Combat', 'Knowledge'] as const).map((g) => (
        <div key={g}>
          <h3>{g}</h3>
          {Object.entries(data.skills).filter(([, s]) => s.group === g).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([key, s]) => {
            const dice = skillDice(sheet, key, data)
            const price = skillPrice(after, key, data)
            return (
              <div key={key} className="skill">
                <span className={`career ${career.has(key) ? 'yes' : ''}`} title={career.has(key) ? 'Career skill' : 'Not a career skill'} />
                <button className="skill-roll" title={`Roll ${s.name}`} onClick={() => roll(key)}>{s.name} <small className="muted inline">{CHARACTERISTICS[s.char].slice(0, 3)}</small><TalentNotes talents={talents} skill={key} used={sheet.used} /></button>
                <span className="rank">{sheet.skills[key] ?? 0}</span>
                {buying && !locked
                  ? <button className="buy" disabled={!price.ok || price.cost > after.xpAvailable} title={price.ok ? '' : price.why} onClick={() => run(act.addRequest(id, { id: newId(), kind: 'skill', skill: key }))}>{price.ok ? `+1 for ${price.cost}` : 'Max'}</button>
                  : <DicePool dice={dice} />}
              </div>
            )
          })}
        </div>
      ))}
    </section>
  )
}

function requestLabel(r: Request, data: GameData, index: SpecIndex) {
  if (r.kind === 'skill') return `a rank in ${data.skills[r.skill]?.name ?? r.skill}`
  if (r.kind === 'spec') return `${index[r.spec]?.name ?? r.spec} specialization`
  if (r.kind === 'signature') return `${data.signatures?.[r.ability]?.name ?? 'a signature ability'}, attached to ${index[r.spec]?.name ?? r.spec}`
  if (r.kind === 'upgrade') return `${data.signatures?.[r.ability]?.cells[r.cell]?.name ?? 'an upgrade'} (${data.signatures?.[r.ability]?.name ?? 'signature ability'})`
  if (r.kind === 'power') { const p = data.powers?.[r.power]; return r.cell === 0 ? `${p?.name ?? 'a'} Force power` : `${p?.cells[r.cell]?.name ?? 'an upgrade'} (${p?.name ?? 'Force power'})` }
  const cell = data.specs[r.spec]?.cells[r.cell]
  return `${cell?.name ?? 'a talent'} (${index[r.spec]?.name ?? r.spec})${r.char ? `, raising ${CHARACTERISTICS[r.char]}` : ''}`
}

function Requests({ locked, id, sheet, data, index, isGM, who, run }: { locked: boolean; id: string; sheet: Sheet; data: GameData; index: SpecIndex; isGM: boolean; who: string; run: Run }) {
  if (sheet.requests.length === 0) return null
  const { after, lines } = preview(sheet, data)
  return (
    <section className="panel requests">
      <h2>Waiting for the GM <span>{after.xpAvailable} XP left if approved</span></h2>
      {lines.map(({ request, cost, problem }) => {
        const label = requestLabel(request, data, index)
        return (
          <div key={request.id} className="row wrap">
            <span>{label} {problem ? <em className="bad-text">{problem}</em> : <b>{cost} XP</b>}</span>
            {isGM && <button className="primary" disabled={!!problem || locked} onClick={() => run(act.approveRequest(who, id, request.id, label, data))}>Approve</button>}
            <button onClick={() => run(act.dropRequest(id, request.id))}>{isGM ? 'Decline' : 'Cancel'}</button>
          </div>
        )
      })}
    </section>
  )
}

function Attacks({ id, name, sheet, data, run }: { id: string; name: string; sheet: Sheet; data: GameData; run: Run }) {
  // Shields and weapons that add to defense only do so in hand.
  const guards = (w: Weapon) => { const q = qualities(w.qualities); return [q.defensive && `+${q.defensive} melee`, q.deflection && `+${q.deflection} ranged`].filter(Boolean).join(', ') }
  const hold = (i: number) => run(act.updateSheet(id, { weapons: sheet.weapons.map((w, j) => (j === i ? { ...w, held: !w.held } : w)) }))
  const { enc, attack } = useEncounter()
  const guard = (...used: string[]): Die[] => [...(guardedNow(sheet.stance, enc, name) ? ['s' as const] : []), ...hinder(effectsNow(sheet.effects, enc, name), used.some(isClose))]
  const damage = (w: Weapon) => (w.damage === null ? undefined : w.damage + (w.addBrawn ? nowChars(sheet).BR : 0))
  return (
    <>
      <h3>Attacks</h3>
      {sheet.weapons.length === 0 && <p className="muted">No weapons yet. Add one under Equipment.</p>}
      {sheet.weapons.length > 0 && <table className="cards">
        <thead><tr><th>Weapon</th><th>Damage</th><th>Crit</th><th>Range</th><th></th></tr></thead>
        <tbody>{sheet.weapons.map((w, i) => (
          <tr key={i}><td>{w.name}<small className="muted">{[data.skills[w.skill]?.name, w.qualities].filter(Boolean).join(' · ')}</small>{rerolls(talentRanks(sheet, data.specs), w.skill, sheet.used).map((n) => <small key={n} className={rerollGone(n) ? 'muted' : 'ok-text'}>{n}</small>)}{guards(w) && <label className="toggle small"><input type="checkbox" checked={!!w.held} onChange={() => hold(i)} /> In hand ({guards(w)} defense)</label>}</td>
            <td data-label="Damage">{damage(w) ?? '—'}</td><td data-label="Crit">{w.crit ?? '—'}</td><td data-label="Range">{w.range || '—'}</td>
            <td className="act-cell"><button className="primary" disabled={!data.skills[w.skill]} title={data.skills[w.skill] ? '' : 'Choose its skill under Equipment first'} onClick={() => attack({ me: { kind: 'character', id }, stance: sheet.stance, burden: (x) => burden(x, nowChars(sheet)), who: name, weapon: w, dice: [...skillDice(sheet, w.skill, data), ...guard(w.skill)], damage: damage(w), pair: { weapons: sheet.weapons.filter((_, j) => j !== i).map((x) => ({ weapon: x, damage: damage(x) })), dice: (a, b) => [...pairDice(nowChars(sheet), (k) => sheet.skills[k] ?? 0, data.skills, a, b), ...talentDice(talentRanks(sheet, data.specs), a), ...guard(a, b)] }, at: 'foe', rerolls: rerolls(talentRanks(sheet, data.specs), w.skill, sheet.used), maybe: fightSituations(talentRanks(sheet, data.specs), w.skill), plus: (k, band) => talentDamage(talentRanks(sheet, data.specs), k, band), lethal: talentRanks(sheet, data.specs).find((t) => t.cell.name === 'Lethal Blows')?.ranks })}>Attack</button></td></tr>
        ))}</tbody>
      </table>}
    </>
  )
}

// One character in a fight: health, weapons, and the skills they have.
export function CharacterTurn({ id, name, species, sheet, run, onFull }: { id: string; name: string; species: string; sheet: Sheet; run: Run; onFull: () => void }) {
  const { data, error } = useGameData(sheet)
  const phone = usePhone()
  const { enc, people: { isGM } } = useEncounter()
  const rollFor = useRoll()
  const stats = useMemo(() => data && derive(sheet, data.specs), [sheet, data])
  const { roll, dialog } = useSkillRoll(sheet, data, hinder(effectsNow(sheet.effects, enc, name)), (what, dice) => rollFor(name, what, dice))
  if (error) return <section className="panel"><p className="bad-text">Couldn't load the rules data: {error}</p></section>
  if (!data || !stats || sheet.specs.some((s) => !data.specs[s.key])) return <section className="panel"><p className="muted">Loading {name}…</p></section>
  const wounds = <Tracker label="Wounds" now={sheet.wounds} max={stats.wounds} over="Incapacitated" onBump={(d) => run(act.bump(id, 'wounds', d))} />
  const strain = <Tracker label="Strain" now={sheet.strain} max={stats.strain} over="Incapacitated" onBump={(d) => run(act.bump(id, 'strain', d))} />
  const base = { melee: stats.meleeDefense.value, ranged: stats.rangedDefense.value, held: heldDefense(sheet.weapons).ranged }, defense = defenseNow(base, sheet.stance, enc, name)
  const byName = Object.entries(data.skills).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  return (
    <section className="panel">
      <h2>{name}<button onClick={onFull}>Full sheet</button></h2>
      {phone ? <><div className="vitals-bar">{wounds}<Stat label="Soak" stat={stats.soak} />{strain}</div><p className="muted small">Melee defense {defense.melee} · Ranged defense {defense.ranged}</p></>
        : <div className="trackers">{wounds}{strain}<Stat label="Soak" stat={stats.soak} /><div className="tracker"><span>Defense M / R</span><b>{defense.melee} / {defense.ranged}</b></div></div>}
      <OnDrugs id={id} sheet={sheet} skills={data.skills} isGM={isGM} run={run} />
      <Attacks id={id} name={name} sheet={sheet} data={data} run={run} />
      <Turn kind="character" id={id} name={name} stance={sheet.stance} spent={sheet.spent} effects={sheet.effects} base={base} skilled={skilledIn(talentRanks(sheet, data.specs).map((t) => ({ name: t.cell.name, ranks: t.ranks })))} run={run} />
      <TreatFrom id={id} name={name} species={species} sheet={sheet} data={data} />
      <Fold title="What can I do?"><TalentList turn id={id} name={name} sheet={sheet} data={data} run={run} /></Fold>
      <Fold title="Skills">{dialog}<div className="npc-skills">{byName.filter(([k]) => (sheet.skills[k] ?? 0) > 0).map(([k, s]) => (
        <div key={k} className="skill"><button className="skill-roll" title={`Roll ${s.name}`} onClick={() => roll(k)}>{s.name}<TalentNotes talents={talentRanks(sheet, data.specs)} skill={k} used={sheet.used} /></button><span className="rank">{sheet.skills[k]}</span><DicePool dice={skillDice(sheet, k, data)} /></div>
      ))}</div>
      <label className="row">Any other skill <select value="" onChange={(e) => e.target.value && roll(e.target.value)}>
        <option value="">Choose one to roll</option>{byName.filter(([k]) => !((sheet.skills[k] ?? 0) > 0)).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label></Fold>
      <details open={sheet.crits.some((c) => !c.healed)}><summary>Injuries</summary>
        <Injuries who={name} list={sheet.crits} durable={talentRanks(sheet, data.specs).find((t) => t.cell.name === 'Durable')?.ranks} run={run} onChange={(fn, strain) => act.changeInjuries(id, fn, strain && lessStrain(strain, ranksOf(talentRanks(sheet, data.specs), 'RESOLVE')))} /></details>
    </section>
  )
}

// Treating someone as this character.
function TreatFrom({ id, name, species, sheet, data }: { id: string; name: string; species: string; sheet: Sheet; data: GameData }) {
  const droid = isDroid(sheet.trueSpecies || species), { enc } = useEncounter()
  return <Treat who={{ kind: 'pc', id }} name={name} droid={droid} disguised={droid !== isDroid(species)} dice={(k) => [...skillDice(sheet, k, data), ...hinder(effectsNow(sheet.effects, enc, name))]} kit={kitFrom(sheet.gear)}
    steady={talentRanks(sheet, data.specs).some((t) => TALENTS.steady.test(t.cell.name))} care={sheet.care} />
}

function Actions({ id, name, species, sheet, data, run }: { id: string; name: string; species: string; sheet: Sheet; data: GameData; run: Run }) {
  const { enc, people: { isGM } } = useEncounter()
  const active = talentRanks(sheet, data.specs).some((t) => t.cell.type !== 'Passive')
  return (
    <>
      {id !== SAMPLE && <Recover id={id} name={name} sheet={sheet} data={data} run={run} />}
      <OnDrugs id={id} sheet={sheet} skills={data.skills} isGM={isGM} run={run} />
      <Attacks id={id} name={name} sheet={sheet} data={data} run={run} />
      <TreatFrom id={id} name={name} species={species} sheet={sheet} data={data} />
      {(sheet.abilities ?? []).length > 0 && <h3>Species abilities</h3>}
      {(sheet.abilities ?? []).map((a) => <p key={a.name} className="talent-line"><b>{a.name}</b> <RulesText text={a.text} /></p>)}
      {(sheet.signatures ?? []).length > 0 && <h3>Signature abilities</h3>}
      {(sheet.signatures ?? []).map((s) => { const info = data.signatures?.[s.key]; return info && <div key={s.key} className="talent-line"><p><b>{info.name}</b> <RulesText text={info.short} /></p>
        {s.bought.length > 0 && <ul>{s.bought.map((i) => <li key={i}><b>{info.cells[i].name}</b> <RulesText text={info.cells[i].text} /></li>)}</ul>}</div> })}
      <ForcePanel id={id} name={name} sheet={sheet} data={data} dice={(k) => [...skillDice(sheet, k, data), ...hinder(effectsNow(sheet.effects, enc, name))]} run={run} />
      {active && <><h3>Active talents</h3><TalentList id={id} name={name} sheet={sheet} data={data} run={run} /></>}
      <Injuries who={name} list={sheet.crits} durable={talentRanks(sheet, data.specs).find((t) => t.cell.name === 'Durable')?.ranks} run={run} onChange={(fn, strain) => act.changeInjuries(id, fn, strain && lessStrain(strain, ranksOf(talentRanks(sheet, data.specs), 'RESOLVE')))} />
    </>
  )
}

function Talents({ id, sheet, data, index, locked, run }: { locked: boolean; id: string; sheet: Sheet; data: GameData; index: SpecIndex; run: Run }) {
  const phone = usePhone()
  const [raise, setRaise] = useState<{ spec: string; cell: number } | null>(null)
  const after = preview(sheet, data).after
  const ask = (spec: string, cell: number, char?: CharKey) => { setRaise(null); run(act.addRequest(id, { id: newId(), kind: 'talent', spec, cell, ...(char ? { char } : {}) })) }
  const askSignature: Parameters<typeof SignatureBrowser>[0]['onAsk'] = (r) => run(act.addRequest(id, { ...r, id: newId() }))
  const waitingSpec = (k: string) => sheet.requests.some((r) => r.kind === 'spec' && r.spec === k)
  const price = (k: string) => specPrice(after, k, !!index[k]?.universal, data)
  const summary = (k: string) => {
    if (sheet.specs.some((s) => s.key === k)) return 'You have this one'
    if (waitingSpec(k)) return 'Waiting for the GM'
    const p = price(k)
    return p.ok ? `${p.cost} XP` : p.why
  }
  const askSpec = (k: string) => {
    const p = price(k)
    if (!p.ok) return null
    const stop = locked ? 'Party obligation is over 100' : p.cost > after.xpAvailable ? `Costs ${p.cost} XP, ${after.xpAvailable} left` : ''
    return <button className="primary" disabled={!!stop} onClick={() => run(act.addRequest(id, { id: newId(), kind: 'spec', spec: k }))}>{stop || 'Ask the GM for it'}</button>
  }
  return (
    <>
      <p className="muted">{phone ? 'Tap' : 'Click'} a lit talent to ask the GM for it. Green is bought, blue is available, dashed is waiting for approval.{phone && ' Swipe a tree sideways to see all of it.'}</p>
      <SymbolKey />
      {sheet.specs.map(({ key, bought }) => {
        const spec = data.specs[key]
        return (
          <div key={key}>
            <h3>{spec.name}</h3>
            <TalentTree cells={spec.cells} cell={(i) => {
              const p = talentPrice(after, key, i, data)
              const waiting = sheet.requests.some((r) => r.kind === 'talent' && r.spec === key && r.cell === i)
              const can = p.ok && !waiting && !locked && p.cost <= after.xpAvailable
              return { can, look: bought.includes(i) ? 'bought' : waiting ? 'waiting' : can ? 'open' : '',
                title: bought.includes(i) ? 'Bought' : waiting ? 'Waiting for the GM' : !p.ok ? p.why : locked ? 'Party obligation is over 100' : can ? 'Ask the GM for this talent' : 'Not enough XP' }
            }} onPick={(i) => (spec.cells[i].key === DEDICATION ? setRaise({ spec: key, cell: i }) : ask(key, i))} />
            {raise?.spec === key && <div className="row wrap">Dedication raises: {(Object.keys(CHARACTERISTICS) as CharKey[]).map((k) => <button key={k} disabled={after.chars[k] >= 6} onClick={() => ask(key, raise.cell, k)}>{CHARACTERISTICS[k]}</button>)}<button onClick={() => setRaise(null)}>Never mind</button></div>}
            <OwnedSignature sheet={sheet} after={after} spec={key} data={data} locked={locked} onAsk={askSignature} />
          </div>
        )
      })}
      <SignatureBrowser sheet={sheet} after={after} data={data} locked={locked} onAsk={askSignature} />
      <ForcePowers sheet={sheet} after={after} data={data} locked={locked} onAsk={(r) => run(act.addRequest(id, { ...r, id: newId() }))} />
      <h3>Browse specializations</h3>
      <TreeBrowser index={index} data={data} career={sheet.career} summary={summary} action={askSpec} />
    </>
  )
}

const BLANK_GEAR: Gear = { name: '', quantity: 1, encumbrance: 0, note: '', worn: false, soak: 0, defense: 0 }

function Equipment({ id, name, sheet, data, limit, isGM, who, run }: { id: string; name: string; sheet: Sheet; data: GameData; limit: Derived; isGM: boolean; who: string; run: Run }) {
  const [weapon, setWeapon] = useState<{ at: number; w: Weapon } | null>(null)
  const [gear, setGear] = useState<{ at: number; g: Gear } | null>(null)
  const [picking, setPicking] = useState<'weapon' | 'gear' | null>(null)
  const put = <T,>(list: T[], i: number, x: T) => (i < list.length ? list.map((y, j) => (j === i ? x : y)) : [...list, x])
  const load = carried(sheet)
  const limits = useArmory()?.limits
  const tooMany = !!gear && !isGM && overLimit(limits, gear.g.name, sheet.gear, put(sheet.gear, gear.at, gear.g))
  return (
    <>
      <div className="row wrap"><span title={why(limit)}>Encumbrance <b className={load > limit.value ? 'bad-text' : ''}>{load} / {limit.value}</b></span>
        <label>Credits <CommitNumber value={sheet.credits} onCommit={(credits) => run(act.updateSheet(id, { credits }))} /></label></div>
      <h3>Weapons</h3>
      {sheet.weapons.map((w, i) => <div key={i} className="row item"><span>{w.name}<small className="muted">{[data.skills[w.skill]?.name ?? 'No skill set', w.qualities].filter(Boolean).join(' · ')}</small></span>
        <span className="row tight"><button onClick={() => setWeapon({ at: i, w })}>Edit</button><button onClick={() => run(act.updateSheet(id, { weapons: sheet.weapons.filter((_, j) => j !== i) }))}>Remove</button></span></div>)}
      {weapon ? <WeaponForm value={weapon.w} skills={data.skills} onChange={(w) => setWeapon({ ...weapon, w })} onCancel={() => setWeapon(null)}
        onSave={() => { run(act.updateSheet(id, { weapons: put(sheet.weapons, weapon.at, weapon.w) })); setWeapon(null) }} /> : picking === 'weapon' ? <WeaponCatalog isGM={isGM} who={who} held={sheet.weapons} skills={data.skills} credits={sheet.credits} onClose={() => setPicking(null)}
        onBlank={() => { setPicking(null); setWeapon({ at: sheet.weapons.length, w: BLANK_WEAPON }) }}
        onAdd={(w) => run(act.updateSheet(id, { weapons: [...sheet.weapons, toWeapon(w)] }))}
        onBuy={(w) => run(act.updateSheet(id, { weapons: [...sheet.weapons, toWeapon(w)], credits: sheet.credits - (w.price ?? 0) }))} />
        : <button onClick={() => setPicking('weapon')}>Add weapon</button>}

      <h3>Armor and gear</h3>
      {sheet.gear.map((g, i) => <div key={i} className="row item"><span>{g.name}{g.quantity !== 1 && ` ×${g.quantity}`}{(g.soak > 0 || g.defense > 0) && <em className={g.worn ? 'ok-text' : 'muted'}> {g.worn ? 'worn' : 'not worn'} · soak {g.soak} · defense {g.defense}</em>}<small className="muted">{g.note}<RulesLink href={g.link} /></small></span>
        <span className="row tight">{(g.soak > 0 || g.defense > 0) && <button onClick={() => run(act.updateSheet(id, { gear: wear(sheet.gear, i) }))}>{g.worn ? 'Take off' : 'Wear'}</button>}
          <UseDrug id={id} item={g} skills={data.skills} run={run} /><UsePoison id={id} name={name} item={g} /><button onClick={() => setGear({ at: i, g })}>Edit</button><button onClick={() => run(act.updateSheet(id, { gear: sheet.gear.filter((_, j) => j !== i) }))}>Remove</button></span></div>)}
      {gear ? <div className="form">
        <label>Name <input value={gear.g.name} onChange={(e) => setGear({ ...gear, g: { ...gear.g, name: e.target.value } })} /></label>
        {([['quantity', 'Quantity'], ['encumbrance', 'Encumbrance'], ['soak', 'Soak'], ['defense', 'Defense']] as const).map(([k, l]) => <label key={k}>{l} <input type="number" min={0} value={gear.g[k]} onChange={(e) => setGear({ ...gear, g: { ...gear.g, [k]: +e.target.value } })} /></label>)}
        <label className="full">Notes <input value={gear.g.note} onChange={(e) => setGear({ ...gear, g: { ...gear.g, note: e.target.value } })} /></label>
        {tooMany && <p className="warn-text full">You can carry {limitOf(limits, gear.g.name)} of these at most.</p>}
        <span className="row"><button className="primary" disabled={!gear.g.name.trim() || tooMany} onClick={() => { run(act.updateSheet(id, { gear: put(sheet.gear, gear.at, gear.g) })); setGear(null) }}>Save item</button><button onClick={() => setGear(null)}>Cancel</button></span>
      </div> : picking === 'gear' ? <GearCatalog isGM={isGM} who={who} held={sheet.gear} credits={sheet.credits} onClose={() => setPicking(null)}
        onBlank={() => { setPicking(null); setGear({ at: sheet.gear.length, g: BLANK_GEAR }) }}
        onAdd={(g) => run(act.updateSheet(id, { gear: addGear(sheet.gear, g) }))}
        onBuy={(g) => run(act.updateSheet(id, { gear: addGear(sheet.gear, g), credits: sheet.credits - (g.price ?? 0) }))} />
        : <button onClick={() => setPicking('gear')}>Add item</button>}
    </>
  )
}

// Saves when you leave the box, rather than on every keystroke.
function CommitNumber({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return <input type="number" value={text ?? value} onChange={(e) => setText(e.target.value)} onBlur={() => { if (text !== null && +text !== value) onCommit(+text); setText(null) }} />
}

function SaveText({ label, hint, value, rows = 6, readOnly, onSave }: { label: string; hint: string; value: string; rows?: number; readOnly?: boolean; onSave: (t: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <label className="column">{label} <small className="muted">{hint}</small>
      <textarea rows={rows} readOnly={readOnly} value={text ?? value} onChange={(e) => setText(e.target.value)} />
      {text !== null && text !== value && <span className="row"><button className="primary" onClick={() => { onSave(text); setText(null) }}>Save</button><button onClick={() => setText(null)}>Undo</button></span>}
    </label>
  )
}

function Background({ id, bio, sheet, isGM, who, obligationOn, run }: { who: string; id: string; bio: Bio; sheet: Sheet; isGM: boolean; obligationOn: boolean; run: Run }) {
  return (
    <>
      {obligationOn && <SheetObligation id={id} sheet={sheet} isGM={isGM} who={who} run={run} />}
      <SheetMorality id={id} sheet={sheet} run={run} />
      <Drives id={id} sheet={sheet} run={run} />
      <SaveText label="Appearance" hint="Everyone in the campaign can read this" rows={3} value={bio.appearance} onSave={(appearance) => run(act.updateBio(id, { appearance }))} />
      <SaveText label="Public background" hint="Everyone in the campaign can read this" value={bio.background} onSave={(background) => run(act.updateBio(id, { background }))} />
      <SaveText label="Private background" hint="Only the player and the GM can read this" value={sheet.background} rows={10} onSave={(background) => run(act.updateSheet(id, { background }))} />
    </>
  )
}
