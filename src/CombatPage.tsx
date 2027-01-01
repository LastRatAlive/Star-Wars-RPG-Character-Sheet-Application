import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState } from 'react'
import { at } from './campaign'
import { CharacterTurn } from './CharacterSheet'
import { BottomSheet } from './BottomSheet'
import { useDoc } from './data'
import { Parts } from './Fold'
import { usePhone } from './usePhone'
import * as act from './encounterActions'
import { actorsOf, npcId, useBench } from './actors'
import { Face, type Go, Initiative, LeftOut, PersonLink, type Run } from './Encounter'
import { db } from './firebase'
import type { Bio, Member } from './model'
import { Statblock } from './Npcs'
import { useRoll } from './Rolls'
import { CarePanel } from './Treat'
import { PoisonPanel } from './Poison'
import { condition, currentSlot, type Encounter, fromKey, keyOf, type Person, personFor, slots, stillToAct, turnKey } from './rules/encounter'
import { isHidden, isHurt, maxWounds, type Npc, npcDice } from './rules/npc'
import { useSheets, useSkills } from './useCharacters'

// Someone picked by name, kept only until the turn moves on.
export interface Focus { person: Person; turn: string }

// The whole fight on one page. Whoever is acting opens by themselves, and any name shows that
// person in the same place.
export function CombatPage({ enc, isGM, who, email, npcs, bios, members, focus, onShow, onFull }: {
  enc: Encounter | null; isGM: boolean; who: string; email: string; npcs: Record<string, Npc>; bios: Record<string, Bio>; members: Record<string, Member>
  focus: Focus | null; onShow: Go; onFull: Go
}) {
  const [error, setError] = useState('')
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const panel = enc && <Acting enc={enc} isGM={isGM} who={who} email={email} npcs={npcs} bios={bios} focus={focus} onShow={onShow} onFull={onFull} run={run} />
  const phone = usePhone()
  return (
    <div className="sheet npcs combat">
      {error && <div className="panel error-bar">{error}</div>}
      {!enc ? isGM && <Setup npcs={npcs} onStart={(shown, hidden, heal) => run(act.startEncounter(who, npcs, shown, hidden, heal))} />
        : phone && isGM ? <Parts label="Fight" home={focus} parts={[
            ['Turn', <><Waiting enc={enc} members={members} email={email} bios={bios} npcs={npcs} run={run} />{panel}<Order enc={enc} isGM run={run} /></>],
            ['Enemies', <Foes enc={enc} npcs={npcs} run={run} onShow={(id) => onShow({ kind: 'npc', id })} />],
            ['Hits', <Hits run={run} />],
            ['Healing', <><CarePanel /><PoisonPanel /><section className="panel"><EndButton onEnd={() => run(act.endEncounter(who))} /></section></>],
          ]} />
        : <div className="sheet-cols">
            <div className="combat-side"><Order enc={enc} isGM={isGM} run={run} />
              {isGM ? <Waiting enc={enc} members={members} email={email} bios={bios} npcs={npcs} run={run} /> : <><Sighted enc={enc} /><Bench enc={enc} email={email} bios={bios} npcs={npcs} /></>}</div>
            <div className="sheet-right">{panel}
              {isGM && <><Foes enc={enc} npcs={npcs} run={run} onShow={(id) => onShow({ kind: 'npc', id })} /><Hits run={run} /><CarePanel /><PoisonPanel />
                <section className="panel"><EndButton onEnd={() => run(act.endEncounter(who))} /></section></>}</div>
          </div>}
    </div>
  )
}

