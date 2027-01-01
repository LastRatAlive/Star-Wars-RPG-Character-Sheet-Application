import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { at } from './campaign'
import { CharacterTurn } from './CharacterSheet'
import { BottomSheet } from './BottomSheet'
import { Parts } from './Fold'
import { usePhone } from './usePhone'
import * as act from './encounterActions'
import { actorsOf, npcId } from './actors'
import * as scenes from './sceneActions'
import { useScenes } from './scenesContext'
import { inOrder, type Scene, sceneIn } from './rules/scenes'
import type { ShipRound } from './rules/shipRound'
import { startShip } from './shipRoundActions'
import { PrepareShips, StartBattle } from './ShipScene'
import { Face, type Go, Initiative, InScene, PersonLink, type Run } from './Encounter'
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

interface People { isGM: boolean; who: string; email: string; npcs: Record<string, Npc>; bios: Record<string, Bio>; members: Record<string, Member>; focus: Focus | null; onShow: Go; onFull: Go }
// A ship battle takes place in one scene, and there's only ever one at a time. `at` is 'ship' when it isn't in any scene.
interface Battle { at: string; round: ShipRound | null; page: (people: ReactNode) => ReactNode }

// Every scene, one at a time. The GM sets up who's where; players watch any scene in play and act in
// the ones they're in. A fight takes over its own scene's page.
export function ScenesPage({ open, setOpen, battle, ...p }: People & { battle: Battle | null; open: string; setOpen: (id: string) => void }) {
  const { live, all, fights } = useScenes()
  const [error, setError] = useState(''), [naming, setNaming] = useState(false)
  const run: Run = (x) => { setError(''); x.catch((e) => setError(e.message ?? String(e))) }
  const list = inOrder<{ name: string; order: number }>({ ...(all?.list ?? live.list), ...(battle?.at === 'ship' && { ship: { name: 'Ship battle', order: 1e9 } }) }), scene = (all?.list ?? live.list)[open], enc = fights[open]
  const add = (name: string) => run(scenes.newScene(name, Object.keys(p.bios)).then((id) => { setNaming(false); setOpen(id) }))
  return (
    <div className="sheet npcs combat">
      {error && <div className="panel error-bar">{error}</div>}
      <nav className="scene-tabs" aria-label="Scenes">
        {list.map(([id, x]) => { const on = id === live.on, ship = id === battle?.at ? battle.round : null, ready = id in live.list || !!ship, fight = fights[id] ?? ship, waiting = p.isGM && fight && waitsForGm(fight); return (
          <button key={id} className={`${id === open ? 'active' : ''} ${ready ? '' : 'later'}`} aria-current={id === open ? 'true' : undefined} onClick={() => setOpen(id)}>{x.name}
            <small>{[on && 'On the table', fight ? `${ship ? 'Ship round' : 'Round'} ${fight.round}` : ready ? !on && 'In play' : 'Not in play', waiting && 'waiting for you'].filter(Boolean).join(' · ')}</small></button>) })}
        {p.isGM && <button onClick={() => setNaming(!naming)} aria-expanded={naming}>+ New scene</button>}
      </nav>
      {naming && <section className="panel"><h2>New scene</h2><NameForm button="Add" onSave={add} onCancel={() => setNaming(false)} /><p className="muted small">The whole party starts in it.</p></section>}
      {open === 'ship' && battle?.at === 'ship' ? battle.page(null) : !scene ? !naming && <section className="panel"><p className="muted">{p.isGM ? 'No scenes yet. A scene is a name and who is in it. Set them up before a session, then put each on the table when you get to it.' : 'No scene right now.'}</p></section>
        : p.isGM ? <GmScene key={open} id={open} enc={enc} battle={battle} run={run} {...p} /> : <PlayerScene key={open} id={open} enc={enc} battle={battle} run={run} {...p} />}
    </div>
  )
}
const waitsForGm = (e: Encounter | ShipRound) => { const now = currentSlot(e); return now ? now.side === 'foe' : true }

const WARNING = 'Players will see this name once the scene is in play.'
function NameForm({ name = '', button, onSave, onCancel }: { name?: string; button: string; onSave: (name: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(name)
  return <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSave(text.trim()) }}>
    <div className="row wrap"><input className="grow" autoFocus maxLength={80} aria-label="Scene name" placeholder="Such as Dinner, or Landing pad" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="primary" disabled={!text.trim()}>{button}</button><button type="button" onClick={onCancel}>Cancel</button></div>
    <p className="warn-text small">{WARNING}</p></form>
}

