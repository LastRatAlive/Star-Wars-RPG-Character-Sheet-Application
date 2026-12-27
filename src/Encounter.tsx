import { collection, onSnapshot, orderBy, query, limit } from 'firebase/firestore'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { at } from './campaign'
import { useDoc } from './data'
import * as act from './encounterActions'
import { db } from './firebase'
import type { Bio, Member, NpcCard } from './model'
import { DicePool, useRoll } from './Rolls'
import { type Sheet, skillDice, type Weapon } from './rules/character'
import { d100 } from './rules/crits'
import { against, type Band, bandsFor, condition, critTriggers, currentSlot, type Encounter, foeFrom, type Foe, type Hit, isClose, pastRange, type Person, personFor, qualities, slots } from './rules/encounter'
import { isHidden, type Npc, npcDice } from './rules/npc'
import { describe, type Die, type RollResult } from './rules/roller'
import { weaponSound } from './rules/sounds'
import { loadCrits, useGameData, useSheets, useSkills } from './useCharacters'

type Run = (p: Promise<unknown>) => void
export interface AttackSpec {
  who: string; weapon: Weapon; dice: Die[]; damage?: number
  lethal?: number // ranks of Lethal Blows
  at: 'foe' | 'pc'
  hidden?: boolean // the attacker is an NPC the players haven't seen
}
// Opens a sheet or statblock on its own page.
type Go = (p: Person) => void
const EncounterContext = createContext<{ enc: Encounter | null; attack: (a: AttackSpec) => void }>({ enc: null, attack: () => {} })
const PeopleContext = createContext<{ isGM: boolean; email: string; npcs: Record<string, Npc>; bios: Record<string, Bio>; cards: Record<string, NpcCard>; go: Go; peek: (p: Person) => void }>({ isGM: false, email: '', npcs: {}, bios: {}, cards: {}, go: () => {}, peek: () => {} })
export const useEncounter = () => useContext(EncounterContext)

// Holds the fight in progress for every page. Attacks made while one is on ask for a target.
export function EncounterProvider({ enc, isGM, player, email, npcs, bios, cards, go, children }: {
  enc: Encounter | null; isGM: boolean; player: string; email: string; npcs: Record<string, Npc> | undefined; bios: Record<string, Bio>; cards: Record<string, NpcCard>; go: Go; children: ReactNode
}) {
  const rollIt = useRoll()
  const [spec, setSpec] = useState<AttackSpec | null>(null)
  const [peek, setPeek] = useState<Person | null>(null)
  const plain = (a: AttackSpec) => rollIt(a.who, a.weapon.name, a.dice, a.damage, weaponSound(a.weapon), a.hidden)
  const targets = (a: AttackSpec) => (!enc ? [] : a.at === 'pc' ? Object.entries(bios).map(([id, b]) => ({ id, name: b.name, state: '' })) : Object.entries(enc.foes).filter(([, f]) => !f.down).map(([id, f]) => ({ id, name: f.name, state: f.state })))
    .sort((a, b) => a.name.localeCompare(b.name))
  const attack = (a: AttackSpec) => (targets(a).length ? setSpec(a) : plain(a))
  return (
    <EncounterContext.Provider value={{ enc, attack }}>
      <PeopleContext.Provider value={{ isGM, email, npcs: npcs ?? {}, bios, cards, go, peek: setPeek }}>{children}</PeopleContext.Provider>
      {peek && <Peek bio={peek.kind === 'character' ? bios[peek.id] : undefined} card={peek.kind === 'npc' ? cards[peek.id] : undefined} onClose={() => setPeek(null)} />}
      {isGM && enc && npcs && <HitEngine enc={enc} npcs={npcs} />}
      {enc && spec && <AttackDialog enc={enc} spec={spec} targets={targets(spec)} player={player} email={email} onPlain={() => { plain(spec); setSpec(null) }} onClose={() => setSpec(null)} />}
    </EncounterContext.Provider>
  )
}

