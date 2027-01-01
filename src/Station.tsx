import { useMemo, useState } from 'react'
import * as act from './actions'
import { at } from './campaign'
import { useDoc } from './data'
import type { Arc, Bio, CrewMember, Department, Member, PowerActionId, Rapport, Ship, StationId, StationInfo } from './model'
import { nowChars, type Sheet, type SkillInfo, talentRanks } from './rules/character'
import { talentDice } from './rules/talentDice'
import { useGameData, useSheets, useSkills } from './useCharacters'
import { crewSetback, teamStatus, teamStrength } from './rules/crew'
import { commandDice } from './rules/dice'
import type { Die } from './rules/roller'
import { StationHelp } from './StationHelp'
import { RedAlertSwitch } from './RedAlert'
import { DicePool, useAsk } from './Rolls'
import { actionSound, teamSound } from './rules/sounds'
import { canSpend, POWER_ACTIONS, tokensSpent } from './rules/power'
import { weaponReady } from './rules/combat'
import { drugged } from './rules/drugs'
import { netDefense } from './rules/zones'

export const STATIONS: Record<StationId, string> = {
  command: 'Command', xo: 'Executive Officer', science: 'Science & Ops', engineering: 'Engineering', helm: 'Helm & Flight', gunnery: 'Gunnery',
}

export type Team = { id: string; d: Department; active: number; max: number; efficiency: number; setback: number; status: string }
type Officer = { name: string; sheet: Sheet } | null

export function teamsOf(departments: Record<string, Department>, crew: Record<string, CrewMember>): Team[] {
  const byTeam: Record<string, CrewMember[]> = {}
  for (const c of Object.values(crew)) if (c.team) (byTeam[c.team] ??= []).push(c)
  return Object.entries(departments).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([key, d]) => {
    const s = teamStrength(byTeam[key] ?? [])
    return { id: key, d, ...s, setback: crewSetback(s.efficiency), status: teamStatus(s.active, s.efficiency) }
  })
}