function GmScene({ id, enc, battle, run, ...p }: People & { id: string; battle: Battle | null; enc: Encounter | undefined; run: Run }) {
  const { all, live } = useScenes(), scene = all!.list[id], on = live.on === id, phone = usePhone()
  const [naming, setNaming] = useState(false), [starting, setStarting] = useState(false), [sure, setSure] = useState(false)
  const cast = Object.keys(scene.cast), foes = cast.flatMap((k) => { const n = k.startsWith('npc:') && p.npcs[k.slice(4)]; return n && !n.player ? [k.slice(4)] : [] })
  const start = (fighting: string[], heal: string[]) => run(act.startEncounter(p.who, id, p.npcs, Object.fromEntries(fighting.map((x) => [x, scene.cast[`npc:${x}`].name])), heal))
  const ship = !!battle?.round && battle.at === id, [sailing, setSailing] = useState(false), calm = scene.live && !enc && !ship
  const first = inOrder(all!.list)[0]?.[0] === id
  const head = <section className="panel">
    <h2>{scene.name}{on ? <span className="ok-text on-table">On the table</span> : <button className="primary" onClick={() => run(scenes.putOnTable(id))}>Put on the table</button>}</h2>
    {naming ? <NameForm name={scene.name} button="Save" onSave={(n) => { setNaming(false); run(scenes.renameScene(id, n)) }} onCancel={() => setNaming(false)} />
      : <div className="row wrap">
          {calm && <button className="primary" onClick={() => (foes.length ? setStarting(true) : start([], []))}>Start fight</button>}
          {calm && battle && !battle.round && <button onClick={() => (Object.keys(scene.ships ?? {}).length ? setSailing(true) : run(startShip(p.who, id)))}>Start ship battle</button>}
          <button onClick={() => setNaming(true)}>Rename</button>
          {!first && <button onClick={() => run(scenes.moveUp(id))}>Move earlier</button>}
          {calm && <button title="Players stop seeing it. You can use it again." onClick={() => run(scenes.finishScene(id))}>Finish scene</button>}
          {!scene.live && (sure ? <><button className="danger" onClick={() => run(scenes.deleteScene(id))}>Delete for good</button><button onClick={() => setSure(false)}>Keep</button></> : <button onClick={() => setSure(true)}>Delete</button>)}</div>}
    <p className="muted small">{!scene.live ? "Players can't see this scene until you put it on the table." : on ? 'Players see this scene first, and so does a connected Owlbear room.' : 'Players can see this scene, but the table is on another one.'}</p>
    {sailing && <StartBattle ships={scene.ships ?? {}} onGo={(f) => run(startShip(p.who, id, f))} onClose={() => setSailing(false)} />}
    {starting && <StartFight cast={scene.cast} ids={foes} npcs={p.npcs} onGo={start} onClose={() => setStarting(false)} />}
  </section>
  const people = <Cast id={id} enc={enc} npcs={p.npcs} bios={p.bios} run={run} onShow={p.onShow} onFull={p.onFull} />
  if (ship) return phone ? <>{battle.page(<>{people}{head}</>)}</> : <>{head}{battle.page(people)}</>
  if (!enc) return <>{head}{people}{battle && !battle.round && <PrepareShips id={id} ships={scene.ships ?? {}} run={run} />}</>
  const panel = <Acting enc={enc} run={run} {...p} />, waiting = <Waiting enc={enc} members={p.members} email={p.email} bios={p.bios} npcs={p.npcs} run={run} />
  const end = <section className="panel"><EndButton onEnd={() => run(act.endEncounter(p.who, enc.id))} /></section>
  return phone ? <Parts label="Fight" home={p.focus} parts={[
      ['Turn', <>{waiting}{panel}<Order enc={enc} isGM run={run} /></>], ['People', <>{people}{head}</>], ['Hits', <Hits fight={enc.id} run={run} />], ['Healing', <><CarePanel /><PoisonPanel />{end}</>]]} />
    : <><div className="sheet-cols"><div className="combat-side"><Order enc={enc} isGM run={run} />{waiting}</div>
        <div className="sheet-right">{panel}{people}<Hits fight={enc.id} run={run} />{head}<CarePanel /><PoisonPanel />{end}</div></div></>
}

