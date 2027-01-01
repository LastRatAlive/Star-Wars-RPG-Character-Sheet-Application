import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { at } from './campaign'
import * as care from './careActions'
import { useDoc } from './data'
import { endObligation } from './actions'
import { takeTurn } from './encounterActions'
import { InScene, useEncounter } from './Encounter'
import { db } from './firebase'
import { useGuest } from './guest'
import { usePatients } from './patients'
import { DicePool, useRoll } from './Rolls'
import { Joining } from './Pass'
import { SAMPLE } from './sample'
import { type Care, canRecover, CLOCK, type Clock, dosesToday, type Kit, type Method, METHODS, type Option } from './rules/medicine'
import { dulled } from './rules/drugs'
import type { Die } from './rules/roller'
import { extraRest } from './rules/talentDice'
import { type GameData, type Sheet, skillDice, talentRanks } from './rules/character'
import { useGameData, useSheets } from './useCharacters'

export interface TreatAs {
  who: care.Who; name: string
  droid: boolean // what they really are, which matters when treating themself
  disguised?: boolean // their public species would get a different treatment
  dice: (skill: string) => Die[]
  kit: Kit; steady: boolean; hidden?: boolean
  care?: Care
}
const KITS: Record<Kit, string> = { none: 'Nothing (one harder)', basic: 'Emergency medpac, medbay or tools', full: "Medpac or physician's kit (adds a boost)" }

// The button on a sheet or statblock that opens the treatment window.
export function Treat(as: TreatAs) {
  const [open, setOpen] = useState(false)
  const guest = useGuest(), clock = { ...CLOCK, ...useDoc<Clock>(at('settings/medical'), !guest) }
  if (guest || as.who.id === SAMPLE) return null
  const stims = dosesToday(as.care, clock, 'stims'), patches = dosesToday(as.care, clock, 'patches')
  return (
    <div className="row wrap">
      <button onClick={() => setOpen(true)}>Treat someone…</button>
      {stims + patches > 0 && <span className="muted small">Had today: {[stims && `${stims} of 5 stimpacks`, patches && `${patches} of 5 repair patches`].filter(Boolean).join(', ')}</span>}
      {open && <TreatDialog as={as} onClose={() => setOpen(false)} />}
    </div>
  )
}