// A name in the turn order. The GM goes to the sheet or statblock. Players go to their own, and
// get the public card for anyone else; an enemy without one stays plain text.
function PersonLink({ who, foe, children }: { who: string; foe?: string; children?: ReactNode }) {
  const { isGM, email, npcs, bios, cards, go, peek } = useContext(PeopleContext)
  const mine = useSheets(false, email)
  const p: Person | null = foe ? { kind: 'npc', id: foe } : personFor(who, bios, npcs)
  const text = children ?? who
  if (!p) return <>{text}</>
  const own = p.kind === 'npc' ? !!npcs[p.id] : isGM || !!mine?.[p.id]
  // Someone revealed under another name mustn't lead to the card with their real one.
  if (!own && p.kind === 'npc' && cards[p.id]?.name !== who) return <>{text}</>
  return <button className="name-link" title={own ? `Open ${who}` : `About ${who}`} onClick={() => (own ? go(p) : peek(p))}>{text}</button>
}

function Peek({ bio, card, onClose }: { bio?: Bio; card?: NpcCard; onClose: () => void }) {
  const text = bio ? [bio.appearance, bio.background].filter(Boolean) : card?.blurb ? [card.blurb] : []
  return (
    <BottomSheet title={bio?.name ?? card?.name ?? ''} onClose={onClose}>
      <p className="muted">{bio ? [bio.rank, bio.species, bio.career, bio.specs.join(', ')].filter(Boolean).join(' · ') : card?.role}</p>
      {text.map((t, i) => <p key={i} className="pre">{t}</p>)}
      {text.length === 0 && <p className="muted">No bio yet.</p>}
    </BottomSheet>
  )
}

// The GM's app applies hits as they come in, whatever page is open, and keeps what players see
// about each enemy up to date.
function HitEngine({ enc, npcs }: { enc: Encounter; npcs: Record<string, Npc> }) {
  const [error, setError] = useState('')
  const busy = useRef(new Set<string>())
  useEffect(() => onSnapshot(collection(db, at('combatHits')), (s) => s.docChanges().forEach((c) => {
    const id = c.doc.id
    if (c.type === 'removed' || busy.current.has(id)) return
    busy.current.add(id)
    loadCrits().then((t) => act.applyHit(id, t?.injuries ?? null)).then(() => setError(''), (e) => { busy.current.delete(id); setError(e.message ?? String(e)) })
  }), (e) => setError(e.message)), [])
  useEffect(() => {
    for (const [id, was] of Object.entries(enc.foes)) {
      if (!npcs[id]) { act.dropFoe(id).catch(() => {}); continue }
      const now = foeFrom(npcs[id], was)
      if ((['state', 'down', 'melee', 'ranged', 'adversary'] as (keyof Foe)[]).some((k) => now[k] !== was[k])) act.setFoe(id, now).catch(() => {})
    }
  }, [enc, npcs])
  return error ? <div className="gm-message" role="alert"><span className="bad-text">A hit couldn't be applied: {error}</span></div> : null
}

const NO_STATS = { melee: 0, ranged: 0, adversary: 0 }

