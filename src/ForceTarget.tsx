import { useState } from 'react'
import { at } from './campaign'
import * as care from './careActions'
import { useDoc } from './data'
import { Reply, type Target, Triggers, useEncounter } from './Encounter'
import * as act from './encounterActions'
import { aftermath, type ForceUser } from './forceActions'
import { spend } from './rules/shipFire'
import { d100 } from './rules/crits'
import { BANDS, critTriggers, type Hit } from './rules/encounter'
import { amount, blows, canBoost, cost, type Gift, isAttack, type Mode, MODES, type Plan, type User } from './rules/forceFight'
import { triggers } from './rules/qualities'
import type { RollResult } from './rules/roller'

export interface Aimed { mode: Mode; targets: Target[]; plan: Plan }
// Everyone this power could be used on. `patients` are for Heal, which works outside a fight too.
export function TargetPicker({ gift, aimed, list, onChange }: { gift: Gift; aimed: Aimed | null; list: (m: Mode) => Target[]; onChange: (a: Aimed | null) => void }) {
  const { enc } = useEncounter()
  const modes = gift.modes.filter((m) => enc || m === 'heal')
  if (!modes.length) return null
  const pick = (m: Mode) => onChange(aimed?.mode === m ? null : { mode: m, targets: [], plan: { targets: 1, band: BANDS[MODES[m].from], boosts: 0, size: 0, extras: 0 } })
  const all = aimed ? list(aimed.mode) : []
  return <>
    <h3>Use it on someone</h3>
    <div className="targets">{modes.map((m) => <button key={m} aria-pressed={aimed?.mode === m} onClick={() => pick(m)}>{MODES[m].label}</button>)}</div>
    {aimed && <>
      <Targets aimed={aimed} all={all} many={gift.magnitude > 0 && MODES[aimed.mode].magnitude > 0} onChange={onChange} />
      {aimed.mode === 'hurl' && <div className="row wrap"><Count label="Silhouette of the object" n={aimed.plan.size} max={gift.strength * 4} set={(size) => onChange({ ...aimed, plan: { ...aimed.plan, size } })} /><span className="muted small">0 is anything a person could carry. Its size sets the difficulty.</span></div>}
    </>}
  </>
}

function Targets({ aimed, all, many, onChange }: { aimed: Aimed; all: Target[]; many: boolean; onChange: (a: Aimed) => void }) {
  const on = (t: Target) => aimed.targets.some((x) => x.kind === t.kind && x.id === t.id)
  const toggle = (t: Target) => {
    const targets = on(t) ? aimed.targets.filter((x) => !(x.kind === t.kind && x.id === t.id)) : many ? [...aimed.targets, t] : [t]
    onChange({ ...aimed, targets, plan: { ...aimed.plan, targets: Math.max(1, targets.length) } })
  }
  return <>
    <h3>{aimed.mode === 'heal' ? 'Who to heal' : many ? 'Targets' : 'Target'}</h3>
    {all.length === 0 && <p className="muted">Nobody to use it on.</p>}
    <div className="targets">{all.map((t) => <button key={`${t.kind}:${t.id}`} aria-pressed={on(t)} onClick={() => toggle(t)}>{t.name}{t.state && <small>{t.state}</small>}</button>)}</div>
    {many && aimed.mode === 'unleash' && <p className="muted small">Pick the main target first. The others must be engaged with them.</p>}
    <h3>Range</h3>
    <div className="targets bands">{BANDS.map((b) => <button key={b} aria-pressed={aimed.plan.band === b} onClick={() => onChange({ ...aimed, plan: { ...aimed.plan, band: b } })}>{b}</button>)}</div>
  </>
}
function Count({ label, n, max, set }: { label: string; n: number; max: number; set: (n: number) => void }) {
  return <span className="stepper">{label} <button aria-label={`Fewer: ${label}`} disabled={!n} onClick={() => set(n - 1)}>−</button><b>{n}</b><button aria-label={`More: ${label}`} disabled={n >= max} onClick={() => set(n + 1)}>+</button></span>
}