// Whoever is acting, ready to roll. Players always see someone they run.
function Acting({ enc, isGM, who, email, npcs, bios, focus, onShow, onFull, run }: {
  enc: Encounter; isGM: boolean; who: string; email: string; npcs: Record<string, Npc>; bios: Record<string, Bio>; focus: Focus | null; onShow: Go; onFull: Go; run: Run
}) {
  const sheets = useSheets(isGM, email)
  const { skills } = useSkills()
  const top = useRef<HTMLDivElement>(null)
  const now = currentSlot(enc)
  const has = (p: Person | null) => (p && (p.kind === 'npc' ? npcs[p.id] : sheets?.[p.id] && bios[p.id]) ? p : null)
  const picked = focus?.turn === turnKey(enc) ? has(focus.person) : null
  // A name picked from further down the page brings the panel into view.
  useEffect(() => { if (picked && top.current && (top.current.getBoundingClientRect().top < 0 || top.current.getBoundingClientRect().top > innerHeight * 0.6)) top.current.scrollIntoView({ block: 'start' }) }, [focus]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!sheets || !skills) return <section className="panel"><p className="muted">Loading…</p></section>

  const acting = now && has(now.side === 'foe' ? { kind: 'npc', id: now.id } : now.who ? fromKey(now.key) ?? personFor(now.who, bios, npcs) : null)
  const mine: Person[] = isGM ? [] : [...Object.keys(sheets).filter((id) => bios[id]).map((id): Person => ({ kind: 'character', id })), ...Object.keys(npcs).map((id): Person => ({ kind: 'npc', id }))]
  const next = stillToAct(enc), rolled = mine.find((p) => next.some((x) => x.key === keyOf(p))) ?? mine.find((p) => enc.init[keyOf(p)]) ?? (enc.init[who] ? personFor(enc.init[who].who, bios, npcs) : null)
  const usual = isGM ? null : has(rolled) ?? mine[0] ?? null
  const p = picked ?? acting ?? usual
  const nameOf = (x: Person) => (x.kind === 'npc' ? npcs[x.id].name : bios[x.id].name)
  const same = (a: Person | null | undefined, b: Person | null | undefined) => !!a && !!b && a.kind === b.kind && a.id === b.id
  return (
    <div ref={top} className={`acting ${!isGM && now?.side === 'pc' && acting ? 'mine' : ''}`}>
      {mine.length > 1 && <div className="row wrap subtabs">{mine.map((x) => <button key={x.kind + x.id} className={same(x, p) ? 'active' : ''} onClick={() => onShow(x)}>{nameOf(x)}</button>)}</div>}
      {isGM && picked && !same(picked, acting) && now && <p className="muted small">Looking at {nameOf(picked)}. The next turn brings back whoever is acting.</p>}
      {p?.kind === 'npc' ? <Statblock key={p.id} id={p.id} n={npcs[p.id]} skills={skills} run={run} brief={{ isGM, onFull: () => onFull(p) }} />
        : p ? <CharacterTurn key={p.id} id={p.id} name={bios[p.id].name} species={bios[p.id].species} sheet={sheets[p.id]} run={run} onFull={() => onFull(p)} />
        : isGM && <section className="panel">
            {!now ? <p className="muted">{slots(enc).length ? 'Everyone has gone. Start the next round when you are ready.' : 'Roll initiative to begin. Whoever is up first opens here.'}</p>
              : <><h2>A player's turn</h2><p className="muted">Waiting for one of them to take it. You can also give it to someone:</p>
                <div className="row wrap">{next.map((x) => <button key={x.key} onClick={() => run(act.takeSlot(now.id, x))}>{x.who}</button>)}</div></>}
          </section>}
    </div>
  )
}