function AttackDialog({ enc, spec, targets, player, email, onPlain, onClose }: {
  enc: Encounter; spec: AttackSpec; targets: { id: string; name: string; state: string }[]; player: string; email: string; onPlain: () => void; onClose: () => void
}) {
  const w = spec.weapon, q = qualities(w.qualities), bands = bandsFor(w)
  const rollIt = useRoll()
  const [target, setTarget] = useState(targets.length === 1 ? targets[0].id : '')
  const [band, setBand] = useState<Band>(bands.find((b) => b === 'Short') ?? bands[0])
  const [boost, setBoost] = useState(0)
  const [setback, setSetback] = useState(0)
  const [stun, setStun] = useState(q.stunOnly)
  const [result, setResult] = useState<RollResult | null>(null)
  const [damage, setDamage] = useState(0)
  const [uses, setUses] = useState(1)
  const [sent, setSent] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [pc, setPc] = useState<{ id: string; melee: number; ranged: number; adversary: number } | null>(null)
  useEffect(() => {
    if (spec.at !== 'pc' || !target) return
    let live = true
    act.pcStatsById(target).then((s) => live && setPc({ id: target, melee: s.melee, ranged: s.ranged, adversary: 0 }), (e) => live && setError(e.message))
    return () => { live = false }
  }, [spec.at, target])
  // Keep the target's name on screen even if this hit takes it down.
  const [name, setName] = useState('')
  const stats = spec.at === 'pc' ? (pc?.id === target ? pc : null) : enc.foes[target] ?? NO_STATS
  const extra = [...against(w, band, stats ?? NO_STATS), ...Array<Die>(boost).fill('b'), ...Array<Die>(setback).fill('s')]
  const triggers = result ? critTriggers(result, w.crit) : 0
  const bonus = (q.vicious + (spec.lethal ?? 0) + (uses - 1)) * 10

  const go = () => {
    const targetName = targets.find((t) => t.id === target)?.name ?? ''
    setName(targetName)
    rollIt(spec.who, `${w.name} at ${targetName}`, [...spec.dice, ...extra], spec.damage, weaponSound(w), spec.hidden, (r) => { setResult(r); setDamage((spec.damage ?? 0) + Math.max(0, r.success)) })
  }
  const send = (crit: boolean) => {
    setError('')
    const hit: Hit = {
      encounter: enc.id, by: email, player, attacker: spec.hidden ? 'Someone' : spec.who, weapon: spec.hidden ? '' : w.name, kind: spec.at, target,
      damage: Math.max(0, Math.round(damage)), pierce: q.pierce, stun, crit: crit ? { roll: d100(), bonus } : null,
    }
    setSent('')
    act.sendHit(hit).then(setSent, (e) => { setSent(null); setError(e.message) })
  }
  const step = (label: string, n: number, set: (n: number) => void) => <span className="stepper"><i className={`die die-${label === 'Boost' ? 'b' : 's'}`} />{label} <button aria-label={`Less ${label}`} disabled={!n} onClick={() => set(n - 1)}>−</button><b>{n}</b><button aria-label={`More ${label}`} onClick={() => set(n + 1)}>+</button></span>
  return (
    <BottomSheet title={`${spec.who}: ${w.name}`} onClose={onClose}>
      {error && <p className="bad-text">{error}</p>}
      {!result ? <div className="attack">
        <h3>Target</h3>
        <div className="targets">{targets.map((t) => <button key={t.id} aria-pressed={target === t.id} onClick={() => setTarget(t.id)}>{t.name}{t.state && <small>{t.state}</small>}</button>)}</div>
        {!isClose(w.skill) && <><h3>Range</h3><div className="targets bands">{bands.map((b) => <button key={b} aria-pressed={band === b} onClick={() => setBand(b)}>{b}</button>)}</div>
          {pastRange(w, band) && <p className="warn-text">That's past this weapon's {w.range.toLowerCase()} range. Check with the GM.</p>}</>}
        <div className="row wrap">{step('Boost', boost, setBoost)}{step('Setback', setback, setSetback)}</div>
        {q.canStun && <label className="toggle"><input type="checkbox" checked={stun} onChange={(e) => setStun(e.target.checked)} /> Set to stun</label>}
        <p><DicePool dice={[...spec.dice, ...extra]} /></p>
        <p className="muted small">Difficulty and the target's defenses are already in. Dice you set in the tray join too.</p>
        <div className="row wrap"><button className="primary roll-now" disabled={!target || !stats} onClick={go}>{target ? 'Roll attack' : 'Pick a target'}</button><button onClick={onPlain}>Roll without a target</button></div>
      </div> : <div className="attack" role="status">
        <span className="big-result"><strong className={result.succeeded ? 'ok-text' : 'bad-text'}>{result.succeeded ? 'Hit' : 'Miss'}</strong><span>{describe(result)}</span></span>
        {result.succeeded && sent === null && <>
          <label className="row">Damage <input type="number" min={0} max={500} value={damage} onChange={(e) => setDamage(+e.target.value)} /> {stun ? 'stun' : ''}{q.pierce > 0 && ` · ignores ${q.pierce} soak`}</label>
          {triggers > 1 && <span className="stepper">Critical triggers to use <button aria-label="Fewer triggers" disabled={uses === 1} onClick={() => setUses(uses - 1)}>−</button><b>{uses} of {triggers}</b><button aria-label="More triggers" disabled={uses === triggers} onClick={() => setUses(uses + 1)}>+</button></span>}
          <div className="row wrap">
            {triggers > 0 && <button className="primary roll-now" onClick={() => send(true)}>Hit {name} and roll crit{bonus > 0 && ` (+${bonus})`}</button>}
            <button className={triggers ? '' : 'primary roll-now'} onClick={() => send(false)}>Hit {name}{triggers > 0 && ', no crit'}</button>
          </div></>}
        {sent !== null && <Reply id={sent} />}
        {result.succeeded && sent && q.again && <p><button onClick={() => { setSent(null); setUses(1) }}>Hit again (Linked or Auto-fire)</button></p>}
        <p><button onClick={onClose}>Done</button></p>
      </div>}
    </BottomSheet>
  )
}