function PlayerScene({ id, enc, battle, run, ...p }: People & { id: string; battle: Battle | null; enc: Encounter | undefined; run: Run }) {
  const { live } = useScenes(), sheets = useSheets(false, p.email), cast = live.list[id].cast
  const mine = actorsOf(sheets ?? {}, p.bios, p.npcs).filter((a) => a.key in cast)
  const note = sheets && mine.length === 0 && <p className="muted small">Nobody you play is in this scene, so you can only watch.</p>
  const here = Object.entries(cast).flatMap(([k, name]): { k: string; name: string; npc?: string }[] => { const x = fromKey(k); return !x ? [] : x.kind === 'npc' ? [{ k, name, npc: x.id }] : p.bios[x.id] ? [{ k, name: p.bios[x.id].name, npc: undefined }] : [] }).sort((a, b) => a.name.localeCompare(b.name))
  const list = (some: typeof here) => some.map((x) => <div key={x.k} className="row item"><span className="row tight"><Face who={x.name} foe={x.npc} /><b><PersonLink who={x.name} foe={x.npc} /></b></span></div>)
  if (battle?.round && battle.at === id) return <>{battle.page(<section className="panel"><h2>Who's here</h2>{note}{here.length ? list(here) : <p className="muted">Nobody here.</p>}</section>)}</>
  if (!enc) return <section className="panel"><h2>{live.list[id].name}</h2>{note}{here.length ? list(here) : <p className="muted">Nobody here.</p>}</section>
  const others = here.filter((x) => x.npc && !enc.foes[x.npc] && !enc.allies?.[x.npc])
  return <div className="sheet-cols"><div className="combat-side"><Order enc={enc} isGM={false} run={run} /><Sighted enc={enc} />{others.length > 0 && <section className="panel"><h2>Also here</h2>{list(others)}</section>}</div>
    <div className="sheet-right">{mine.length > 0 ? <Acting enc={enc} run={run} {...p} /> : <section className="panel">{note}</section>}</div></div>
}

// Whoever is acting, ready to roll. Players always see someone they run.
function Acting({ enc, isGM, email, npcs, bios, focus, onShow, onFull, run }: People & { enc: Encounter; run: Run }) {
  const { sceneOf } = useScenes(), at = sceneIn(enc.id)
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
  const mine: Person[] = isGM ? [] : [...Object.keys(sheets).filter((id) => bios[id]).map((id): Person => ({ kind: 'character', id })), ...Object.keys(npcs).map((id): Person => ({ kind: 'npc', id }))].filter((x) => sceneOf(keyOf(x)) === at)
  const next = stillToAct(enc), rolled = mine.find((p) => next.some((x) => x.key === keyOf(p))) ?? mine.find((p) => enc.init[keyOf(p)]) ?? null
  const usual = isGM ? null : has(rolled) ?? mine[0] ?? null
  const p = picked ?? acting ?? usual
  const nameOf = (x: Person) => (x.kind === 'npc' ? npcs[x.id].name : bios[x.id].name)
  const same = (a: Person | null | undefined, b: Person | null | undefined) => !!a && !!b && a.kind === b.kind && a.id === b.id
  return (
    <div ref={top} className={`acting ${!isGM && now?.side === 'pc' && acting ? 'mine' : ''}`}>
      {mine.length > 1 && <div className="row wrap subtabs">{mine.map((x) => <button key={x.kind + x.id} className={same(x, p) ? 'active' : ''} onClick={() => onShow(x)}>{nameOf(x)}</button>)}</div>}
      {isGM && picked && !same(picked, acting) && now && <p className="muted small">Looking at {nameOf(picked)}. The next turn brings back whoever is acting.</p>}
      {p?.kind === 'npc' ? <InScene key={p.id} of={keyOf(p)}><Statblock id={p.id} n={npcs[p.id]} skills={skills} run={run} brief={{ isGM, onFull: () => onFull(p) }} /></InScene>
        : p ? <InScene key={p.id} of={keyOf(p)}><CharacterTurn id={p.id} name={bios[p.id].name} species={bios[p.id].species} sheet={sheets[p.id]} run={run} onFull={() => onFull(p)} /></InScene>
        : isGM && <section className="panel">
            {!now ? <p className="muted">{slots(enc).length ? 'Everyone has gone. Start the next round when you are ready.' : 'Roll initiative to begin. Whoever is up first opens here.'}</p>
              : <><h2>A player's turn</h2><p className="muted">Waiting for one of them to take it. You can also give it to someone:</p>
                <div className="row wrap">{next.map((x) => <button key={x.key} onClick={() => run(act.takeSlot(enc.id, now.id, x))}>{x.who}</button>)}</div></>}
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
          {isGM && s.done && <button onClick={() => run(s.side === 'pc' ? act.reopenSlot(enc.id, s.id) : act.foeDone(enc.id, s.id, false))}>Reopen</button>}
          {isGM && s.side === 'pc' && !s.done && <button title="Removes this player slot" onClick={() => run(act.dropInitiative(enc.id, s.id))}>Remove</button>}
        </li>
      ))}</ol>
    </section>
  )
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
  return sure ? <div className="row wrap"><span>Wounds and injuries stay, and so does the scene. The turn order and Undo list go.</span><button className="danger" onClick={onEnd}>End the fight</button><button onClick={() => setSure(false)}>Keep fighting</button></div>
    : <button onClick={() => setSure(true)}>End fight</button>
}