function Order({ enc, isGM, run }: { enc: Encounter; isGM: boolean; run: Run }) {
  const list = slots(enc), now = currentSlot(enc)
  return (
    <section className="panel">
      <h2>Turn order <span className="round">Round {enc.round}</span></h2>
      {list.length === 0 && <p className="muted">Nobody has rolled initiative yet.</p>}
      <ol className="order">{list.map((s) => (
        <li key={s.side + s.id} className={`${s.side} ${s === now || (now?.id === s.id && now.side === s.side) ? 'now' : ''} ${s.done || s.skip ? 'done' : ''}`}>
          {(s.side === 'foe' || s.who) && <Face who={s.side === 'foe' ? s.name : s.who} foe={s.side === 'foe' ? s.id : npcId(s.key)} />}
          <b>{s.side === 'foe' ? <PersonLink who={s.name} foe={s.id} /> : s.who ? <PersonLink who={s.who} foe={npcId(s.key)} /> : 'Any player'}</b>
          <small className="muted">{s.side === 'pc' && <><PersonLink who={s.name} foe={npcId(s.id)} />'s roll · </>}{s.score.s} success, {s.score.a} advantage{s.skip ? ' · down' : s.done ? ' · done' : ''}</small>
          {isGM && s.done && <button onClick={() => run(s.side === 'pc' ? act.reopenSlot(s.id) : act.foeDone(s.id, false))}>Reopen</button>}
          {isGM && s.side === 'pc' && !s.done && <button title="Removes this player slot" onClick={() => run(act.dropInitiative(s.id))}>Remove</button>}
        </li>
      ))}</ol>
    </section>
  )
}

// Those this player left out, in case they join later.
function Bench({ enc, email, bios, npcs }: { enc: Encounter; email: string; bios: Record<string, Bio>; npcs: Record<string, Npc> }) {
  const sheets = useSheets(false, email), [bench, setBench] = useBench(enc.id)
  return <LeftOut actors={actorsOf(sheets ?? {}, bios, npcs)} bench={bench} setBench={setBench} />
}

// What players know about both sides.
function Sighted({ enc }: { enc: Encounter }) {
  const allies = Object.entries(enc.allies ?? {}).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  return (
    <section className="panel">{allies.length > 0 && <><h2>On your side</h2>{allies.map(([id, f]) => <div key={id} className="row item"><b>{f.name}</b><span className={f.down ? 'bad-text' : ''}>{f.state}</span></div>)}</>}
      <h2>Enemies</h2>{Object.keys(enc.foes).length === 0 && <p className="muted">None in sight.</p>}
      {Object.entries(enc.foes).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, f]) => <div key={id} className="row item"><b>{f.name}</b><span className={f.down ? 'bad-text' : ''}>{f.state}</span></div>)}</section>
  )
}

function EndButton({ onEnd }: { onEnd: () => void }) {
  const [sure, setSure] = useState(false)
  return sure ? <div className="row wrap"><span>Wounds and injuries stay. The turn order and Undo list go.</span><button className="danger" onClick={onEnd}>End the fight</button><button onClick={() => setSure(false)}>Keep fighting</button></div>
    : <button onClick={() => setSure(true)}>End encounter</button>
}

function groupsOf(list: [string, Npc][]): [string, [string, Npc][]][] {
  const out: Record<string, [string, Npc][]> = {}
  for (const e of list) (out[e[1].group || 'Other'] ??= []).push(e)
  return Object.entries(out).sort(([a], [b]) => a.localeCompare(b))
}
const PLACES = [['out', 'Not here'], ['shown', 'In the fight'], ['hidden', 'Hidden']] as const

// Asked before anyone still hurt from an earlier fight joins a new one. Everyone starts ticked.
function HealFirst({ ids, npcs, go, onGo, onClose }: { ids: string[]; npcs: Record<string, Npc>; go: string; onGo: (heal: string[]) => void; onClose: () => void }) {
  const [keep, setKeep] = useState<string[]>([])
  const heal = ids.filter((id) => !keep.includes(id))
  return (
    <BottomSheet title="Heal them first?" onClose={onClose} footer={<button className="primary" onClick={() => { onClose(); onGo(heal) }}>{heal.length ? `Heal ${heal.length === 1 ? npcs[heal[0]].name : heal.length} and ${go}` : `Leave them hurt and ${go}`}</button>}>
      <p className="muted">{ids.length === 1 ? 'This NPC is' : 'These NPCs are'} still hurt from before. Healing clears wounds, strain and critical injuries. Untick anyone who should stay hurt.</p>
      {ids.map((id) => { const n = npcs[id], crits = (n.crits ?? []).filter((c) => !c.healed).length; return (
        <label key={id} className="row item heal-first"><span><input type="checkbox" checked={!keep.includes(id)} onChange={(e) => setKeep(e.target.checked ? keep.filter((x) => x !== id) : [...keep, id])} /> {n.name}</span>
          <small className={condition(n) === 'down' ? 'bad-text' : 'muted'}>{[condition(n) === 'down' && 'down', `${n.taken} of ${maxWounds(n)} wounds`, n.strainTaken > 0 && `${n.strainTaken} of ${n.strain} strain`, crits > 0 && `${crits} critical ${crits === 1 ? 'injury' : 'injuries'}`].filter(Boolean).join(', ')}</small></label>) })}
    </BottomSheet>
  )
}

