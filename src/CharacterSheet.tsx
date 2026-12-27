import { useMemo, useState } from 'react'
import * as act from './actions'
import { at } from './campaign'
import { OwnerSelect } from './Characters'
import { useDoc } from './data'
import type { Bio, Member } from './model'
import {
  careerSkills, carried, CHARACTERISTICS, DEDICATION, derive, preview, skillDice, skillPrice, specPrice, talentPrice, talentRanks,
  type CharKey, type Derived, type GameData, type Gear, type Request, type Sheet, type Weapon,
} from './rules/character'
import { describe, roll, type Die, type RollResult } from './rules/roller'
import { useGameData, type SpecIndex } from './useCharacters'

type Tab = 'actions' | 'talents' | 'equipment' | 'background' | 'notes'
const TABS: Record<Tab, string> = { actions: 'Actions', talents: 'Talents', equipment: 'Equipment', background: 'Background', notes: 'Notes' }
type Run = (p: Promise<unknown>) => void
interface Rolled { id: number; what: string; result: RollResult; damage?: number; text: string }

export function CharacterSheet({ id, bio, sheet, members, isGM, who, onBack }: {
  id: string; bio: Bio; sheet: Sheet; members: Record<string, Member> | undefined; isGM: boolean; who: string; onBack: () => void
}) {
  const { data, index, error: dataError } = useGameData(sheet)
  const [tab, setTab] = useState<Tab>('actions')
  const [error, setError] = useState('')
  const [extra, setExtra] = useState({ p: 0, r: 0, b: 0, s: 0 })
  const [rolls, setRolls] = useState<Rolled[]>([])
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const stats = useMemo(() => data && derive(sheet, data.specs), [sheet, data])
  if (dataError) return <p className="loading">Couldn't load the rules data: {dataError}</p>
  // A newly approved specialization's tree may still be on its way.
  if (!data || !index || !stats || sheet.specs.some((s) => !data.specs[s.key])) return <p className="loading">Loading sheet…</p>

  const rollIt = (what: string, dice: Die[], damage?: number) => {
    const pool = [...dice, ...(Object.keys(extra) as (keyof typeof extra)[]).flatMap((d) => Array<Die>(extra[d]).fill(d))]
    const text = `/oldroll input: ${pool.join('')} text: ${bio.name} rolls ${what}`
    setRolls((old) => [{ id: (old[0]?.id ?? 0) + 1, what, result: roll(pool), damage, text }, ...old].slice(0, 6))
  }

  return (
    <div className="sheet">
      {error && <div className="panel error-bar">{error}</div>}
      <section className="panel sheet-head">
        <div className="portrait" aria-hidden>{bio.name.split(/[\s-]/).map((w) => w[0]).join('').slice(0, 2)}</div>
        <div className="bio-main">
          <h1>{bio.name}</h1>
          <div className="muted">{bio.rank} · {bio.species} · {bio.career} · {bio.specs.join(', ')}</div>
        </div>
        <div className="xp"><b>{sheet.xpAvailable}</b> XP to spend<small className="muted">{sheet.xpTotal} earned</small></div>
        <div className="row wrap">
          {isGM && <OwnerSelect id={id} owner={sheet.owner} members={members} who={who} run={run} />}
          {isGM && <AwardXp onAward={(n) => run(act.awardXp(who, id, n))} />}
          <button onClick={onBack}>All characters</button>
        </div>
      </section>

      <div className="chars">
        {(Object.keys(CHARACTERISTICS) as CharKey[]).map((k) => <div key={k} className="char"><b>{sheet.chars[k]}</b><span>{CHARACTERISTICS[k]}</span></div>)}
      </div>

      <div className="trackers">
        <Tracker label="Wounds" now={sheet.wounds} max={stats.wounds} over="Incapacitated" onBump={(d) => run(act.bump(id, 'wounds', d))} />
        <Tracker label="Strain" now={sheet.strain} max={stats.strain} over="Incapacitated" onBump={(d) => run(act.bump(id, 'strain', d))} />
        <Stat label="Soak" stat={stats.soak} /><Stat label="Melee defense" stat={stats.meleeDefense} /><Stat label="Ranged defense" stat={stats.rangedDefense} />
        {stats.forceRating.value > 0 && <Stat label="Force rating" stat={stats.forceRating} />}
      </div>

      <Requests id={id} sheet={sheet} data={data} index={index} isGM={isGM} who={who} run={run} />

      <div className="sheet-cols">
        <Skills id={id} sheet={sheet} data={data} rollIt={rollIt} run={run} />
        <div className="sheet-right">
          <section className="panel tray">
            <h2>Dice</h2>
            <div className="row wrap">
              {([['p', 'Difficulty'], ['r', 'Challenge'], ['b', 'Boost'], ['s', 'Setback']] as const).map(([d, label]) => (
                <span key={d} className="stepper"><i className={`die die-${d}`} />{label}
                  <button aria-label={`Less ${label}`} disabled={extra[d] === 0} onClick={() => setExtra({ ...extra, [d]: extra[d] - 1 })}>−</button><b>{extra[d]}</b>
                  <button aria-label={`More ${label}`} disabled={extra[d] === 6} onClick={() => setExtra({ ...extra, [d]: extra[d] + 1 })}>+</button></span>
              ))}
              <button onClick={() => setExtra({ p: 0, r: 0, b: 0, s: 0 })}>Clear</button>
            </div>
            {rolls.length === 0 && <p className="muted">Set the difficulty, then click a skill or weapon to roll it. Rolls show only on this screen for now.</p>}
            <ul className="rolls">
              {rolls.map((r) => (
                <li key={r.id}><b>{r.what}</b> <span className={r.result.succeeded ? 'ok-text' : 'bad-text'}>{r.result.succeeded ? 'Success' : 'Failure'}</span>: {describe(r.result)}
                  {r.damage !== undefined && r.result.succeeded && <span> · <b>{r.damage + r.result.success} damage</b></span>}
                  <button className="copy" title={r.text} onClick={() => run(navigator.clipboard.writeText(r.text))}>Copy for Discord</button></li>
              ))}
            </ul>
          </section>
          <section className="panel">
            <nav className="subtabs">{(Object.keys(TABS) as Tab[]).map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{TABS[t]}</button>)}</nav>
            {tab === 'actions' && <Actions id={id} sheet={sheet} data={data} rollIt={rollIt} run={run} />}
            {tab === 'talents' && <Talents id={id} sheet={sheet} data={data} index={index} run={run} />}
            {tab === 'equipment' && <Equipment id={id} sheet={sheet} data={data} limit={stats.encumbrance} run={run} />}
            {tab === 'background' && <Background id={id} bio={bio} sheet={sheet} run={run} />}
            {tab === 'notes' && <Notes id={id} isGM={isGM} run={run} />}
          </section>
        </div>
      </div>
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

function DicePool({ dice }: { dice: Die[] }) {
  return <span className="pool" title={dice.join('')}>{dice.map((d, i) => <i key={i} className={`die die-${d}`} />)}</span>
}

function Skills({ id, sheet, data, rollIt, run }: { id: string; sheet: Sheet; data: GameData; rollIt: (what: string, dice: Die[]) => void; run: Run }) {
  const career = careerSkills(sheet, data)
  const [buying, setBuying] = useState(false)
  // Prices follow on from what is already waiting for approval.
  const after = preview(sheet, data).after
  return (
    <section className="panel skills">
      <h2>Skills <button onClick={() => setBuying(!buying)}>{buying ? 'Done' : 'Spend XP'}</button></h2>
      {(['General', 'Combat', 'Knowledge'] as const).map((g) => (
        <div key={g}>
          <h3>{g}</h3>
          {Object.entries(data.skills).filter(([, s]) => s.group === g).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([key, s]) => {
            const dice = skillDice(sheet, key, data)
            const price = skillPrice(after, key, data)
            return (
              <div key={key} className="skill">
                <span className={`career ${career.has(key) ? 'yes' : ''}`} title={career.has(key) ? 'Career skill' : 'Not a career skill'} />
                <button className="skill-roll" title={`Roll ${s.name}`} onClick={() => rollIt(s.name, dice)}>{s.name} <small className="muted inline">{CHARACTERISTICS[s.char].slice(0, 3)}</small></button>
                <span className="rank">{sheet.skills[key] ?? 0}</span>
                {buying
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
  const cell = data.specs[r.spec]?.cells[r.cell]
  return `${cell?.name ?? 'a talent'} (${index[r.spec]?.name ?? r.spec})${r.char ? `, raising ${CHARACTERISTICS[r.char]}` : ''}`
}

function Requests({ id, sheet, data, index, isGM, who, run }: { id: string; sheet: Sheet; data: GameData; index: SpecIndex; isGM: boolean; who: string; run: Run }) {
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
            {isGM && <button className="primary" disabled={!!problem} onClick={() => run(act.approveRequest(who, id, request.id, label, data))}>Approve</button>}
            <button onClick={() => run(act.dropRequest(id, request.id))}>{isGM ? 'Decline' : 'Cancel'}</button>
          </div>
        )
      })}
    </section>
  )
}

function Actions({ id, sheet, data, rollIt, run }: { id: string; sheet: Sheet; data: GameData; rollIt: (what: string, dice: Die[], damage?: number) => void; run: Run }) {
  const [crit, setCrit] = useState('')
  const damage = (w: Weapon) => (w.damage === null ? undefined : w.damage + (w.addBrawn ? sheet.chars.BR : 0))
  const active = talentRanks(sheet, data.specs).filter((t) => t.cell.type !== 'Passive')
  return (
    <>
      <h3>Attacks</h3>
      {sheet.weapons.length === 0 && <p className="muted">No weapons yet. Add one under Equipment.</p>}
      {sheet.weapons.length > 0 && <table>
        <thead><tr><th>Weapon</th><th>Damage</th><th>Crit</th><th>Range</th><th></th></tr></thead>
        <tbody>{sheet.weapons.map((w, i) => (
          <tr key={i}><td>{w.name}<small className="muted">{[data.skills[w.skill]?.name, w.qualities].filter(Boolean).join(' · ')}</small></td>
            <td>{damage(w) ?? '—'}</td><td>{w.crit ?? '—'}</td><td>{w.range || '—'}</td>
            <td><button className="primary" disabled={!data.skills[w.skill]} title={data.skills[w.skill] ? '' : 'Choose its skill under Equipment first'} onClick={() => rollIt(w.name, skillDice(sheet, w.skill, data), damage(w))}>Attack</button></td></tr>
        ))}</tbody>
      </table>}
      {active.length > 0 && <h3>Active talents</h3>}
      {active.map(({ cell, ranks }) => <p key={cell.key} className="talent-line"><b>{cell.name}{ranks > 1 && ` ${ranks}`}</b> <em className="muted">{cell.type}</em> {cell.text}</p>)}
      <h3>Critical injuries</h3>
      {sheet.crits.map((c, i) => <div key={i} className="row"><span>{c.name}</span><button onClick={() => run(act.updateSheet(id, { crits: sheet.crits.filter((_, j) => j !== i) }))}>Healed</button></div>)}
      <div className="row"><input placeholder="Injury and its effect" value={crit} onChange={(e) => setCrit(e.target.value)} />
        <button disabled={!crit.trim()} onClick={() => { run(act.updateSheet(id, { crits: [...sheet.crits, { name: crit.trim(), effect: '' }] })); setCrit('') }}>Add</button></div>
    </>
  )
}

function Talents({ id, sheet, data, index, run }: { id: string; sheet: Sheet; data: GameData; index: SpecIndex; run: Run }) {
  const [raise, setRaise] = useState<{ spec: string; cell: number } | null>(null)
  const [newSpec, setNewSpec] = useState('')
  const after = preview(sheet, data).after
  const ask = (spec: string, cell: number, char?: CharKey) => { setRaise(null); run(act.addRequest(id, { id: newId(), kind: 'talent', spec, cell, ...(char ? { char } : {}) })) }
  const own = new Set(data.careers[sheet.career]?.specs)
  const options = Object.entries(index).filter(([k]) => !after.specs.some((s) => s.key === k)).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const price = newSpec ? specPrice(after, newSpec, index[newSpec].universal, data) : undefined
  return (
    <>
      <p className="muted">Click a lit talent to ask the GM for it. Green is bought, blue is available, dashed is waiting for approval.</p>
      {sheet.specs.map(({ key, bought }) => {
        const spec = data.specs[key]
        return (
          <div key={key}>
            <h3>{spec.name}</h3>
            <div className="tree-wrap"><div className="tree">
              {spec.cells.map((c, i) => {
                const p = talentPrice(after, key, i, data)
                const waiting = sheet.requests.some((r) => r.kind === 'talent' && r.spec === key && r.cell === i)
                const can = p.ok && !waiting && p.cost <= after.xpAvailable
                const linked = (side: 'right' | 'down') => side === 'right'
                  ? i % 4 < 3 && (c.links.includes('right') || spec.cells[i + 1].links.includes('left'))
                  : i < 16 && (c.links.includes('down') || spec.cells[i + 4].links.includes('up'))
                return (
                  <button key={i} disabled={!can} className={`node ${bought.includes(i) ? 'bought' : waiting ? 'waiting' : can ? 'open' : ''} ${linked('right') ? 'to-right' : ''} ${linked('down') ? 'to-down' : ''}`}
                    title={bought.includes(i) ? 'Bought' : waiting ? 'Waiting for the GM' : !p.ok ? p.why : can ? 'Ask the GM for this talent' : 'Not enough XP'}
                    onClick={() => (c.key === DEDICATION ? setRaise({ spec: key, cell: i }) : ask(key, i))}>
                    <span className="node-head"><b>{c.name}</b><span>{c.cost}</span></span>
                    <em className="muted">{c.type}{c.ranked && ' · ranked'}</em><span className="node-text">{c.text}</span>
                  </button>
                )
              })}
            </div></div>
            {raise?.spec === key && <div className="row wrap">Dedication raises: {(Object.keys(CHARACTERISTICS) as CharKey[]).map((k) => <button key={k} disabled={after.chars[k] >= 6} onClick={() => ask(key, raise.cell, k)}>{CHARACTERISTICS[k]}</button>)}<button onClick={() => setRaise(null)}>Never mind</button></div>}
          </div>
        )
      })}
      <h3>New specialization</h3>
      <div className="row wrap">
        <select aria-label="New specialization" value={newSpec} onChange={(e) => setNewSpec(e.target.value)}>
          <option value="">Choose one</option>
          <optgroup label="In your career">{options.filter(([k]) => own.has(k)).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</optgroup>
          <optgroup label="Universal">{options.filter(([k, s]) => s.universal && !own.has(k)).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</optgroup>
          <optgroup label="Other careers">{options.filter(([k, s]) => !s.universal && !own.has(k)).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</optgroup>
        </select>
        {price?.ok && <button disabled={price.cost > after.xpAvailable} onClick={() => { run(act.addRequest(id, { id: newId(), kind: 'spec', spec: newSpec })); setNewSpec('') }}>Ask for it ({price.cost} XP)</button>}
      </div>
    </>
  )
}

const BLANK_WEAPON: Weapon = { name: '', skill: 'RANGLT', damage: 0, addBrawn: false, crit: 3, range: 'Medium', qualities: '', encumbrance: 1 }
const BLANK_GEAR: Gear = { name: '', quantity: 1, encumbrance: 0, note: '', worn: false, soak: 0, defense: 0 }

function Equipment({ id, sheet, data, limit, run }: { id: string; sheet: Sheet; data: GameData; limit: Derived; run: Run }) {
  const [weapon, setWeapon] = useState<{ at: number; w: Weapon } | null>(null)
  const [gear, setGear] = useState<{ at: number; g: Gear } | null>(null)
  const load = carried(sheet)
  const put = <T,>(list: T[], i: number, x: T) => (i < list.length ? list.map((y, j) => (j === i ? x : y)) : [...list, x])
  const num = (v: string) => (v === '' ? null : +v)
  return (
    <>
      <div className="row wrap"><span title={why(limit)}>Encumbrance <b className={load > limit.value ? 'bad-text' : ''}>{load} / {limit.value}</b></span>
        <label>Credits <CommitNumber value={sheet.credits} onCommit={(credits) => run(act.updateSheet(id, { credits }))} /></label></div>
      <h3>Weapons</h3>
      {sheet.weapons.map((w, i) => <div key={i} className="row item"><span>{w.name}<small className="muted">{[data.skills[w.skill]?.name ?? 'No skill set', w.qualities].filter(Boolean).join(' · ')}</small></span>
        <span className="row tight"><button onClick={() => setWeapon({ at: i, w })}>Edit</button><button onClick={() => run(act.updateSheet(id, { weapons: sheet.weapons.filter((_, j) => j !== i) }))}>Remove</button></span></div>)}
      {weapon ? <div className="form">
        <label>Name <input value={weapon.w.name} onChange={(e) => setWeapon({ ...weapon, w: { ...weapon.w, name: e.target.value } })} /></label>
        <label>Skill <select value={weapon.w.skill} onChange={(e) => setWeapon({ ...weapon, w: { ...weapon.w, skill: e.target.value, addBrawn: ['MELEE', 'BRAWL'].includes(e.target.value) } })}>
          <option value="">Not set</option>{Object.entries(data.skills).filter(([, s]) => s.group === 'Combat').map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>
        <label>Damage <input type="number" value={weapon.w.damage ?? ''} onChange={(e) => setWeapon({ ...weapon, w: { ...weapon.w, damage: num(e.target.value) } })} /></label>
        <label><input type="checkbox" checked={weapon.w.addBrawn} onChange={(e) => setWeapon({ ...weapon, w: { ...weapon.w, addBrawn: e.target.checked } })} /> Add Brawn</label>
        <label>Crit <input type="number" value={weapon.w.crit ?? ''} onChange={(e) => setWeapon({ ...weapon, w: { ...weapon.w, crit: num(e.target.value) } })} /></label>
        <label>Range <select value={weapon.w.range} onChange={(e) => setWeapon({ ...weapon, w: { ...weapon.w, range: e.target.value } })}><option value="">Not set</option>{['Engaged', 'Short', 'Medium', 'Long', 'Extreme'].map((r) => <option key={r}>{r}</option>)}</select></label>
        <label>Encumbrance <input type="number" value={weapon.w.encumbrance} onChange={(e) => setWeapon({ ...weapon, w: { ...weapon.w, encumbrance: +e.target.value } })} /></label>
        <label className="full">Qualities <input value={weapon.w.qualities} onChange={(e) => setWeapon({ ...weapon, w: { ...weapon.w, qualities: e.target.value } })} /></label>
        <span className="row"><button className="primary" disabled={!weapon.w.name.trim()} onClick={() => { run(act.updateSheet(id, { weapons: put(sheet.weapons, weapon.at, weapon.w) })); setWeapon(null) }}>Save weapon</button><button onClick={() => setWeapon(null)}>Cancel</button></span>
      </div> : <button onClick={() => setWeapon({ at: sheet.weapons.length, w: BLANK_WEAPON })}>Add weapon</button>}

      <h3>Armor and gear</h3>
      {sheet.gear.map((g, i) => <div key={i} className="row item"><span>{g.name}{g.quantity !== 1 && ` ×${g.quantity}`}{(g.soak > 0 || g.defense > 0) && <em className={g.worn ? 'ok-text' : 'muted'}> {g.worn ? 'worn' : 'not worn'} · soak {g.soak} · defense {g.defense}</em>}<small className="muted">{g.note}</small></span>
        <span className="row tight">{(g.soak > 0 || g.defense > 0) && <button onClick={() => run(act.updateSheet(id, { gear: put(sheet.gear, i, { ...g, worn: !g.worn }) }))}>{g.worn ? 'Take off' : 'Wear'}</button>}
          <button onClick={() => setGear({ at: i, g })}>Edit</button><button onClick={() => run(act.updateSheet(id, { gear: sheet.gear.filter((_, j) => j !== i) }))}>Remove</button></span></div>)}
      {gear ? <div className="form">
        <label>Name <input value={gear.g.name} onChange={(e) => setGear({ ...gear, g: { ...gear.g, name: e.target.value } })} /></label>
        {([['quantity', 'Quantity'], ['encumbrance', 'Encumbrance'], ['soak', 'Soak'], ['defense', 'Defense']] as const).map(([k, l]) => <label key={k}>{l} <input type="number" min={0} value={gear.g[k]} onChange={(e) => setGear({ ...gear, g: { ...gear.g, [k]: +e.target.value } })} /></label>)}
        <label className="full">Notes <input value={gear.g.note} onChange={(e) => setGear({ ...gear, g: { ...gear.g, note: e.target.value } })} /></label>
        <span className="row"><button className="primary" disabled={!gear.g.name.trim()} onClick={() => { run(act.updateSheet(id, { gear: put(sheet.gear, gear.at, gear.g) })); setGear(null) }}>Save item</button><button onClick={() => setGear(null)}>Cancel</button></span>
      </div> : <button onClick={() => setGear({ at: sheet.gear.length, g: BLANK_GEAR })}>Add item</button>}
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

function Background({ id, bio, sheet, run }: { id: string; bio: Bio; sheet: Sheet; run: Run }) {
  return (
    <>
      <SaveText label="Appearance" hint="Everyone in the campaign can read this" rows={3} value={bio.appearance} onSave={(appearance) => run(act.updateBio(id, { appearance }))} />
      <SaveText label="Public background" hint="Everyone in the campaign can read this" value={bio.background} onSave={(background) => run(act.updateBio(id, { background }))} />
      <SaveText label="Private background" hint="Only the player and the GM can read this" value={sheet.background} rows={10} onSave={(background) => run(act.updateSheet(id, { background }))} />
    </>
  )
}

function Notes({ id, isGM, run }: { id: string; isGM: boolean; run: Run }) {
  const notes = useDoc<{ text: string }>(at(`notes/${id}`))
  if (notes === undefined) return <p className="muted">Loading notes…</p>
  return <SaveText label="Notes" hint={isGM ? "The player's own notes. You can read them but not change them." : 'Your own notes. The GM can read them; other players can\'t.'} readOnly={isGM} rows={14} value={notes?.text ?? ''} onSave={(text) => run(act.saveNotes(id, text))} />
}