// What the hit did, once the GM's app has worked it out.
function Reply({ id }: { id: string }) {
  const said = useDoc<{ who: string; what: string }>(at(`rolls/${id || '_'}`), !!id)
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 5000); return () => clearTimeout(t) }, [])
  if (said) return <p className="note"><b>{said.who}</b> {said.what}</p>
  return <p className="muted">{slow ? "Sent. It lands as soon as the GM's app is open." : 'Applying…'}</p>
}

// Rolls Cool or Vigilance for one player's slot, as any character or lent NPC they have.
function Initiative({ player, sheets, bios, lent, run }: { player: string; sheets: Record<string, Sheet>; bios: Record<string, Bio>; lent: Record<string, Npc>; run: Run }) {
  const rollIt = useRoll()
  const actors = [...Object.keys(sheets).map((id) => ({ id, npc: false, name: bios[id]?.name ?? 'Character' })), ...Object.entries(lent).map(([id, n]) => ({ id, npc: true, name: n.name }))]
  const [picked, setPicked] = useState('')
  const [busy, setBusy] = useState(false)
  const a = actors.find((x) => x.id === picked) ?? actors[0]
  const sheet = a && !a.npc ? sheets[a.id] : undefined
  const { data } = useGameData(sheet)
  const { skills } = useSkills()
  if (!a) return <span className="muted">No character to roll for.</span>
  const ready = a.npc ? !!skills : !!data && !!sheet && sheet.specs.every((s) => data.specs[s.key])
  const go = (skill: 'COOL' | 'VIGIL', label: string) => {
    setBusy(true); setTimeout(() => setBusy(false), 3000)
    rollIt(a.name, `Initiative (${label})`, a.npc ? npcDice(lent[a.id], skill, skills!) : skillDice(sheet!, skill, data!), undefined, undefined, undefined,
      (r) => run(act.playerInitiative(player, a.name, { s: Math.max(0, r.success), a: r.advantage })))
  }
  return <span className="row wrap tight">
    {actors.length > 1 && <select aria-label="Roll as" value={a.id} onChange={(e) => setPicked(e.target.value)}>{actors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    <button className="primary" title="You were ready for this fight" disabled={!ready || busy} onClick={() => go('COOL', 'Cool')}>Cool</button>
    <button className="primary" title="It took you by surprise" disabled={!ready || busy} onClick={() => go('VIGIL', 'Vigilance')}>Vigilance</button>
  </span>
}

// Across the top of every page while a fight is on: whose turn it is, and what to do about it.
export function CombatStrip({ enc, isGM, player, email, bios, lent, onOpen }: { enc: Encounter; isGM: boolean; player: string; email: string; bios: Record<string, Bio>; lent: Record<string, Npc>; onOpen: (() => void) | null }) {
  const [error, setError] = useState('')
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const sheets = useSheets(isGM, email)
  const now = currentSlot(enc)
  const me = enc.init[player]
  const mine = !isGM && !!now && now.side === 'pc' && now.who === (me?.who ?? player)
  // Once you've acted this round, the next player slot is someone else's.
  const acted = Object.values(enc.turns).some((t) => t.done && t.who === (me?.who ?? player))
  return (
    <div className={`gm-message combat-strip ${mine || (isGM && now?.side === 'foe') ? 'your-turn' : ''}`} role="status">
      <b>Round {enc.round}</b>
      {!isGM && !me && sheets && <><span>Roll initiative. Cool if you were ready, Vigilance if surprised.</span><Initiative player={player} sheets={sheets} bios={bios} lent={lent} run={run} /></>}
      {now ? now.side === 'foe' ? <><span><PersonLink who={now.name} foe={now.id} />'s turn</span>{isGM && <button className="primary" onClick={() => run(act.foeDone(now.id, true))}>Done</button>}</>
        : now.who ? <><span>{mine ? <PersonLink who={now.who}>Your turn</PersonLink> : <><PersonLink who={now.who} />'s turn</>}</span>{(mine || isGM) && <button className="primary" onClick={() => run(act.endSlot(now.id, now.who))}>End turn</button>}{(mine || isGM) && <button onClick={() => run(act.reopenSlot(now.id))}>Give it back</button>}</>
        : <><span>A player's turn{acted && !isGM && '. You have already gone'}</span>{!isGM && me && !acted && <button className="primary" onClick={() => run(act.takeSlot(now.id, me.who))}>I'll go</button>}{isGM && <button onClick={() => run(act.endSlot(now.id, 'Skipped'))}>Skip</button>}</>
        : slots(enc).length > 0 ? <><span>Everyone has gone.</span>{isGM && <button className="primary" onClick={() => run(act.nextRound(enc.round))}>Next round</button>}</> : isGM && <span>Waiting for initiative.</span>}
      {onOpen && <button onClick={onOpen}>Combat</button>}
      {error && <span className="bad-text">{error}</span>}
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
          <b>{s.side === 'foe' ? <PersonLink who={s.name} foe={s.id} /> : s.who ? <PersonLink who={s.who} /> : 'Any player'}</b>
          <small className="muted">{s.side === 'pc' && <><PersonLink who={s.name} />'s roll · </>}{s.score.s} success, {s.score.a} advantage{s.skip ? ' · down' : s.done ? ' · done' : ''}</small>
          {isGM && s.done && <button onClick={() => run(s.side === 'pc' ? act.reopenSlot(s.id) : act.foeDone(s.id, false))}>Reopen</button>}
          {isGM && s.side === 'pc' && !s.done && <button title="Removes this player slot" onClick={() => run(act.dropInitiative(s.id))}>Remove</button>}
        </li>
      ))}</ol>
    </section>
  )
}

