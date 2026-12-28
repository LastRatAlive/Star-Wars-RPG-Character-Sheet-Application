import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect, useMemo, useRef, useState } from 'react'
import { at } from './campaign'
import { CharacterTurn } from './CharacterSheet'
import { useDoc } from './data'
import * as act from './encounterActions'
import { Face, type Go, Initiative, PersonLink, type Run } from './Encounter'
import { db } from './firebase'
import type { Bio, Member } from './model'
import { Statblock } from './Npcs'
import { useRoll } from './Rolls'
import { CarePanel } from './Treat'
import { condition, currentSlot, type Encounter, type Person, personFor, slots, turnKey } from './rules/encounter'
import { isHidden, type Npc, npcDice } from './rules/npc'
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
  return (
    <div className="sheet npcs combat">
      {error && <div className="panel error-bar">{error}</div>}
      {!enc ? isGM && <Setup npcs={npcs} onStart={(shown, hidden) => run(act.startEncounter(who, npcs, shown, hidden))} />
        : <div className="sheet-cols">
            <div className="combat-side"><Order enc={enc} isGM={isGM} run={run} />
              {isGM ? <Waiting enc={enc} members={members} email={email} bios={bios} npcs={npcs} run={run} /> : <Sighted enc={enc} />}</div>
            <div className="sheet-right">{panel}
              {isGM && <><Foes enc={enc} npcs={npcs} run={run} onShow={(id) => onShow({ kind: 'npc', id })} /><Hits run={run} /><CarePanel />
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
  const rollIt = useRoll()
  const top = useRef<HTMLDivElement>(null)
  const now = currentSlot(enc)
  const has = (p: Person | null) => (p && (p.kind === 'npc' ? npcs[p.id] : sheets?.[p.id] && bios[p.id]) ? p : null)
  const picked = focus?.turn === turnKey(enc) ? has(focus.person) : null
  // A name picked from further down the page brings the panel into view.
  useEffect(() => { if (picked && top.current && (top.current.getBoundingClientRect().top < 0 || top.current.getBoundingClientRect().top > innerHeight * 0.6)) top.current.scrollIntoView({ block: 'start' }) }, [focus]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!sheets || !skills) return <section className="panel"><p className="muted">Loading…</p></section>

  const acting = now && has(now.side === 'foe' ? { kind: 'npc', id: now.id } : now.who ? personFor(now.who, bios, npcs) : null)
  const mine: Person[] = isGM ? [] : [...Object.keys(sheets).filter((id) => bios[id]).map((id): Person => ({ kind: 'character', id })), ...Object.keys(npcs).map((id): Person => ({ kind: 'npc', id }))]
  const rolled = enc.init[who]?.who
  const usual = isGM ? null : has(rolled ? personFor(rolled, bios, npcs) : null) ?? mine[0] ?? null
  const p = picked ?? acting ?? usual
  const nameOf = (x: Person) => (x.kind === 'npc' ? npcs[x.id].name : bios[x.id].name)
  const same = (a: Person | null | undefined, b: Person | null | undefined) => !!a && !!b && a.kind === b.kind && a.id === b.id
  const waiting = Object.values(enc.init).map((i) => i.who).filter((w) => !Object.values(enc.turns).some((t) => t.who === w))
  return (
    <div ref={top} className={`acting ${!isGM && now?.side === 'pc' && acting ? 'mine' : ''}`}>
      {mine.length > 1 && <div className="row wrap subtabs">{mine.map((x) => <button key={x.kind + x.id} className={same(x, p) ? 'active' : ''} onClick={() => onShow(x)}>{nameOf(x)}</button>)}</div>}
      {isGM && picked && !same(picked, acting) && now && <p className="muted small">Looking at {nameOf(picked)}. The next turn brings back whoever is acting.</p>}
      {p?.kind === 'npc' ? <Statblock key={p.id} id={p.id} n={npcs[p.id]} skills={skills} rollIt={rollIt} run={run} brief={{ isGM, onFull: () => onFull(p) }} />
        : p ? <CharacterTurn key={p.id} id={p.id} name={bios[p.id].name} species={bios[p.id].species} sheet={sheets[p.id]} run={run} onFull={() => onFull(p)} />
        : isGM && <section className="panel">
            {!now ? <p className="muted">{slots(enc).length ? 'Everyone has gone. Start the next round when you are ready.' : 'Roll initiative to begin. Whoever is up first opens here.'}</p>
              : <><h2>A player's turn</h2><p className="muted">Waiting for one of them to take it. You can also give it to someone:</p>
                <div className="row wrap">{waiting.map((w) => <button key={w} onClick={() => run(act.takeSlot(now.id, w))}>{w}</button>)}</div></>}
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
          {(s.side === 'foe' || s.who) && <Face who={s.side === 'foe' ? s.name : s.who} foe={s.side === 'foe' ? s.id : undefined} />}
          <b>{s.side === 'foe' ? <PersonLink who={s.name} foe={s.id} /> : s.who ? <PersonLink who={s.who} /> : 'Any player'}</b>
          <small className="muted">{s.side === 'pc' && <><PersonLink who={s.name} />'s roll · </>}{s.score.s} success, {s.score.a} advantage{s.skip ? ' · down' : s.done ? ' · done' : ''}</small>
          {isGM && s.done && <button onClick={() => run(s.side === 'pc' ? act.reopenSlot(s.id) : act.foeDone(s.id, false))}>Reopen</button>}
          {isGM && s.side === 'pc' && !s.done && <button title="Removes this player slot" onClick={() => run(act.dropInitiative(s.id))}>Remove</button>}
        </li>
      ))}</ol>
    </section>
  )
}

// What players know about the other side.
function Sighted({ enc }: { enc: Encounter }) {
  return (
    <section className="panel"><h2>Enemies</h2>{Object.keys(enc.foes).length === 0 && <p className="muted">None in sight.</p>}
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

function Setup({ npcs, onStart }: { npcs: Record<string, Npc>; onStart: (shown: string[], hidden: string[]) => void }) {
  const [place, setPlace] = useState<Record<string, 'shown' | 'hidden' | 'out'>>({})
  const [filter, setFilter] = useState('')
  const free = Object.entries(npcs).filter(([, n]) => !n.player && `${n.name} ${n.role} ${n.group}`.toLowerCase().includes(filter.toLowerCase())).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const at = (p: string) => Object.keys(place).filter((id) => place[id] === p && npcs[id])
  return (
    <section className="panel">
      <h2>Start an encounter <button className="primary" disabled={!at('shown').length && !at('hidden').length} onClick={() => onStart(at('shown'), at('hidden'))}>Start with {at('shown').length + at('hidden').length} NPCs</button></h2>
      <p className="muted">Pick who the players are up against. Players see the names of those in the fight, and how hurt they look. Hidden ones stay secret until you reveal them, under any name you like. NPCs you've lent to players fight on their side, so they aren't listed.</p>
      <input className="wide-input" placeholder="Search name, role or group" value={filter} onChange={(e) => setFilter(e.target.value)} />
      {groupsOf(free).map(([g, list]) => <div key={g}><h3>{g}</h3>{list.map(([id, n]) => (
        <label key={id} className="row item"><span>{n.name} <small className="muted inline">{condition(n)}</small></span>
          <select value={place[id] ?? 'out'} onChange={(e) => setPlace({ ...place, [id]: e.target.value as 'shown' })}>{PLACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>))}</div>)}
    </section>
  )
}

function Foes({ enc, npcs, run, onShow }: { enc: Encounter; npcs: Record<string, Npc>; run: Run; onShow: (id: string) => void }) {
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
      <label className="row">Bring in <select value="" onChange={(e) => e.target.value && run(act.placeFoe(e.target.value, npcs[e.target.value], 'hidden'))}><option value="">Add someone, hidden at first…</option>
        {groupsOf(rest).map(([g, l]) => <optgroup key={g} label={g}>{l.map(([id, n]) => <option key={id} value={id}>{n.name}{isHidden(n) ? '' : ' (known)'}</option>)}</optgroup>)}</select></label>
    </section>
  )
}

// What players will call this enemy. Set it before revealing someone whose name is a secret.
function NameBox({ label, name, button, always, onSave }: { label: string; name: string; button: string; always?: boolean; onSave: (name: string) => void }) {
  const [text, setText] = useState(name)
  const ready = !!text.trim() && (always || text.trim() !== name)
  return <span className="row tight"><label><span className="muted small">{label}</span> <input maxLength={100} value={text} onChange={(e) => setText(e.target.value)} /></label>{(always || ready) && <button className="primary" disabled={!ready} onClick={() => onSave(text.trim())}>{button}</button>}</span>
}

// Everyone without a place in the order yet: enemies in view, and players the GM can roll for.
function Waiting({ enc, members, email, bios, npcs, run }: { enc: Encounter; members: Record<string, Member>; email: string; bios: Record<string, Bio>; npcs: Record<string, Npc>; run: Run }) {
  const sheets = useSheets(true, email) ?? {}
  const rollIt = useRoll()
  const { skills } = useSkills()
  const foes = Object.entries(enc.foes).filter(([id, f]) => npcs[id] && !f.init)
  const missing = Object.entries(members).filter(([, m]) => m.role === 'player' && !enc.init[m.name])
  if (!missing.length && !foes.length) return null
  const roll = (skill: 'COOL' | 'VIGIL', label: string) => foes.forEach(([id, f]) =>
    rollIt(f.name, `Initiative (${label})`, npcDice(npcs[id], skill, skills!), undefined, undefined, undefined, (r) => run(act.foeInitiative(id, { s: Math.max(0, r.success), a: r.advantage }))))
  return (
    <section className="panel"><h2>Still to roll</h2>
      {foes.length > 0 && <div className="row wrap item"><b>{foes.length === 1 ? foes[0][1].name : `${foes.length} enemies`}</b>
        <span className="row tight"><button className="primary" disabled={!skills} onClick={() => roll('COOL', 'Cool')}>Cool</button><button className="primary" disabled={!skills} onClick={() => roll('VIGIL', 'Vigilance')}>Vigilance</button></span></div>}
      {missing.map(([e, m]) => <div key={e} className="row wrap item"><b>{m.name}</b>
        <Initiative player={m.name} sheets={Object.fromEntries(Object.entries(sheets).filter(([, s]) => s.owner === e))} bios={bios} lent={Object.fromEntries(Object.entries(npcs).filter(([, n]) => n.player === e))} run={run} /></div>)}
      {missing.length > 0 && <p className="muted small">Each player has these buttons too. Leave out anyone who isn't in the scene.</p>}</section>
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
