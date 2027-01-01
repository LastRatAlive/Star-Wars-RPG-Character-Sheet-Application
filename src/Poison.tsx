import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { at } from './campaign'
import { RulesLink } from './Catalog'
import { InScene, useEncounter } from './Encounter'
import { db } from './firebase'
import { useGuest } from './guest'
import { type Patient, usePatients } from './patients'
import * as act from './poisonActions'
import { DicePool, useRoll } from './Rolls'
import { type GameData, type Gear, type Sheet, skillDice, talentRanks } from './rules/character'
import { effectsNow, hinder } from './rules/effects'
import type { CheckRoll } from './rules/medicine'
import { npcDice } from './rules/npc'
import { against, type Poison, poisonFor, type Toxin } from './rules/poison'
import { type Die, parsePool } from './rules/roller'
import { purposeDice } from './rules/talentDice'
import { SAMPLE } from './sample'
import { RulesText } from './Symbols'
import { loadCrits, useGameData, usePoisons, useSheets, useSkills } from './useCharacters'

type Run = (p: Promise<unknown>) => void
const RESIST = 'RESIL'

function useRun(): [string, Run] {
  const [error, setError] = useState('')
  return [error, (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }]
}
function Count({ label, n, min = 0, max, set }: { label: string; n: number; min?: number; max: number; set: (n: number) => void }) {
  return <span className="stepper">{label} <button type="button" aria-label={`Fewer: ${label}`} disabled={n <= min} onClick={() => set(n - 1)}>−</button><b>{n}</b><button type="button" aria-label={`More: ${label}`} disabled={n >= max} onClick={() => set(n + 1)}>+</button></span>
}
function Targets({ groups, value, onChange }: { groups: [string, Patient[]][]; value: string; onChange: (key: string) => void }) {
  return <label className="full">On <select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose who</option>
    {groups.map(([g, l]) => <optgroup key={g} label={g}>{l.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</optgroup>)}</select></label>
}

// The button beside a poison in someone's gear. The GM hears about it first.
export function UsePoison({ id, name, item }: { id: string; name: string; item: Gear }) {
  const all = usePoisons(), guest = useGuest(), [open, setOpen] = useState(false)
  const found = poisonFor(all, item.name)
  if (!found || guest || id === SAMPLE) return null
  return <><button onClick={() => setOpen(true)}>Use on…</button>{open && <AskSheet id={id} name={name} item={item} at={found[0]} poison={found[1]} onClose={() => setOpen(false)} />}</>
}
function AskSheet({ id, name, item, at: key, poison, onClose }: { id: string; name: string; item: Gear; at: string; poison: Poison; onClose: () => void }) {
  const { people: { email, player } } = useEncounter()
  const groups = usePatients({ who: { kind: 'pc', id }, name, droid: false }), target = groups.flatMap(([, l]) => l)
  const [who, setWho] = useState(''), [doses, setDoses] = useState(1), [sent, setSent] = useState(false), [error, run] = useRun()
  const to = target.find((t) => t.key === who)
  const send = () => run(act.request({ by: email, player, source: id, item: item.name, key, doses, target: to!.who }).then(() => setSent(true)))
  return <BottomSheet title={poison.name} onClose={onClose} footer={sent ? <button className="primary" onClick={onClose}>Done</button> : <button className="primary" disabled={!to} onClick={send}>Ask the GM</button>}>
    {error && <p className="bad-text" role="alert">{error}</p>}
    {sent ? <p role="status">Sent. The GM decides whether it gets to {to?.name}. It isn't used up unless it does.</p> : <>
      <p>{poison.text}<RulesLink href={poison.link} /></p>
      <Resist poison={poison} doses={doses} />
      <div className="form"><Targets groups={groups} value={who} onChange={setWho} />
        {item.quantity > 1 && <Count label="Doses" n={doses} min={1} max={item.quantity} set={setDoses} />}</div></>}
  </BottomSheet>
}
function Resist({ poison, doses }: { poison: Poison; doses: number }) {
  const dice = against(poison, doses)
  return dice ? <p>Resilience to resist: <DicePool dice={parsePool(dice)} /></p> : <p className="muted">There's no check to resist it.</p>
}

// A character who has been poisoned rolls Resilience, then reads what happened.
export function ToxinStrips({ email, names }: { email: string; names: Record<string, { name: string }> }) {
  const sheets = useSheets(false, email)
  return <>{Object.entries(sheets ?? {}).filter(([id, s]) => names[id] && s.toxins?.length).map(([id, s]) => <InScene key={id} of={`character:${id}`}><Strip id={id} name={names[id].name} sheet={s} /></InScene>)}</>
}
function Strip({ id, name, sheet }: { id: string; name: string; sheet: Sheet }) {
  const { data } = useGameData(sheet), [error, run] = useRun()
  if (!data) return null
  return <>{sheet.toxins!.filter((t) => t.dice || t.text).map((t) => <div key={t.id} className="gm-message" role="status">
    {t.text ? <><span><b>{name}</b> {t.text[0].toLowerCase()}{t.text.slice(1)}</span><button onClick={() => run(act.dismiss(id, t.id))}>OK</button></>
      : t.roll ? <span className="muted">Waiting for the GM's app…</span>
      : <><span><b>{name} has been poisoned{t.name && ` with ${t.name}`}.</b> Roll Resilience to resist it.</span><PcCheck name={name} sheet={sheet} data={data} toxin={t} run={run} onRoll={(r) => act.sendRoll(id, t.id, r)} /></>}
    {error && <span className="bad-text" role="alert">{error}</span>}</div>)}</>
}
function PcCheck({ name, sheet, data, toxin, hidden, run, onRoll }: { name: string; sheet: Sheet; data: GameData; toxin: Pick<Toxin, 'dice'>; hidden?: boolean; run: Run; onRoll: (r: CheckRoll) => Promise<unknown> }) {
  const { enc } = useEncounter()
  return <Check who={name} dice={[...skillDice(sheet, RESIST, data), ...purposeDice(talentRanks(sheet, data.specs), 'poison'), ...hinder(effectsNow(sheet.effects, enc, name)), ...parsePool(toxin.dice)]} hidden={hidden} run={run} onRoll={onRoll} />
}
function Check({ who, dice, hidden, run, onRoll }: { who: string; dice: Die[]; hidden?: boolean; run: Run; onRoll: (r: CheckRoll) => Promise<unknown> }) {
  const rollIt = useRoll(), [busy, setBusy] = useState(false)
  return <span className="row tight"><DicePool dice={dice} /><button className="primary" disabled={busy} onClick={() => { setBusy(true); rollIt(who, 'Resilience', dice, undefined, undefined, !!hidden, (r) => run(onRoll(r).finally(() => setBusy(false)))) }}>Roll</button></span>
}

const useList = <T,>(path: string, sorted?: boolean) => {
  const [list, setList] = useState<(T & { id: string })[]>([])
  const q = useMemo(() => (sorted ? query(collection(db, at(path)), orderBy('at', 'desc'), limit(12)) : collection(db, at(path))), [path, sorted])
  useEffect(() => onSnapshot(q, (s) => setList(s.docs.map((d) => ({ ...(d.data() as T), id: d.id }))), () => setList([])), [q])
  return list
}

// The GM's app applies players' rolls whatever page is open, and points out requests.
export function PoisonEngine() {
  const all = usePoisons(), sheets = useSheets(true, ''), asked = useList<act.Request>('poisonings')
  const [error, setError] = useState('')
  const busy = useRef(new Set<string>())
  useEffect(() => {
    if (!Object.keys(all).length) return
    for (const t of Object.values(sheets ?? {}).flatMap((s) => s.toxins ?? [])) {
      if (!t.roll || t.text || busy.current.has(t.id)) continue
      busy.current.add(t.id)
      loadCrits().then((c) => act.finish(t.id, all, t.roll!, c?.injuries ?? null)).then(() => setError(''), (e) => { busy.current.delete(t.id); setError(e.message ?? String(e)) })
    }
  }, [sheets, all])
  return <>{error && <div className="gm-message" role="alert"><span className="bad-text">A poison couldn't be applied: {error}</span></div>}
    {asked.length > 0 && <div className="gm-message" role="status"><span>{[...new Set(asked.map((a) => a.player))].join(' and ')} asked to use a poison. Decide under Poisons, on the Characters page or in a fight.</span></div>}</>
}

interface Draft { key: string; target: string; doses: number; boost: number; setback: number; tell: boolean; from?: { id: string; source: string; item: string } }
const BLANK: Draft = { key: '', target: '', doses: 1, boost: 0, setback: 0, tell: true }

export function PoisonPanel() {
  const all = usePoisons(), { people: { npcs, bios } } = useEncounter()
  const asked = useList<act.Request>('poisonings'), list = useList<act.Poisoning>('gm/poisons/list', true), sheets = useSheets(true, '')
  const groups = usePatients({ who: { kind: 'npc', id: '' }, name: '', droid: false }).filter(([g]) => g !== 'Themself')
  const [d, setD] = useState<Draft | null>(null), [error, run] = useRun(), [busy, setBusy] = useState(false)
  if (!Object.keys(all).length) return null
  const nameOf = (w: act.Request['target']) => (w.kind === 'pc' ? bios[w.id]?.name : groups.flatMap(([, l]) => l).find((p) => p.who.kind === 'npc' && p.who.id === w.id)?.name ?? npcs[w.id]?.name) ?? 'someone'
  const poison = d ? all[d.key] : undefined
  const target = d ? groups.flatMap(([, l]) => l).find((p) => p.key === d.target) : undefined
  const dice = d && poison ? (poison.dice ? against(poison, d.doses, d.boost, d.setback) : '') : ''
  const settle = async (id: string, roll: CheckRoll | null) => act.finish(id, all, roll, (await loadCrits())?.injuries ?? null)
  const go = () => {
    setBusy(true)
    run(act.expose({ target: target!.who, key: d!.key, poison: poison!, dice, doses: d!.doses, tell: d!.tell, ...(d!.from && { from: d!.from }) })
      .then((id) => { setD(null); return dice ? undefined : settle(id, null) }).finally(() => setBusy(false)))
  }
  const again = (p: act.Poisoning) => setD({ ...BLANK, key: p.key, target: `${p.target.kind}:${p.target.id}`, doses: p.doses })
  return <section className="panel poisons">
    <h2>Poisons</h2>
    {error && <p className="bad-text" role="alert">{error}</p>}
    {asked.map((a) => <div key={a.id} className="row item"><span><b>{bios[a.source]?.name ?? a.player}</b> wants to use {a.doses > 1 ? `${a.doses} doses of ` : ''}{all[a.key]?.name ?? a.item} on {a.source === a.target.id ? 'themself' : nameOf(a.target)}.</span>
      <span className="row tight"><button className="primary" onClick={() => setD({ ...BLANK, key: a.key, target: `${a.target.kind}:${a.target.id}`, doses: a.doses, from: { id: a.id, source: a.source, item: a.item } })}>It works…</button><button onClick={() => run(act.refuse(a.id))}>It fails</button></span></div>)}
    {!d ? <button onClick={() => setD(BLANK)}>Poison someone…</button> : <div className="form">
      {d.from ? <p className="full"><b>{poison?.name}</b> on <b>{target?.name}</b>. This uses up what they carry.</p> : <>
        <label className="full">Poison <select value={d.key} onChange={(e) => setD({ ...d, key: e.target.value })}><option value="">Choose a poison</option>{Object.entries(all).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
        <Targets groups={groups} value={d.target} onChange={(t) => setD({ ...d, target: t })} /></>}
      {poison && <><p className="full">{poison.text}<RulesLink href={poison.link} /></p>
        {poison.dice ? <><span className="row wrap full">{!d.from && poison.more && <Count label="Doses" n={d.doses} min={1} max={20} set={(doses) => setD({ ...d, doses })} />}<Count label="Boost" n={d.boost} max={6} set={(boost) => setD({ ...d, boost })} /><Count label="Setback" n={d.setback} max={6} set={(setback) => setD({ ...d, setback })} /></span>
          <p className="full">Resilience to resist: <DicePool dice={parsePool(dice)} /></p></> : <p className="full muted">There's no check to resist it. It works at once.</p>}</>}
      {target?.who.kind === 'pc' && <label className="full"><input type="checkbox" checked={d.tell} onChange={(e) => setD({ ...d, tell: e.target.checked })} /> Tell them which poison it is</label>}
      <span className="row full"><button className="primary" disabled={!poison || !target || busy} onClick={go}>Poison them</button><button onClick={() => setD(null)}>Cancel</button></span></div>}
    {list.map((p) => <div key={p.id} className="row item"><span>{p.state === 'done' ? p.text : <><b>{p.name}</b> must resist {p.poison}.</>}
      {p.notes?.map((n, i) => <small key={i} className="warn-text"><RulesText text={n} /></small>)}</span>
      <span className="row tight">{p.state === 'waiting' ? p.dice && <InScene of={`${p.target.kind === 'pc' ? 'character' : 'npc'}:${p.target.id}`}><GmCheck p={p} sheet={p.target.kind === 'pc' ? sheets?.[p.target.id] : undefined} run={run} onRoll={(r) => settle(p.id, r)} /></InScene>
        : all[p.key]?.dice && <button onClick={() => again(p)}>Resist again…</button>}
        <button title={p.state === 'done' ? 'Takes back exactly what it did' : 'Calls it off'} onClick={() => run(act.undo(p.id))}>{p.state === 'done' ? 'Undo' : 'Cancel'}</button></span></div>)}
    <p className="muted small">Players roll for their own characters. You can roll for them here, and for NPCs. Soak doesn't help, and droids are immune.</p>
  </section>
}
function GmCheck({ p, sheet, run, onRoll }: { p: act.Poisoning; sheet?: Sheet; run: Run; onRoll: (r: CheckRoll) => Promise<unknown> }) {
  const { enc, people: { npcs } } = useEncounter(), { skills } = useSkills(), n = npcs[p.target.id]
  if (sheet) return <GmPcCheck p={p} sheet={sheet} run={run} onRoll={onRoll} />
  if (!n || !skills || p.target.kind === 'pc') return null
  return <Check who={p.name} dice={[...npcDice(n, RESIST, skills), ...hinder(effectsNow(n.effects, enc, n.name, p.target.id)), ...parsePool(p.dice)]} hidden={p.quiet} run={run} onRoll={onRoll} />
}
function GmPcCheck({ p, sheet, run, onRoll }: { p: act.Poisoning; sheet: Sheet; run: Run; onRoll: (r: CheckRoll) => Promise<unknown> }) {
  const { data } = useGameData(sheet)
  return data ? <PcCheck name={p.name} sheet={sheet} data={data} toxin={p} hidden={p.quiet} run={run} onRoll={onRoll} /> : null
}