// After the roll: how much to put into it, then it lands.
export function Land({ who, name, hidden, power, gift, user, aimed, r, left, dark, darkUser, conflict, blocked, master, onAim, onPaid }: {
  who: ForceUser; name: string; hidden?: boolean; power: string; gift: Gift; user: User; aimed: Aimed; r: RollResult; left: number
  dark: boolean // dark side points went into it
  darkUser: boolean; conflict: boolean; blocked: boolean; master: boolean
  onAim: (a: Aimed) => void; onPaid: (points: number) => void
}) {
  const { enc, people: { email, player } } = useEncounter()
  const [extras, setExtras] = useState<string[]>([])
  const [uses, setUses] = useState(1)
  const [crit, setCrit] = useState(true)
  const [purse, setPurse] = useState({ advantage: r.advantage, triumph: r.triumph })
  const [sent, setSent] = useState<{ hits: string[]; heals: string[] } | null>(null)
  const [error, setError] = useState('')
  const { mode, targets } = aimed, attack = isAttack(mode)
  const plan = { ...aimed.plan, extras: extras.length }
  const price = cost(mode, gift, plan), short = typeof price === 'string' ? price : price > left ? `Needs ${price} Force points, and they have ${left}.` : ''
  const spent = typeof price === 'number' ? price : 0, n = amount(mode, gift, user, plan, r, spent)
  const rating = mode === 'unleash' ? (extras.includes('keen') ? 1 : 4) : null, chances = rating ? critTriggers({ ...r, ...purse }, rating) : 0, using = Math.min(uses, chances)
  if (blocked) return <p className="warn-text">{attack ? 'It misses.' : 'They resist it, so nothing happens.'}</p>
  if (!targets.length && !sent) return <p className="muted">Nobody was picked.</p>
  const options = mode !== 'unleash' ? [] : [['CONTROL2', 'ensnare', 'Ensnare 2'], ['DURATION', 'burn', 'Burn 2'], ...(darkUser ? [['MASTERY', 'keen', 'Critical rating 1']] : [])].filter(([k]) => gift.has(k))
  const of = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`
  const boost = mode === 'bind' ? `Disoriented for ${of(plan.boosts * gift.strength, 'round')}` : `+${plan.boosts * gift.strength}`
  const does = mode === 'heal' ? `Heals ${of(n, 'wound')} each${gift.has('CONTROL2') && !dark ? ', and as much strain' : ''}. Counts as a stimpack.`
    : mode === 'harm' ? `${of(n, 'wound')} each, ignoring soak. Living targets only.` : mode === 'stress' ? `${n} strain each. Living targets only.`
    : attack ? `${n} damage, less soak.`
    : `Immobilized for a round${master ? (dark ? `, and a critical injury on ${targets[0]?.name}` : `, and ${targets[0]?.name} is staggered`) : ''}${dark ? `. The dark side adds ${of(spent, 'wound')}, ignoring soak` : ''}.`
  const go = () => {
    setError(''); setSent({ hits: [], heals: [] })
    const jobs: Promise<{ hit?: string; heal?: string }>[] = mode === 'heal'
      ? targets.map((t) => care.ask({ by: email, player, healer: { kind: who.kind === 'npc' ? 'npc' : 'pc', id: who.id }, patient: { kind: t.kind === 'pc' ? 'pc' : 'npc', id: t.id }, method: 'stimpack', kit: 'none', steady: false, force: { wounds: n, strain: gift.has('CONTROL2') && !dark } }).then((heal) => ({ heal })))
      : targets.flatMap((t, i) => blows(mode, gift, plan, n, spent, dark, i === 0 && crit && using ? (using - 1) * 10 : null, master, i === 0).map((b) => act.sendHit({
        encounter: enc!.id, by: email, player, attacker: hidden ? 'Someone' : name, weapon: hidden ? '' : power, kind: t.kind, target: t.id,
        damage: b.damage, pierce: b.pierce, stun: false, crit: b.crit === null ? null : { roll: d100(), bonus: b.crit }, ...(b.effect && { effect: b.effect }),
      }).then((hit) => ({ hit }))))
    Promise.allSettled(jobs).then((all) => {
      const ok = all.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []))
      if (!ok.length) { setSent(null); setError("It couldn't be sent. Try again."); return }
      if (ok.length < all.length) setError(`Some of it couldn't be sent. Tell the GM: ${does}`)
      setSent({ hits: ok.flatMap((x) => x.hit ?? []), heals: ok.flatMap((x) => x.heal ?? []) })
      onPaid(spent)
      if (crit && using && rating) setPurse((p) => spend(p, using, rating, false))
      const strain = mode === 'harm' && dark && gift.has('CONTROL2') ? n : 0
      if (mode === 'harm' || mode === 'unleash') aftermath(who, 1, strain).catch((e) => setError(e.message ?? String(e)))
    })
  }
  if (sent) {
    const text = [extras.includes('ensnare') && 'Ensnare 2', extras.includes('burn') && 'Burn 2'].filter(Boolean).join(', '), t = targets[0]
    const make = (x: ReturnType<typeof triggers>[number]): Hit => ({ encounter: enc!.id, by: email, player, attacker: hidden ? 'Someone' : name, weapon: hidden ? '' : power, kind: t.kind, target: t.id, damage: x.kind === 'burning' ? user.will + plan.boosts * gift.strength : 0, pierce: 0, stun: false, crit: null, effect: { kind: x.kind, n: x.n } })
    return <div role="status">{error && <p className="bad-text">{error}</p>}
      {sent.hits.map((id) => <Reply key={id} id={id} />)}{sent.heals.map((id) => <Healed key={id} id={id} />)}
      {sent.hits.length + sent.heals.length === 0 && <p className="muted">Applying…</p>}
      {sent.hits.length > 0 && text && <Triggers list={triggers(text)} name={t.name} purse={purse} onPay={setPurse} make={make} />}</div>
  }
  return <div className="force-land">
    <h3>{MODES[mode].label}: {targets.map((t) => t.name).join(', ')}</h3>
    {error && <p className="bad-text" role="alert">{error}</p>}
    {targets.length > 1 && <div className="row wrap"><span className="muted small">Leave out:</span>{targets.map((t) => <button key={`${t.kind}:${t.id}`} onClick={() => { const rest = targets.filter((x) => x !== t); onAim({ ...aimed, targets: rest, plan: { ...aimed.plan, targets: rest.length } }) }}>{t.name}</button>)}</div>}
    {canBoost(mode, gift) && <div className="row wrap"><Count label="Strength" n={plan.boosts} max={20} set={(boosts) => onAim({ ...aimed, plan: { ...aimed.plan, boosts } })} />{plan.boosts > 0 && <span className="muted small">{boost}</span>}</div>}
    {options.map(([, k, label]) => <label key={k} className="toggle"><input type="checkbox" checked={extras.includes(k)} onChange={(e) => setExtras(e.target.checked ? [...extras, k] : extras.filter((x) => x !== k))} /> {label}{k !== 'keen' && ' (then 2 advantage or a triumph to set it off)'}</label>)}
    {chances > 0 && <div className="row wrap"><label className="toggle"><input type="checkbox" checked={crit} onChange={(e) => setCrit(e.target.checked)} /> Roll a critical</label>{crit && chances > 1 && <Count label="Triggers used" n={using} max={chances} set={(x) => setUses(Math.max(1, x))} />}</div>}
    <p>{does}{conflict && (mode === 'harm' || mode === 'unleash') && ' Gives them 1 Conflict.'}</p>
    {short && <p className="warn-text">{short}</p>}
    <button className="primary roll-now" disabled={!!short} onClick={go}>{MODES[mode].label.split(' ')[0]} for {spent || '–'} Force {spent === 1 ? 'point' : 'points'}</button>
  </div>
}

function Healed({ id }: { id: string }) {
  const t = useDoc<care.Treatment>(at(`treatments/${id}`))
  return t?.state === 'done' ? <p className={t.ok ? 'note' : 'warn-text'}>{t.text}</p> : <p className="muted">Sent. It works as soon as the GM's app is open.</p>
}