// One officer's station: the teams they command, their special actions, and station extras.
// `canAct` is true for the station's own player and for the GM.
export function Station({ station, ship, departments, crew, canAct, isGM, email, members, bios, onOrders }: {
  onOrders?: () => void // during a ship fight, orders are given on the Scenes page
  station: StationId; ship: Ship; departments: Record<string, Department>; crew: Record<string, CrewMember>; canAct: boolean
  isGM: boolean; email: string; members: Record<string, Member>; bios: Record<string, Bio>
}) {
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const info = useDoc<StationInfo>(at(`stations/${station}`))
  const sheets = useSheets(isGM, email)
  const { skills, error: skillError } = useSkills()

  // The officer is the player's own character; for the GM, whoever holds this station.
  const mine = Object.entries(sheets ?? {}).filter(([, s]) => (isGM ? members[s.owner]?.station === station : s.owner === email))
  const [id, sheet] = mine.find(([k]) => k === chosen) ?? mine[0] ?? []
  const officer: Officer = id && sheet ? { name: bios[id]?.name ?? 'Officer', sheet } : null

  const { data } = useGameData(sheet)
  const helps = (skill: string) => (sheet && data ? talentDice(talentRanks(sheet, data.specs), skill) : [])
  const teams = useMemo(() => teamsOf(departments, crew), [departments, crew])

  if (skillError) return <p className="loading">Couldn't load the skill list: {skillError}</p>
  if (!skills || !sheets || info === undefined) return <p className="loading">Loading station…</p>
  const own = teams.filter((t) => station === 'command' || t.d.station === station)
  const others = teams.filter((t) => !own.includes(t))
  const row = (t: Team, mineToMark: boolean) => (
    <TeamRow key={`${station}-${t.id}`} t={t} officer={officer} helps={helps} skills={skills} rapport={info?.rapport?.[t.id]} showActed={ship.combat.active && !onOrders} quiet={!!onOrders}
      onActed={mineToMark && canAct && ship.combat.active && !onOrders ? () => run(act.setActed(t.id, !t.d.acted)) : undefined}
      onRapport={isGM && info ? (r) => run(act.setRapport(station, t.id, r)) : undefined} />
  )

  return (
    <div className="board">
      {error && <div className="panel error-bar">{error}</div>}
      {onOrders && <div className="panel station-note"><span>There's a ship fight on. Give orders from the Scenes page, so bonuses and used teams are tracked.</span> <button className="primary" onClick={onOrders}>Go to orders</button></div>}
      {!onOrders && <div className="panel station-note"><span className="muted">{ship.combat.active ? 'The buttons here only roll the dice. The GM applies what comes of it.' : 'Outside a ship fight, the buttons here only roll the dice. Tell the GM what you\'re trying to do, and they\'ll say what comes of it.'}</span></div>}
      <StationHelp title={STATIONS[station]} help={info?.help} />
      <section className="panel station-teams">
        <h2>{STATIONS[station]} <span className="muted">{officer ? officer.name : 'no character assigned'}</span></h2>
        {station === 'command' && canAct && <RedAlertSwitch on={!!ship.redAlert} />}
        {mine.length > 1 && <label className="row">Acting as <select value={id} onChange={(e) => setChosen(e.target.value)}>{mine.map(([k]) => <option key={k} value={k}>{bios[k]?.name ?? k}</option>)}</select></label>}
        {info?.economy && <p className="muted">Each turn: {info.economy}</p>}
        {!officer && <p className="warn-text">Command rolls and special actions need a character. Until then, teams can only roll on their own.</p>}
        {own.map((t) => row(t, station !== 'command' || isGM))}
        {others.length > 0 && <details><summary>Command another officer's team ({others.length})</summary>{others.map((t) => row(t, isGM))}</details>}
      </section>
      <div className="station-side">
        {info && info.actions.length > 0 && !onOrders && <SpecialActions info={info} officer={officer} helps={helps} skills={skills} />}
        {station === 'engineering' && <PowerPanel ship={ship} canAct={canAct} run={run} />}
        {station === 'gunnery' && <GunneryPanel ship={ship} />}
      </div>
    </div>
  )
}

function TeamRow({ t, officer, helps, skills, rapport = { boost: 0, setback: 0 }, showActed, quiet, onActed, onRapport }: {
  quiet: boolean; t: Team; officer: Officer; helps: (skill: string) => Die[]; skills: Record<string, SkillInfo>; rapport?: Rapport; showActed: boolean; onActed?: () => void; onRapport?: (r: Rapport) => void
}) {
  const ask = useAsk()
  const skill = t.d.commandSkill ?? Object.keys(skills).find((k) => skills[k].name === t.d.skill) ?? ''
  const command = officer && [...commandDice(t.d.rank, officer.sheet.skills[skill] ?? 0, t.setback, rapport), ...helps(skill)]
  const alone = commandDice(t.d.rank, 0, t.setback)
  const down = t.active === 0
  const sound = teamSound(skill)
  return (
    <div className={`team big ${t.d.acted ? 'acted' : ''}`}>
      <div className="team-head">
        <span>{t.d.name}</span>
        <span className={`status s-${t.status.replace(/ /g, '-').toLowerCase()}`}>{t.status}</span>
      </div>
      <div className="team-line">
        <span>{t.active} / {t.max} crew · {Math.round(t.efficiency * 100)}%</span>
        {t.setback > 0 && <span className="warn-text">{t.setback} setback from losses</span>}
        {rapport.boost > 0 && <span className="ok-text">Rapport +{rapport.boost} boost</span>}
        {rapport.setback > 0 && <span className="bad-text">Rapport +{rapport.setback} setback</span>}
        {t.d.mobile && <span>Now in {t.d.currentZone ?? t.d.zone}</span>}
        {showActed && !onActed && <em className={t.d.acted ? 'ok-text' : 'muted'}>{t.d.acted ? 'ACTED' : 'READY'}</em>}
      </div>
      <div className="team-line team-actions">
        {officer && command && !quiet && <>
          <DicePool dice={command} />
          <button className="primary" disabled={down} title={`Team rank ${t.d.rank}, ${officer.name}'s ${skills[skill]?.name ?? t.d.skill} ${officer.sheet.skills[skill] ?? 0}`} onClick={() => ask({ who: officer.name, what: `commands ${t.d.name}`, dice: command, sound })}>Command ({skills[skill]?.name ?? t.d.skill})</button>
        </>}
        {!quiet && <button disabled={down} title={`${alone.join('')}: the team without an officer`} onClick={() => ask({ who: t.d.name, what: t.d.skill, dice: alone, sound })}>Team alone</button>}
        {onActed && <button onClick={onActed}>{t.d.acted ? 'Undo acted' : 'Mark acted'}</button>}
        {onRapport && (['boost', 'setback'] as const).map((k) => (
          <span key={k} className="stepper">Rapport {k}
            <button aria-label={`Less rapport ${k} with ${t.d.name}`} disabled={!rapport[k]} onClick={() => onRapport({ ...rapport, [k]: rapport[k] - 1 })}>−</button><b>{rapport[k]}</b>
            <button aria-label={`More rapport ${k} with ${t.d.name}`} disabled={rapport[k] >= 5} onClick={() => onRapport({ ...rapport, [k]: rapport[k] + 1 })}>+</button></span>
        ))}
      </div>
      {onRapport ? <RapportReason value={rapport.why ?? ''} team={t.d.name} onSave={(why) => onRapport({ ...rapport, why })} />
        : rapport.why && <p className="action-effect rapport-why"><b>Rapport:</b> {rapport.why}</p>}
    </div>
  )
}

function RapportReason({ value, team, onSave }: { value: string; team: string; onSave: (why: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <div className="rapport-why">
      <label className="column"><small className="muted">Reason for the rapport (players can read this)</small>
        <textarea rows={text || value ? 2 : 1} maxLength={500} aria-label={`Reason for the rapport with ${team}`} value={text ?? value} onChange={(e) => setText(e.target.value)} /></label>
      {text !== null && text !== value && <span className="row"><button className="primary" onClick={() => { onSave(text.trim()); setText(null) }}>Save</button><button onClick={() => setText(null)}>Undo</button></span>}
    </div>
  )
}

function SpecialActions({ info, officer, helps, skills }: { info: StationInfo; officer: Officer; helps: (skill: string) => Die[]; skills: Record<string, SkillInfo> }) {
  const ask = useAsk()
  return (
    <section className="panel">
      <h2>Special actions</h2>
      {info.actions.map((a) => {
        const s = skills[a.skill]
        const dice = officer && s ? [...drugged(commandDice(nowChars(officer.sheet)[s.char], officer.sheet.skills[a.skill] ?? 0, 0), officer.sheet.under, a.skill, s.char), ...helps(a.skill)] : []
        return (
          <div key={a.name} className="team">
            <div className="team-head"><b>{a.name}</b><span className="muted">{s?.name ?? a.skill}</span></div>
            <p className="action-effect">{a.effect}</p>
            {officer && <div className="team-line team-actions"><DicePool dice={dice} /><button className="primary" onClick={() => ask({ who: officer.name, what: a.name, dice, sound: actionSound(a) })}>Roll</button></div>}
          </div>
        )
      })}
    </section>
  )
}

export function PowerPanel({ ship, canAct, run }: { ship: Ship; canAct: boolean; run: (p: Promise<unknown>) => void }) {
  const [zone, setZone] = useState<Arc>('fore')
  const left = ship.power.pool - tokensSpent(ship.power.spent)
  return (
    <section className="panel station-power">
      <h2>Power tokens <span>{left} of {ship.power.pool} left</span></h2>
      <div className="row"><label>Zone for zone actions <select value={zone} onChange={(e) => setZone(e.target.value as Arc)}>
        {(['fore', 'port', 'starboard', 'aft'] as Arc[]).map((a) => <option key={a} value={a}>{a} (defense {netDefense(ship, a)})</option>)}
      </select></label></div>
      {(Object.entries(POWER_ACTIONS) as [PowerActionId, (typeof POWER_ACTIONS)[PowerActionId]][]).map(([id, a]) => {
        const spend = a.needsZone ? { action: id, zone } : { action: id }
        return (
          <div key={id} className="row power-row">
            <button disabled={!canAct || !canSpend(ship.power.pool, ship.power.spent, spend)} onClick={() => run(act.spendPower(spend))}>
              {a.label} ({a.cost})
            </button>
            <span className="muted">{a.effect}</span>
          </div>
        )
      })}
      <h3>Spent this round</h3>
      {ship.power.spent.length === 0 ? <p className="muted">Nothing yet.</p> : ship.power.spent.map((s, i) => (
        <div key={i} className="row">
          <span>{POWER_ACTIONS[s.action].label}{s.zone && ` · ${s.zone}`}</span>
          {canAct && <button onClick={() => run(act.undoPower(i))}>Undo</button>}
        </div>
      ))}
    </section>
  )
}

function GunneryPanel({ ship }: { ship: Ship }) {
  return (
    <section className="panel station-guns">
      <h2>Batteries</h2>
      <table className="cards">
        <thead><tr><th>Weapon</th><th>Arc</th><th>Dmg</th><th>Crit</th><th>Range</th><th>Ammo</th><th></th></tr></thead>
        <tbody>
          {Object.entries(ship.weapons).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, w]) => (
            <tr key={id} className={weaponReady(ship, id) ? '' : 'offline'}>
              <td>{w.name}<small className="muted">{w.qualities}</small></td><td data-label="Arc">{w.arc}</td><td data-label="Dmg">{w.damage}</td><td data-label="Crit">{w.crit}</td><td data-label="Range">{w.range}</td>
              <td data-label="Ammo">{w.maxAmmo === null ? '—' : `${w.ammo} / ${w.maxAmmo}`}</td>
              <td>{weaponReady(ship, id) ? <em className="ok-text">READY</em> : <em className="bad-text">CAN'T FIRE</em>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