function groupsOf(list: [string, Npc][]): [string, [string, Npc][]][] {
  const out: Record<string, [string, Npc][]> = {}
  for (const e of list) (out[e[1].group || 'Other'] ??= []).push(e)
  return Object.entries(out).sort(([a], [b]) => a.localeCompare(b))
}
const hurtText = (n: Npc) => {
  const crits = (n.crits ?? []).filter((c) => !c.healed).length
  return [condition(n) === 'down' && 'down', `${n.taken} of ${maxWounds(n)} wounds`, n.strainTaken > 0 && `${n.strainTaken} of ${n.strain} strain`, crits > 0 && `${crits} critical ${crits === 1 ? 'injury' : 'injuries'}`].filter(Boolean).join(', ')
}
// Asked before anyone still hurt from an earlier fight joins a new one. Everyone starts ticked.
function HealFirst({ ids, npcs, go, onGo, onClose }: { ids: string[]; npcs: Record<string, Npc>; go: string; onGo: (heal: string[]) => void; onClose: () => void }) {
  const [keep, setKeep] = useState<string[]>([])
  const heal = ids.filter((id) => !keep.includes(id))
  return (
    <BottomSheet title="Heal them first?" onClose={onClose} footer={<button className="primary" onClick={() => { onClose(); onGo(heal) }}>{heal.length ? `Heal ${heal.length === 1 ? npcs[heal[0]].name : heal.length} and ${go}` : `Leave them hurt and ${go}`}</button>}>
      <p className="muted">{ids.length === 1 ? 'This NPC is' : 'These NPCs are'} still hurt from before. Healing clears wounds, strain and critical injuries. Untick anyone who should stay hurt.</p>
      {ids.map((id) => { const n = npcs[id]; return (
        <label key={id} className="row item heal-first"><span><input type="checkbox" checked={!keep.includes(id)} onChange={(e) => setKeep(e.target.checked ? keep.filter((x) => x !== id) : [...keep, id])} /> {n.name}</span>
          <small className={condition(n) === 'down' ? 'bad-text' : 'muted'}>{hurtText(n)}</small></label>) })}
    </BottomSheet>
  )
}