export function CombatPage({ enc, isGM, who, email, npcs, bios, members, onStatblock }: {
  enc: Encounter | null; isGM: boolean; who: string; email: string; npcs: Record<string, Npc>; bios: Record<string, Bio>; members: Record<string, Member>; onStatblock: (id: string) => void
}) {
  const [error, setError] = useState('')
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  return (
    <div className="sheet">
      {error && <div className="panel error-bar">{error}</div>}
      {!isGM ? enc && <><Order enc={enc} isGM={false} run={run} />
          <section className="panel"><h2>Enemies</h2>{Object.keys(enc.foes).length === 0 && <p className="muted">None in sight.</p>}
            {Object.entries(enc.foes).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, f]) => <div key={id} className="row item"><b>{f.name}</b><span className={f.down ? 'bad-text' : ''}>{f.state}</span></div>)}
            <p className="muted small">Press Attack on your character sheet to pick one as your target.</p></section></>
        : enc ? <div className="sheet-cols"><div><Order enc={enc} isGM run={run} /><Absent enc={enc} members={members} email={email} bios={bios} npcs={npcs} run={run} /></div>
            <div className="sheet-right"><Foes enc={enc} npcs={npcs} run={run} onStatblock={onStatblock} /><Hits run={run} />
              <section className="panel"><EndButton onEnd={() => run(act.endEncounter(who))} /></section></div></div>
        : <Setup npcs={npcs} onStart={(shown, hidden) => run(act.startEncounter(who, npcs, shown, hidden))} />}
    </div>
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