function Setup({ npcs, onStart }: { npcs: Record<string, Npc>; onStart: (shown: string[], hidden: string[], heal: string[]) => void }) {
  const [asking, setAsking] = useState(false)
  const [place, setPlace] = useState<Record<string, 'shown' | 'hidden' | 'out'>>({})
  const [filter, setFilter] = useState('')
  const free = Object.entries(npcs).filter(([, n]) => !n.player && `${n.name} ${n.role} ${n.group}`.toLowerCase().includes(filter.toLowerCase())).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const at = (p: string) => Object.keys(place).filter((id) => place[id] === p && npcs[id])
  const phone = usePhone(), count = at('shown').length + at('hidden').length
  const hurt = [...at('shown'), ...at('hidden')].filter((id) => isHurt(npcs[id]))
  const start = <button className="primary start-bar" disabled={!count} onClick={() => (hurt.length ? setAsking(true) : onStart(at('shown'), at('hidden'), []))}>Start with {count} {count === 1 ? 'NPC' : 'NPCs'}</button>
  return (
    <section className="panel">
      <h2>Start an encounter {!phone && start}</h2>
      <p className="muted">Pick who the players are up against. Players see the names of those in the fight, and how hurt they look. Hidden ones stay secret until you reveal them, under any name you like. NPCs you've lent to players fight on their side, so they aren't listed.</p>
      <input className="wide-input" placeholder="Search name, role or group" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {groupsOf(free).map(([g, list]) => <div key={g}><h3>{g}</h3>{list.map(([id, n]) => (
        <label key={id} className="row item"><span>{n.name} <small className="muted inline">{condition(n)}</small></span>
          <select value={place[id] ?? 'out'} onChange={(e) => setPlace({ ...place, [id]: e.target.value as 'shown' })}>{PLACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>))}</div>)}
      {phone && start}
      {asking && hurt.length > 0 && <HealFirst ids={hurt} npcs={npcs} go="start" onGo={(heal) => onStart(at('shown'), at('hidden'), heal)} onClose={() => setAsking(false)} />}
    </section>
  )
}

function Foes({ enc, npcs, run, onShow }: { enc: Encounter; npcs: Record<string, Npc>; run: Run; onShow: (id: string) => void }) {
  const [asking, setAsking] = useState('')
  const bringIn = (id: string, heal = false) => run(act.placeFoe(id, npcs[id], 'hidden', npcs[id].name, heal))
  const hidden = (useDoc<act.Waiting>(at('gm/encounter'))?.hidden ?? []).filter((id) => npcs[id])
  const shown = Object.entries(enc.foes).filter(([id]) => npcs[id]).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const rest = Object.entries(npcs).filter(([id, n]) => !enc.foes[id] && !hidden.includes(id) && !n.player).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  return (
    <section className="panel">
      <h2>Enemies</h2>
      {shown.map(([id, f]) => <div key={id} className="row wrap item foe-row">
        <NameBox key={f.name} label="Players see" name={f.name} button="Rename" onSave={(v) => run(act.renameFoe(id, v))} />
        <span className={f.down ? 'bad-text' : 'muted'}>{f.state} · {npcs[id].taken} wounds</span>
        <span className="row tight"><button onClick={() => onShow(id)}>Show</button><button onClick={() => run(act.placeFoe(id, npcs[id], 'hidden'))}>Hide</button><button onClick={() => run(act.placeFoe(id, npcs[id], 'out'))}>Remove</button></span></div>)}
      {hidden.length > 0 && <h3>Hidden from players</h3>}
      {hidden.map((id) => <div key={id} className="row wrap item foe-row"><b>{npcs[id].name}</b><NameBox label="Reveal as" name={npcs[id].name} button="Reveal" always onSave={(v) => run(act.placeFoe(id, npcs[id], 'shown', v))} /><span className="row tight"><button onClick={() => onShow(id)}>Show</button><button onClick={() => run(act.placeFoe(id, npcs[id], 'out'))}>Remove</button></span></div>)}
      <label className="row">Bring in <select value="" onChange={(e) => { const id = e.target.value; if (id) { if (isHurt(npcs[id])) setAsking(id); else bringIn(id) } }}><option value="">Add someone, hidden at first…</option>
        {groupsOf(rest).map(([g, l]) => <optgroup key={g} label={g}>{l.map(([id, n]) => <option key={id} value={id}>{n.name}{isHidden(n) ? '' : ' (known)'}</option>)}</optgroup>)}</select></label>
      {asking && npcs[asking] && <HealFirst ids={[asking]} npcs={npcs} go="bring them in" onGo={(heal) => bringIn(asking, heal.length > 0)} onClose={() => setAsking('')} />}
    </section>
  )
}

// What players will call this enemy. Set it before revealing someone whose name is a secret.
function NameBox({ label, name, button, always, onSave }: { label: string; name: string; button: string; always?: boolean; onSave: (name: string) => void }) {
  const [text, setText] = useState(name)
  const ready = !!text.trim() && (always || text.trim() !== name)
  return <span className="row tight"><label><span className="muted small">{label}</span> <input maxLength={100} value={text} onChange={(e) => setText(e.target.value)} /></label>{(always || ready) && <button className="primary" disabled={!ready} onClick={() => onSave(text.trim())}>{button}</button>}</span>
}

// Everyone without a place in the order yet: enemies in view, and whoever the players run.
function Waiting({ enc, members, email, bios, npcs, run }: { enc: Encounter; members: Record<string, Member>; email: string; bios: Record<string, Bio>; npcs: Record<string, Npc>; run: Run }) {
  const sheets = useSheets(true, email) ?? {}
  const rollIt = useRoll()
  const { skills } = useSkills()
  const foes = Object.entries(enc.foes).filter(([id, f]) => npcs[id] && !f.init)
  const [bench, setBench] = useBench(enc.id)
  const players = Object.entries(members).filter(([, m]) => m.role === 'player' && !enc.init[m.name]).map(([e, m]) => ({ e, m, all: actorsOf(Object.fromEntries(Object.entries(sheets).filter(([, s]) => s.owner === e)), bios, Object.fromEntries(Object.entries(npcs).filter(([, n]) => n.player === e))) }))
  const missing = players.map((p) => ({ ...p, toRoll: p.all.filter((a) => !enc.init[a.key] && !bench.includes(a.key)) })).filter((p) => p.toRoll.length || !p.all.length)
  const out = players.flatMap((p) => p.all)
  if (!missing.length && !foes.length && !out.some((a) => bench.includes(a.key))) return null
  const roll = (skill: 'COOL' | 'VIGIL', label: string) => foes.forEach(([id, f]) =>
    rollIt(f.name, `Initiative (${label})`, npcDice(npcs[id], skill, skills!), undefined, undefined, undefined, (r) => run(act.foeInitiative(id, { s: Math.max(0, r.success), a: r.advantage }))))
  return (
    <section className="panel"><h2>Still to roll</h2>
      {foes.length > 0 && <div className="row wrap item"><b>{foes.length === 1 ? foes[0][1].name : `${foes.length} enemies`}</b>
        <span className="row tight"><button className="primary" disabled={!skills} onClick={() => roll('COOL', 'Cool')}>Cool</button><button className="primary" disabled={!skills} onClick={() => roll('VIGIL', 'Vigilance')}>Vigilance</button></span></div>}
      {missing.map(({ e, m, toRoll }) => <div key={e} className="row wrap item"><b>{m.name}</b>
        <Initiative actors={toRoll} sheets={sheets} lent={npcs} run={run} onLeaveOut={(k) => setBench(k, true)} /></div>)}
      <LeftOut actors={out} bench={bench} setBench={setBench} />
      {missing.length > 0 && <p className="muted small">Each player has these buttons too. Not here only clears them from your own list.</p>}</section>
  )
}

function Hits({ run }: { run: Run }) {
  const [list, setList] = useState<(act.Applied & { id: string })[]>([])
  const q = useMemo(() => query(collection(db, at('gm/hits/list')), orderBy('at', 'desc'), limit(15)), [])
  useEffect(() => onSnapshot(q, (s) => setList(s.docs.map((d) => ({ ...(d.data() as act.Applied), id: d.id }))), () => setList([])), [q])
  return (
    <section className="panel"><h2>Hits this fight</h2>
      {list.length === 0 && <p className="muted">Hits land by themselves while your app is open. Each one shows here with an Undo.</p>}
      {list.map((h) => <div key={h.id} className="row item"><span>{h.text}</span><button onClick={() => run(act.undoHit(h.id))}>Undo</button></div>)}
    </section>
  )
}