function TreatDialog({ as, onClose }: { as: TreatAs; onClose: () => void }) {
  const { enc, people: { isGM, email, player } } = useEncounter()
  const rollIt = useRoll()
  const groups = usePatients(as), all = groups.flatMap(([, l]) => l)
  const [key, setKey] = useState('')
  const [chosen, setMethod] = useState<Method | null>(null)
  const [kit, setKit] = useState<Kit>(as.kit)
  const [steady, setSteady] = useState(false)
  const [boost, setBoost] = useState(0)
  const [setback, setSetback] = useState(0)
  const [id, setId] = useState<string | null>(null)
  const [t, setT] = useState<care.Treatment | null>(null)
  const [error, setError] = useState('')
  const [rolled, setRolled] = useState(false)
  const patient = all.find((p) => p.key === key)
  const method = chosen ?? (patient?.droid ? 'mechanics' : 'medicine'), info = METHODS[method]
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  useEffect(() => (id ? onSnapshot(doc(db, at(`treatments/${id}`)), (s) => { if (s.exists()) setT(s.data() as care.Treatment) }, (e) => setError(e.message)) : undefined), [id])
  // In a fight, a check is an action and a stimpack or patch a maneuver, once it has worked.
  const spendTurn = (what: { actions: number } | { moves: number }) => { if (enc) run(takeTurn(as.who.kind === 'pc' ? 'character' : 'npc', as.who.id, enc, what)) }
  const counted = useRef('')
  useEffect(() => { if (id && t?.state === 'done' && t.ok && !METHODS[t.method].skill && counted.current !== id) { counted.current = id; spendTurn({ moves: 1 }) } }, [id, t]) // eslint-disable-line react-hooks/exhaustive-deps
  // A request that never got rolled goes away; a roll on its way is left for the GM's app.
  const again = () => { if (id && !(t?.state === 'rolled' || rolled && t?.state !== 'done')) care.drop(id).catch(() => {}); setId(null); setT(null); setRolled(false) }
  const close = () => { again(); onClose() }
  const start = () => {
    if (!patient) return
    setT(null); setRolled(false); setBoost(0); setSetback(0)
    run(care.ask({ by: email, player, healer: as.who, patient: patient.who, method, kit: method === 'mechanics' && kit === 'full' ? 'basic' : kit, steady: steady && method === 'medicine' }).then(setId))
  }
  const pool = (o: Option): Die[] => [...as.dice(info.skill!), ...Array<Die>(o.difficulty).fill('p'), ...Array<Die>(boost + (method === 'medicine' && kit === 'full' ? 1 : 0)).fill('b'), ...Array<Die>(setback).fill('s')]
  const self = patient?.who.kind === as.who.kind && patient.who.id === as.who.id
  // Naming the skill would tell the table what they really are.
  const label = as.disguised && self ? 'Patches themself up' : `${info.skill === 'MED' ? 'Medicine' : 'Mechanics'}: ${self ? 'themself' : patient?.name}`
  const check = (o: Option) => {
    setRolled(true)
    spendTurn({ actions: 1 })
    rollIt(as.name, label, pool(o), undefined, undefined, !!as.hidden || !!patient?.hidden, (r) => run(care.sendRoll(id!, o.id, r).catch((e) => { setRolled(false); throw e })), true)
  }
  const waiting = !!id && (!t || t.state === 'asked' || t.state === 'rolled' || (rolled && t.state !== 'done'))
  return (
    <BottomSheet title={`${as.name} treats someone`} onClose={close}>
      {error && <p className="bad-text" role="alert">{error}</p>}
      {!id ? <div className="form">
        <label className="full">Patient <select value={key} onChange={(e) => { setKey(e.target.value); setMethod(null) }}><option value="">Choose who to treat</option>
          {groups.map(([g, l]) => <optgroup key={g} label={g}>{l.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</optgroup>)}</select></label>
        <label className="full">How <select value={method} onChange={(e) => setMethod(e.target.value as Method)}>{(Object.keys(METHODS) as Method[]).map((m) => <option key={m} value={m}>{METHODS[m].label}</option>)}</select></label>
        {info.skill && <label className="full">Equipment <select value={method === 'mechanics' && kit === 'full' ? 'basic' : kit} onChange={(e) => setKit(e.target.value as Kit)}>
          {(Object.keys(KITS) as Kit[]).filter((k) => k !== 'full' || method === 'medicine').map((k) => <option key={k} value={k}>{KITS[k]}</option>)}</select></label>}
        {method === 'medicine' && as.steady && <label className="full"><input type="checkbox" checked={steady} onChange={(e) => setSteady(e.target.checked)} /> Master Doctor: suffer 2 strain to make it one easier (once a round)</label>}
        <p className="muted small full">Takes {info.takes}. They must be right next to the patient.{info.item && as.who.kind === 'pc' && ` Uses up one ${info.noun} they carry.`}</p>
        <button className="primary" disabled={!patient} onClick={start}>{info.skill ? 'Look them over' : info.label.replace(' (droids)', '')}</button>
      </div>
        : t?.state === 'done' ? <><p className={t.ok ? '' : 'warn-text'} role="status">{t.text}</p><div className="row"><button onClick={again}>Treat again</button><button className="primary" onClick={close}>Done</button></div></>
        : waiting ? <><p className="muted" role="status">{isGM ? 'Working…' : "Waiting for the GM's app…"}</p>{!rolled && <button onClick={again}>Cancel</button>}</>
        : <>{t?.options?.map((o) => (
            <div key={o.id} className="row item"><span>{o.label}{o.no && <small className="muted">{o.no}</small>}</span>
              {!o.no && <span className="row tight"><DicePool dice={pool(o)} /><button className="primary" onClick={() => check(o)}>Roll</button></span>}</div>))}
          <div className="row wrap">{([['Boost', boost, setBoost], ['Setback', setback, setSetback]] as const).map(([l, n, set]) => (
            <span key={l} className="stepper">{l} <button aria-label={`Fewer ${l.toLowerCase()} dice`} disabled={!n} onClick={() => set(n - 1)}>−</button><b>{n}</b><button aria-label={`More ${l.toLowerCase()} dice`} onClick={() => set(n + 1)}>+</button></span>))}</div>
          <Joining who={as.name} />
          <p className="muted small">Add a boost for each person helping.</p><button onClick={again}>Back</button></>}
    </BottomSheet>
  )
}

// Shaking off strain after an encounter: one roll each, while the chance lasts.
type RecoverProps = { id: string; name: string; sheet: Sheet; run: (p: Promise<unknown>) => void }
export function Recover({ id, name, sheet, data, run, strip }: RecoverProps & { data: GameData; strip?: boolean }) {
  const rollIt = useRoll(), { enc } = useEncounter()
  const clock = { ...CLOCK, ...useDoc<Clock>(at('settings/medical')) }
  const [busy, setBusy] = useState(false)
  const more = extraRest(talentRanks(sheet, data.specs))
  if (enc || !sheet.strain || !canRecover(clock, sheet.recovered)) return null
  const go = (skill: string, label: string) => { setBusy(true); rollIt(name, `Catches their breath (${label})`, skillDice(sheet, skill, data), undefined, undefined, undefined, (r) => run(care.recover(id, r.success, more).finally(() => setBusy(false)))) }
  const dull = dulled(sheet.under)
  if (dull) return strip ? null : <p className="muted">{dull} keeps you from shaking off strain this session.</p>
  return (
    <div className={strip ? 'gm-message' : 'row wrap'} role="status">
      <span><b>{strip ? `${name} can catch their breath.` : 'Catch your breath.'}</b> Recover 1 strain for each success{more > 0 && `, plus ${more} from a talent`}.</span>
      <span className="row wrap recover">{([['DISC', 'Discipline'], ['COOL', 'Cool']] as const).filter(([k]) => data.skills[k]).map(([k, l]) => <button key={k} className="primary" disabled={busy} onClick={() => go(k, l)}>{l} <DicePool dice={skillDice(sheet, k, data)} /></button>)}</span>
    </div>
  )
}
// Across the top of every page for a player whose characters can recover.
export function RecoverStrips({ email, names }: { email: string; names: Record<string, { name: string }> }) {
  const sheets = useSheets(false, email)
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  return <>{error && <div className="gm-message" role="alert"><span className="bad-text">{error}</span></div>}
    {Object.entries(sheets ?? {}).filter(([id, s]) => names[id] && s.strain > 0).map(([id, sheet]) => <InScene key={id} of={`character:${id}`}><RecoverStrip id={id} name={names[id].name} sheet={sheet} run={run} /></InScene>)}</>
}
function RecoverStrip(p: RecoverProps) {
  const { data } = useGameData(p.sheet)
  return data ? <Recover {...p} data={data} strip /> : null
}

// The GM's app looks after treatments whatever page is open.
export function CareEngine() {
  const [error, setError] = useState('')
  const busy = useRef(new Set<string>())
  useEffect(() => onSnapshot(collection(db, at('treatments')), (s) => s.docChanges().forEach((c) => {
    const t = c.doc.data() as care.Treatment, step = `${c.doc.id} ${t.state}`
    if (c.type === 'removed' || busy.current.has(step)) return
    if (t.state === 'done' || t.state === 'ready') { if (t.at && Date.now() - t.at.toMillis() > 3_600_000) care.drop(c.doc.id).catch(() => {}); return }
    busy.current.add(step)
    care.attend(c.doc.id).then(() => setError(''), (e) => { busy.current.delete(step); setError(e.message ?? String(e)) })
  }), (e) => setError(e.message)), [])
  return error ? <div className="gm-message" role="alert"><span className="bad-text">A treatment couldn't be applied: {error}</span></div> : null
}

// The GM's calendar and the latest treatments, each with an Undo.
export function CarePanel() {
  const { bios, player } = useEncounter().people, sheets = Object.values(useSheets(true, '') ?? {})
  const [ending, setEnding] = useState(false)
  const owed = sheets.some((s) => s.obligationNow), moral = sheets.some((s) => s.morality)
  const endSession = () => { run(care.endSession().then(() => (owed ? endObligation(player) : undefined))); setEnding(false) }
  const [days, setDays] = useState(0) // how much time is about to pass
  const [awake, setAwake] = useState<string[]>([]) // those who don't get their rest
  const pass = () => { run(care.passDays(days, Object.keys(bios).filter((id) => !awake.includes(id)))); setDays(0) }
  const wait = (n: number) => { setAwake([]); setDays(days === n ? 0 : n) }
  const clock = { ...CLOCK, ...useDoc<Clock>(at('settings/medical')) }
  const [list, setList] = useState<(care.CareLog & { id: string })[]>([])
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const q = useMemo(() => query(collection(db, at('gm/care/list')), orderBy('at', 'desc'), limit(8)), [])
  useEffect(() => onSnapshot(q, (s) => setList(s.docs.map((d) => ({ ...(d.data() as care.CareLog), id: d.id }))), () => setList([])), [q])
  return (
    <section className="panel">
      <h2>Time and healing <span className="round">Day {clock.day}</span></h2>
      {error && <p className="bad-text">{error}</p>}
      <div className="row wrap"><button onClick={() => run(care.newScene())}>A scene passes</button><button onClick={() => run(care.encounterOver(true))}>Let everyone catch their breath</button><button aria-expanded={days === 1} onClick={() => wait(1)}>New day</button><button aria-expanded={days === 7} onClick={() => wait(7)}>A week passes</button><button aria-expanded={ending} onClick={() => setEnding(!ending)}>End session…</button></div>
      {ending && <div className="form"><p className="full">This ends the scene, and wears off everything that lasts until the end of the session, such as the crash after a drug. Talents that work once a session come back.{owed && ' It also clears the obligation roll and restores strain thresholds.'}{moral && ' Morality is separate: roll for it under Morality on the Characters page.'}</p>
        <span className="row full"><button className="primary" onClick={endSession}>End the session</button><button onClick={() => setEnding(false)}>Cancel</button></span></div>}
      {days > 0 && <div className="form">
        <p className="full">Who got a full night's rest{days > 1 && ' every night'}? Each heals {days === 1 ? '1 wound' : `${days} wounds`} and clears their strain.</p>
        {Object.entries(bios).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, b]) => <label key={id}><input type="checkbox" checked={!awake.includes(id)} onChange={(e) => setAwake(e.target.checked ? awake.filter((x) => x !== id) : [...awake, id])} /> {b.name}</label>)}
        <span className="row full"><button className="primary" onClick={pass}>Move to day {clock.day + days}</button><button onClick={() => setDays(0)}>Cancel</button></span></div>}
      <p className="muted small">Once a scene passes, or a fight starts, lets everyone have another check for wounds. Drugs last until the scene or fight ends. Talents that work once an encounter come back when a scene passes, or a fight starts or ends. While several fights are going on, nothing comes back until the last one ends. A new day also resets stimpacks and repair patches. An injury can be tried again after a week. Players can catch their breath when a fight ends, or when you let them after any other tense scene.</p>
      {list.map((e) => <div key={e.id} className="row item"><span>{e.text}{e.alert && <em className="warn-text"> Only you see this: {e.alert}</em>}</span><button onClick={() => run(care.undoCare(e.id))}>Undo</button></div>)}
    </section>
  )
}