function Foes({ enc, npcs, run, onStatblock }: { enc: Encounter; npcs: Record<string, Npc>; run: Run; onStatblock: (id: string) => void }) {
  const rollIt = useRoll()
  const { skills } = useSkills()
  const hidden = (useDoc<act.Waiting>(at('gm/encounter'))?.hidden ?? []).filter((id) => npcs[id])
  const shown = Object.entries(enc.foes).filter(([id]) => npcs[id]).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const need = shown.filter(([, f]) => !f.init)
  const rest = Object.entries(npcs).filter(([id, n]) => !enc.foes[id] && !hidden.includes(id) && !n.player).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const roll = (skill: 'COOL' | 'VIGIL', label: string) => need.forEach(([id, f]) =>
    rollIt(f.name, `Initiative (${label})`, npcDice(npcs[id], skill, skills!), undefined, undefined, undefined, (r) => run(act.foeInitiative(id, { s: Math.max(0, r.success), a: r.advantage }))))
  return (
    <section className="panel">
      <h2>Enemies</h2>
      {need.length > 0 && <div className="row wrap"><span>Roll initiative for {need.length === 1 ? need[0][1].name : `${need.length} enemies`}:</span>
        <button className="primary" disabled={!skills} onClick={() => roll('COOL', 'Cool')}>Cool</button><button className="primary" disabled={!skills} onClick={() => roll('VIGIL', 'Vigilance')}>Vigilance</button></div>}
      {shown.map(([id, f]) => <div key={id} className="row wrap item foe-row">
        <NameBox key={f.name} label="Players see" name={f.name} button="Rename" onSave={(v) => run(act.renameFoe(id, v))} />
        <span className={f.down ? 'bad-text' : 'muted'}>{f.state} · {npcs[id].taken} wounds</span>
        <span className="row tight"><button onClick={() => onStatblock(id)}>Statblock</button><button onClick={() => run(act.placeFoe(id, npcs[id], 'hidden'))}>Hide</button><button onClick={() => run(act.placeFoe(id, npcs[id], 'out'))}>Remove</button></span></div>)}
      {hidden.length > 0 && <h3>Hidden from players</h3>}
      {hidden.map((id) => <div key={id} className="row wrap item foe-row"><b>{npcs[id].name}</b><NameBox label="Reveal as" name={npcs[id].name} button="Reveal" always onSave={(v) => run(act.placeFoe(id, npcs[id], 'shown', v))} /><span className="row tight"><button onClick={() => onStatblock(id)}>Statblock</button><button onClick={() => run(act.placeFoe(id, npcs[id], 'out'))}>Remove</button></span></div>)}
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

// Players who haven't rolled. The GM can roll for someone who is away.
function Absent({ enc, members, email, bios, npcs, run }: { enc: Encounter; members: Record<string, Member>; email: string; bios: Record<string, Bio>; npcs: Record<string, Npc>; run: Run }) {
  const sheets = useSheets(true, email) ?? {}
  const missing = Object.entries(members).filter(([, m]) => m.role === 'player' && !enc.init[m.name])
  if (!missing.length) return null
  return (
    <section className="panel"><h2>Still to roll</h2>
      {missing.map(([e, m]) => <div key={e} className="row wrap item"><b>{m.name}</b>
        <Initiative player={m.name} sheets={Object.fromEntries(Object.entries(sheets).filter(([, s]) => s.owner === e))} bios={bios} lent={Object.fromEntries(Object.entries(npcs).filter(([, n]) => n.player === e))} run={run} /></div>)}
      <p className="muted small">Each player has these buttons too. Leave out anyone who isn't in the scene.</p></section>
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