// Who fights, and who to patch up first. Those in view are ticked; anyone hiding joins once revealed.
function StartFight({ cast, ids, npcs, onGo, onClose }: { cast: Scene['cast']; ids: string[]; npcs: Record<string, Npc>; onGo: (fighting: string[], heal: string[]) => void; onClose: () => void }) {
  const [out, setOut] = useState<string[]>([]), [keep, setKeep] = useState<string[]>([])
  const flip = (list: string[], set: (l: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const hidden = (id: string) => !!cast[`npc:${id}`].hidden, fighting = ids.filter((id) => !hidden(id) && !out.includes(id))
  const heal = ids.filter((id) => isHurt(npcs[id]) && !keep.includes(id) && !out.includes(id))
  return (
    <BottomSheet title="Start fight" onClose={onClose} footer={<button className="primary" onClick={() => { onClose(); onGo(fighting, heal) }}>{heal.length ? `Heal ${heal.length} and start` : 'Start'}</button>}>
      <p className="muted">Untick anyone who isn't fighting. They stay in the scene. Healing clears wounds, strain and critical injuries.</p>
      {[...ids].sort((a, b) => npcs[a].name.localeCompare(npcs[b].name)).map((id) => { const n = npcs[id]; return <div key={id} className="row wrap item heal-first">
        {hidden(id) ? <span>{n.name} <small className="muted inline">hidden, joins when revealed</small></span> : <label><input type="checkbox" checked={!out.includes(id)} onChange={() => flip(out, setOut, id)} /> {n.name}</label>}
        {isHurt(n) && !out.includes(id) && <label className="hurt-now"><small className={condition(n) === 'down' ? 'bad-text' : 'muted'}>{hurtText(n)}</small> <input type="checkbox" checked={!keep.includes(id)} onChange={() => flip(keep, setKeep, id)} /> Heal</label>}</div> })}
    </BottomSheet>
  )
}

// Everyone in the scene, and ways to bring people in or out.
function Cast({ id, enc, npcs, bios, run, onShow, onFull }: { id: string; enc: Encounter | undefined; npcs: Record<string, Npc>; bios: Record<string, Bio>; run: Run; onShow: Go; onFull: Go }) {
  const { all } = useScenes(), scene = all!.list[id], list = all!.list
  const [asking, setAsking] = useState('')
  const elsewhere = (key: string) => (scene.live ? Object.entries(list).find(([x, s]) => x !== id && s.live && key in s.cast)?.[1].name : undefined)
  const party = [...Object.entries(bios).map(([x, b]) => ({ key: `character:${x}`, name: b.name, npc: undefined as Npc | undefined })), ...Object.entries(npcs).filter(([, n]) => n.player).map(([x, n]) => ({ key: `npc:${x}`, name: n.name, npc: n }))].sort((a, b) => a.name.localeCompare(b.name))
  const missing = party.filter((a) => !(a.key in scene.cast) && !a.npc).map((a) => a.key)
  const here = Object.entries(scene.cast).flatMap(([k, x]) => { const n = k.startsWith('npc:') ? npcs[k.slice(4)] : undefined; return n && !n.player ? [{ id: k.slice(4), n, x }] : [] }).sort((a, b) => a.n.name.localeCompare(b.n.name))
  const rest = Object.entries(npcs).filter(([x, n]) => !(`npc:${x}` in scene.cast) && !n.player).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const put = (x: string, where: scenes.Where, name = scene.cast[`npc:${x}`]?.name ?? npcs[x].name, heal = false) => run(scenes.place(id, [`npc:${x}`], where, npcs[x], name, heal))
  // Before players can see the scene, newcomers can be in view. After that they start out hidden.
  const bringIn = (x: string, heal = false) => put(x, scene.live ? 'hidden' : 'shown', npcs[x].name, heal)
  const look = (x: string) => <button onClick={() => (enc ? onShow : onFull)({ kind: 'npc', id: x })}>Show</button>
  const shown = here.filter((h) => !h.x.hidden), hidden = here.filter((h) => h.x.hidden)
  return (
    <section className="panel">
      <h2>Who's here</h2>
      <div className="targets party-chips">{party.map((a) => { const on = a.key in scene.cast, other = !on && elsewhere(a.key); return (
        <button key={a.key} aria-pressed={on} onClick={() => run(scenes.place(id, [a.key], on ? 'out' : 'shown', a.npc))}>{on && '✓ '}{a.name}{other && <small>in {other}</small>}</button>) })}
        {missing.length > 1 && <button onClick={() => run(scenes.place(id, missing, 'shown'))}>Bring the whole party</button>}</div>
      {shown.length > 0 && <h3>In view</h3>}
      {shown.map(({ id: x, x: p, n }) => <div key={x} className="row wrap item foe-row">
        <NameBox key={p.name} label="Players see" name={p.name} button="Rename" onSave={(v) => run(scenes.callThem(id, x, v))} />
        <span className={condition(n) === 'down' ? 'bad-text' : 'muted'}>{p.name !== n.name && `${n.name} · `}{enc && !enc.foes[x] ? 'not fighting' : condition(n)}{n.taken > 0 && ` · ${n.taken} wounds`}</span>
        <span className="row tight">{enc && !enc.foes[x] && <button onClick={() => put(x, 'shown')}>Join the fight</button>}{look(x)}<button onClick={() => put(x, 'hidden')}>Hide</button><button onClick={() => put(x, 'out')}>Remove</button></span></div>)}
      {hidden.length > 0 && <h3>Hidden: players don't know they're here</h3>}
      {hidden.map(({ id: x, x: p, n }) => <div key={x} className="row wrap item foe-row"><b>{n.name}</b><NameBox label="Reveal as" name={p.name} button="Reveal" always onSave={(v) => put(x, 'shown', v)} /><span className="row tight">{look(x)}<button onClick={() => put(x, 'out')}>Remove</button></span></div>)}
      <label className="row">Bring in <select value="" onChange={(e) => { const x = e.target.value; if (x) { if (enc && isHurt(npcs[x])) setAsking(x); else bringIn(x) } }}><option value="">{scene.live ? 'Add an NPC, hidden at first…' : 'Add an NPC…'}</option>
        {groupsOf(rest).map(([g, l]) => <optgroup key={g} label={g}>{l.map(([x, n]) => <option key={x} value={x}>{n.name}{isHidden(n) ? '' : ' (known)'}{elsewhere(`npc:${x}`) && ` (in ${elsewhere(`npc:${x}`)})`}</option>)}</optgroup>)}</select></label>
      {!scene.live && shown.length > 0 && <p className="muted small">Players will see these names once the scene is in play. Press Hide for anyone who should stay a surprise.</p>}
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

// Everyone in the scene without a place in the order yet: enemies in view, and whoever the players run.
function Waiting({ enc, members, email, bios, npcs, run }: { enc: Encounter; members: Record<string, Member>; email: string; bios: Record<string, Bio>; npcs: Record<string, Npc>; run: Run }) {
  const sheets = useSheets(true, email) ?? {}, { sceneOf } = useScenes(), at = sceneIn(enc.id)
  const rollIt = useRoll()
  const { skills } = useSkills()
  const foes = Object.entries(enc.foes).filter(([id, f]) => npcs[id] && !f.init)
  const missing = Object.entries(members).filter(([, m]) => m.role === 'player').map(([e, m]) => ({ e, m, toRoll: actorsOf(Object.fromEntries(Object.entries(sheets).filter(([, s]) => s.owner === e)), bios, Object.fromEntries(Object.entries(npcs).filter(([, n]) => n.player === e))).filter((a) => sceneOf(a.key) === at && !enc.init[a.key]) })).filter((p) => p.toRoll.length)
  if (!missing.length && !foes.length) return null
  const roll = (skill: 'COOL' | 'VIGIL', label: string) => foes.forEach(([id, f]) =>
    rollIt(f.name, `Initiative (${label})`, npcDice(npcs[id], skill, skills!), undefined, undefined, undefined, (r) => run(act.foeInitiative(enc.id, id, { s: Math.max(0, r.success), a: r.advantage }))))
  return (
    <section className="panel"><h2>Still to roll</h2>
      {foes.length > 0 && <div className="row wrap item"><b>{foes.length === 1 ? foes[0][1].name : `${foes.length} enemies`}</b>
        <span className="row tight"><button className="primary" disabled={!skills} onClick={() => roll('COOL', 'Cool')}>Cool</button><button className="primary" disabled={!skills} onClick={() => roll('VIGIL', 'Vigilance')}>Vigilance</button></span></div>}
      {missing.map(({ e, m, toRoll }) => <div key={e} className="row wrap item"><b>{m.name}</b>
        <Initiative actors={toRoll} sheets={sheets} lent={npcs} run={run} save={(...a) => act.playerInitiative(enc.id, ...a)} onLeaveOut={(k) => run(scenes.place(at, [k], 'out'))} /></div>)}
      {missing.length > 0 && <p className="muted small">Each player has these buttons too. Not here takes them out of the scene.</p>}</section>
  )
}

function Hits({ fight, run }: { fight: string; run: Run }) {
  const [list, setList] = useState<(act.Applied & { id: string })[]>([])
  const q = useMemo(() => query(collection(db, at('gm/hits/list')), orderBy('at', 'desc'), limit(40)), [])
  useEffect(() => onSnapshot(q, (s) => setList(s.docs.map((d) => ({ ...(d.data() as act.Applied), id: d.id })).filter((h) => h.encounter === fight).slice(0, 15)), () => setList([])), [q, fight])
  return (
    <section className="panel"><h2>Hits this fight</h2>
      {list.length === 0 && <p className="muted">Hits land by themselves while your app is open. Each one shows here with an Undo.</p>}
      {list.map((h) => <div key={h.id} className="row item"><span>{h.text}</span><button onClick={() => run(act.undoHit(h.id))}>Undo</button></div>)}
    </section>
  )
}
