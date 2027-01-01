import { useEffect, useMemo, useRef, useState } from 'react'
import * as act from './actions'
import { DicePool, useAsk } from './Rolls'
import type { Die } from './rules/roller'
import { InScene, Turn, useEncounter } from './Encounter'
import { useScenes } from './scenesContext'
import { isClose, pairDice } from './rules/encounter'
import { effectsNow, hinder } from './rules/effects'
import { skilledIn } from './rules/defend'
import { burden, UNARMED, withUnarmed } from './rules/qualities'
import { defenseNow, guardedNow } from './rules/stance'
import { CHARACTERISTICS, type CharKey, type SkillInfo, type Weapon } from './rules/character'
import { npcIsDroid, ranksIn, TALENTS } from './rules/medicine'
import { NpcForce } from './ForceUse'
import { Treat } from './Treat'
import { handout, isHidden, maxWounds, seenAs, type Seen, newNpc, npcDice, npcRank, standing, type Npc, type NpcKind, type NpcTemplate } from './rules/npc'
import { Injuries } from './Crits'
import { charsNow } from './rules/crits'
import { loadBestiary, useSkills } from './useCharacters'
import { WeaponCatalog } from './Catalog'
import { toWeapon } from './rules/catalog'
import { Portrait } from './Portrait'
import { BLANK_WEAPON, WeaponForm } from './WeaponForm'
import { useCollection } from './data'
import { at } from './campaign'
import type { CrewMember, Member } from './model'
import { usePhone } from './usePhone'
import { RulesText } from './Symbols'
import { Builder } from './Builder'
import { npcDraft, type NpcBuild } from './rules/fullNpc'
import { emptyDraft } from './rules/creation'

const KINDS: Record<NpcKind, string> = { minion: 'Minions', rival: 'Rival', nemesis: 'Nemesis' }
const SEEN: Record<Seen, string> = { all: 'All', seen: 'Players can see', hidden: 'Hidden' }
const newId = () => Math.random().toString(36).slice(2, 12)
type Editing = { id: string; npc: Npc; notes: string; isNew: boolean; build?: NpcBuild }

// The GM's NPCs. Players can't load these, apart from any lent to them (see Squad below).
// `start` opens a crew member's statblock, or begins one, when the GM arrives from the roster.
export function Npcs({ first, npcs, members, start, onStarted }: { first?: string | null; npcs: Record<string, Npc>; members: Record<string, Member>; start: CrewMember | null; onStarted: () => void }) {
  const { skills, error: skillError } = useSkills()
  const notes = useCollection<{ text: string }>(at('gm/npcNotes/list'))
  const builds = useCollection<NpcBuild>(at('gm/npcBuilds/list'))
  const [building, setBuilding] = useState<string | null>(null)
  const players = Object.entries(members).filter(([, m]) => m.role === 'player')
  const lent = Object.values(npcs).filter((n) => n.player || n.temp).length
  const [open, setOpen] = useState<string | null>(first ?? null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [picking, setPicking] = useState<Partial<Npc> | null>(null)
  const [filter, setFilter] = useState('')
  const [seen, setSeen] = useState<Seen>('all')
  const [showing, setShowing] = useState<string | null>(null) // about to be shown to players, from the list
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  // A phone shows the list or the person, not both. Going back returns to the same place in the list.
  const phone = usePhone(), reading = !!(editing || picking || (open && npcs[open])), scrolled = useRef(0)
  useEffect(() => { if (phone) window.scrollTo(0, reading ? 0 : scrolled.current) }, [phone, reading])
  useEffect(() => {
    if (!phone || reading) return
    const on = () => { scrolled.current = window.scrollY }
    window.addEventListener('scroll', on)
    return () => window.removeEventListener('scroll', on)
  }, [phone, reading])

  useEffect(() => {
    if (!start) return
    const found = Object.entries(npcs).find(([, n]) => n.crewId === start.serviceId)
    setEditing(null); setFilter(''); setSeen('all')
    if (found) { setOpen(found[0]); setPicking(null) }
    else setPicking({ name: start.name, role: start.role, crewId: start.serviceId, group: 'Crew', count: 1 })
    onStarted()
  }, [start, npcs, onStarted])

  const groups = useMemo(() => {
    const f = filter.toLowerCase(), out: Record<string, [string, Npc][]> = {}
    for (const e of Object.entries(npcs)) if (seenAs(e[1], seen) && `${e[1].name} ${e[1].role} ${e[1].group}`.toLowerCase().includes(f)) (out[e[1].group || 'Other'] ??= []).push(e)
    for (const l of Object.values(out)) l.sort(([, a], [, b]) => a.name.localeCompare(b.name))
    return Object.entries(out).sort(([a], [b]) => a.localeCompare(b))
  }, [npcs, filter, seen])

  if (skillError) return <p className="loading">Couldn't load the skill list: {skillError}</p>
  if (!skills || !notes) return <p className="loading">Loading NPCs…</p>
  const shown = open ? npcs[open] : undefined
  const unfinished = Object.entries(builds ?? {}).filter(([id]) => !npcs[id])
  const startBuild = () => run(act.startNpcBuild(npcDraft(emptyDraft(4))).then((id) => { setEditing(null); setPicking(null); setBuilding(id) }))
  if (building) {
    const b = builds?.[building]
    if (!b) return <p className="loading">Opening the character builder…</p>
    return <Builder key={building} id={building} record={{ owner: 'npc', player: '', submitted: false, draft: b.draft }} npc={{ hasStatblock: !!npcs[building] }} obligation={false} morality={false} isGM email="npc" who="" members={undefined} bios={{}}
      onClose={() => setBuilding(null)} onAdded={(id) => { setBuilding(null); setFilter(''); setSeen('all'); setOpen(id) }} />
  }

  return (
    <div className="sheet npcs">
      {error && <div className="panel error-bar">{error}</div>}
      <div className="sheet-cols">
        {(!phone || !reading) && <section className="panel">
          <h2>NPCs <button className="primary" onClick={() => { setEditing(null); setPicking({}) }}>New NPC</button></h2>
          <button onClick={startBuild}>Build a full NPC</button>
          {unfinished.map(([id, b]) => <button key={id} className="npc-row" onClick={() => setBuilding(id)}><span>{b.draft.name || 'Unnamed NPC'}</span><small className="warn-text inline">Still being built</small></button>)}
          <input className="wide-input" placeholder="Search name, role or group" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="chips seen-chips" role="group" aria-label="Which NPCs to list">{(Object.keys(SEEN) as Seen[]).map((k) => (
            <button key={k} aria-pressed={seen === k} onClick={() => setSeen(k)}>{SEEN[k]}<small>{Object.values(npcs).filter((n) => seenAs(n, k)).length}</small></button>
          ))}</div>
          {lent > 0 && <p className="row wrap"><span className="warn-text">{lent} with players</span><button title="Deletes handed-out copies. NPCs you lent directly come back with their wounds." onClick={() => run(act.takeBackNpcs(npcs))}>Take all back</button></p>}
          {groups.length === 0 && <p className="muted">No NPCs found.</p>}
          {groups.map(([g, list]) => (
            <div key={g}>
              <h3>{g}</h3>
              {list.map(([id, n]) => (
                <div key={id} className="npc-line"><button className={`npc-row ${open === id && !editing && !picking ? 'active' : ''}`} onClick={() => { setOpen(id); setEditing(null); setPicking(null) }}>
                  <span className="with-face">{n.art && <Portrait size="tiny" name={n.name} art={n.art} />}<span>{n.name} <small className="muted inline">{n.role}</small></span></span>
                  <small className={standing(n) ? 'muted inline' : 'bad-text'}>{!standing(n) ? 'Down' : n.kind === 'minion' ? `${standing(n)}/${n.count}` : KINDS[n.kind]}{n.player ? ` · ${members[n.player]?.name ?? n.player}` : ''}</small>
                </button>
                  {!n.temp && <button className="seen-switch" role="switch" aria-checked={n.shared} aria-label={`Players can see ${n.name}`} title={n.shared ? 'Hide from players' : 'Show to players'}
                    onClick={() => (n.shared ? run(act.setNpcShared(id, false)) : setShowing(showing === id ? null : id))}>{n.shared ? 'Visible' : n.player ? 'Lent only' : 'Hidden'}</button>}
                  {showing === id && !n.shared && <PlayerCard id={id} n={n} run={run} onDone={() => setShowing(null)} />}
                </div>
              ))}
            </div>
          ))}
        </section>}
        {(!phone || reading) && <div className="sheet-right">
          {phone && !picking && !editing && <button className="back" onClick={() => setOpen(null)}>‹ All NPCs</button>}
          {picking ? <Picker over={picking} onCancel={() => setPicking(null)} onPick={(npc) => { setPicking(null); setEditing({ id: newId(), npc, notes: '', isNew: true }) }} />
            : editing ? <Editor value={editing} skills={skills} groups={[...new Set(Object.values(npcs).map((n) => n.group))]} onCancel={() => setEditing(null)}
                onSave={(n, text) => {
                  // Keep any damage dealt while the form was open.
                  const live = npcs[editing.id]
                  run(act.saveNpc(editing.id, live ? { ...n, taken: live.taken, strainTaken: live.strainTaken, crits: live.crits ?? [], player: live.player, shared: live.shared, blurb: live.blurb } : n, text).then(() => (editing.build ? act.copyNpcBuild(editing.id, editing.build) : undefined)).then(() => { setOpen(editing.id); setEditing(null) }))
                }} />
            : shown && open ? <>
                <InScene key={open} of={`npc:${open}`}><Statblock id={open} n={shown} skills={skills} run={run}
                  gm={{ players, notes: notes[open]?.text ?? '',
                  onEdit: () => setEditing({ id: open, npc: structuredClone(shown), notes: notes[open]?.text ?? '', isNew: false }),
                  onCopy: () => setEditing({ id: newId(), npc: { ...structuredClone(shown), name: `${shown.name} (copy)`, crewId: '', taken: 0, strainTaken: 0, shared: false, player: '', temp: false }, notes: notes[open]?.text ?? '', isNew: true, build: builds?.[open] }),
                  onBuild: builds?.[open] ? () => setBuilding(open) : undefined,
                  onDelete: () => run(act.removeNpc(open).then(() => setOpen(null))) }} /></InScene>
              </>
            : <section className="panel"><p className="muted">Choose an NPC, or add one from the bestiary.</p></section>}
        </div>}
      </div>
    </div>
  )
}

// Start from a bestiary entry, or from a blank statblock.
function Picker({ over, onPick, onCancel }: { over: Partial<Npc>; onPick: (n: Npc) => void; onCancel: () => void }) {
  const [list, setList] = useState<NpcTemplate[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<NpcKind | ''>('')
  useEffect(() => { loadBestiary().then(setList).catch((e) => setError(e.message)) }, [])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const found = (list ?? []).filter((t) => (!kind || t.kind === kind) && words.every((w) => t.name.toLowerCase().includes(w)))
  return (
    <section className="panel">
      <h2>{over.name ? `Statblock for ${over.name}` : 'New NPC'} <button onClick={onCancel}>Cancel</button></h2>
      <div className="row wrap">
        <input autoFocus placeholder="Search the bestiary, e.g. naval officer" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as NpcKind | '')}><option value="">Any kind</option>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button onClick={() => onPick(newNpc(undefined, over))}>Start blank</button>
      </div>
      {error ? <p className="bad-text">Couldn't load the bestiary: {error}</p> : !list ? <p className="muted">Loading the bestiary…</p> : <p className="muted">{found.length} found{found.length > 40 ? ', showing the first 40' : ''}</p>}
      {found.slice(0, 40).map((t, i) => (
        <button key={i} className="npc-row" onClick={() => onPick(newNpc(t, over.name ? { ...over, gear: t.gear } : over))}>
          <span>{t.name}</span><small className="muted inline">{KINDS[t.kind]} · {Object.values(t.chars).join('/')} · soak {t.soak} · wounds {t.wounds}</small>
        </button>
      ))}
    </section>
  )
}

// What a player sees: the NPCs lent to them, ready to roll and take damage.
export function Squad({ npcs }: { npcs: Record<string, Npc> }) {
  const { skills, error: skillError } = useSkills()
  const [error, setError] = useState('')
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  if (skillError) return <p className="loading">Couldn't load the skill list: {skillError}</p>
  if (!skills) return <p className="loading">Loading your squad…</p>
  return (
    <div className="sheet npcs squad">
      {error && <div className="panel error-bar">{error}</div>}
      {Object.entries(npcs).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, n]) => <InScene key={id} of={`npc:${id}`}><Statblock id={id} n={n} skills={skills} run={run} /></InScene>)}
    </div>
  )
}

// The card players see, exactly as they'd see it, and the switch that shows or hides it.
function PlayerCard({ id, n, run, onDone }: { id: string; n: Npc; run: (p: Promise<unknown>) => void; onDone?: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const blurb = text ?? n.blurb
  const save = (shared: boolean) => { setBusy(true); run(act.setNpcShared(id, shared, blurb.trim()).then(() => { setText(null); onDone?.() }).finally(() => setBusy(false))) }
  return (
    <div className={`player-card ${n.shared ? 'on' : ''}`}>
      <small className="muted">{n.shared ? 'Players can see this card:' : 'Hidden. Players would see this card:'}</small>
      <div className="with-face">{n.art && <Portrait size="tiny" name={n.name} art={n.art} />}<span><b>{n.name}</b> <span className="muted">{n.role}</span></span></div>
      <textarea rows={2} aria-label="What players know about them" placeholder="What players know about them (optional)" value={blurb} onChange={(e) => setText(e.target.value)} />
      <div className="row wrap">
        {n.shared ? <>{blurb !== n.blurb && <button className="primary" disabled={busy} onClick={() => save(true)}>Save</button>}<button disabled={busy} onClick={() => save(false)}>Hide from players</button></>
          : <button className="primary" disabled={busy} onClick={() => save(true)}>{busy ? 'Saving…' : 'Show to players'}</button>}
        {onDone && <button onClick={onDone}>Cancel</button>}
      </div>
    </div>
  )
}

interface GmTools { players: [string, Member][]; notes: string; onEdit: () => void; onBuild?: () => void; onCopy: () => void; onDelete: () => void }

// One player runs this NPC, or several each get a fresh copy for the scene.
function Lend({ id, n, players, run }: { id: string; n: Npc; players: [string, Member][]; run: (p: Promise<unknown>) => void }) {
  const [chosen, setChosen] = useState<string[] | null>(null)
  if (players.length === 0) return <p className="muted">Once you've added players on the GM page, you can lend them this NPC to run.</p>
  return (
    <div className="row wrap">
      <label>Played by <select value={n.player} onChange={(e) => run(act.lendNpc(id, e.target.value))}><option value="">You (GM)</option>{players.map(([e, m]) => <option key={e} value={e}>{m.name}</option>)}</select></label>
      {!chosen ? <button onClick={() => setChosen([])}>Hand out copies…</button> : <>
        {players.map(([e, m]) => <label key={e}><input type="checkbox" checked={chosen.includes(e)} onChange={(x) => setChosen(x.target.checked ? [...chosen, e] : chosen.filter((c) => c !== e))} /> {m.name}</label>)}
        <button className="primary" disabled={!chosen.length} onClick={() => { run(act.handOut(players.filter(([e]) => chosen.includes(e)).map(([e, m]) => handout(n, e, m.name)))); setChosen(null) }}>Give each a copy</button>
        <button onClick={() => setChosen(null)}>Cancel</button></>}
    </div>
  )
}

// `brief` is the version for a fight: health, weapons and skills, with the rest folded away.
export function Statblock({ id, n, skills, run, gm, brief }: {
  id: string; n: Npc; skills: Record<string, SkillInfo>; run: (p: Promise<unknown>) => void; gm?: GmTools; brief?: { isGM: boolean; onFull: () => void }
}) {
  const ask = useAsk()
  const [hit, setHit] = useState(5)
  const [sure, setSure] = useState(false)
  const top = useRef<HTMLElement>(null)
  // On a narrow screen the statblock sits below the list, so bring it into view.
  useEffect(() => { if (gm && !top.current?.closest('.phone') && (top.current?.closest('.app')?.clientWidth ?? 1000) <= 900) top.current?.scrollIntoView() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const isGM = !!gm || !!brief?.isGM
  const up = standing(n), max = maxWounds(n)
  // Only the GM can open a hidden NPC. Rolling for one mustn't give its name away.
  const { enc, attack } = useEncounter()
  // Once in view in a scene, it goes by the name the players see.
  const { live, lurking } = useScenes()
  const seen = isGM ? live.seen[id] : undefined, lurks = lurking.includes(id)
  const secret = isGM && (lurks || (isHidden(n) && seen === undefined))
  const name = seen ?? n.name
  const base = { melee: n.meleeDefense, ranged: n.rangedDefense }, defense = defenseNow(base, n.stance, enc, n.name, id)
  const on = effectsNow(n.effects, enc, n.name, id), off = hinder(on)
  const guard = (...used: string[]): Die[] => [...(guardedNow(n.stance, enc, n.name, id) ? ['s' as const] : []), ...hinder(on, used.some(isClose))]
  const askFor = (k: string) => ask({ skill: k, who: name, what: skills[k].name, dice: [...npcDice(n, k, skills), ...off], hidden: secret })
  const now = charsNow(n.chars, n.crits)
  const damage = (w: Weapon) => (w.damage === null ? undefined : w.damage + (w.addBrawn ? now.BR : 0))
  const known = Object.keys(n.skills).filter((k) => skills[k]).sort((a, b) => skills[a].name.localeCompare(skills[b].name))
  const health = <>
      <div className="row wrap">
        <label>Damage <input type="number" min={0} value={hit} onChange={(e) => setHit(Math.max(0, +e.target.value))} /></label>
        <button className="primary" disabled={!hit} onClick={() => run(act.hurtNpc(id, Math.max(0, hit - n.soak), 0))}>Hit, less soak ({Math.max(0, hit - n.soak)})</button>
        <button disabled={!hit} onClick={() => run(act.hurtNpc(id, hit, 0))}>Wounds, no soak</button>
        <button disabled={!hit} onClick={() => run(act.hurtNpc(id, 0, hit))} title={n.kind === 'nemesis' ? '' : 'Minions and rivals take strain as wounds'}>Strain, no soak</button>
        {n.kind === 'minion' && <button disabled={!up} title="A critical injury takes out one minion" onClick={() => run(act.dropOne(id))}>Critical: drop one</button>}
        <button disabled={!hit || !n.taken} onClick={() => run(act.hurtNpc(id, -hit, 0))}>Heal wounds</button>
        <button disabled={!n.taken && !n.strainTaken && !n.crits?.length} onClick={() => run(act.healNpc(id))}>Reset</button>
      </div>
      {n.kind !== 'minion' && <Injuries who={name} list={n.crits ?? []} secret={secret} run={run} onChange={(fn, strain) => act.changeNpcInjuries(id, fn, strain)} />}
  </>
  return (
    <section className="panel" ref={top}>
      <div className="npc-head">{(gm || n.art) && <Portrait name={n.name} art={n.art} onChange={gm ? (art) => act.setNpcArt(id, art) : undefined} note={n.shared ? 'Players see it on the shared card.' : 'Players see it once you share this NPC or lend it to them.'} />}
      <h2>{n.name}
        {gm && <span className="row tight">{gm.onBuild && <button className="primary" onClick={gm.onBuild}>Open character build</button>}<button onClick={gm.onEdit}>Edit</button><button onClick={gm.onCopy}>Copy</button>
          {sure ? <><button className="bad-text" onClick={gm.onDelete}>Delete for good</button><button onClick={() => setSure(false)}>Keep</button></> : <button onClick={() => setSure(true)}>Delete</button>}</span>}
        {brief && <button onClick={brief.onFull}>Full statblock</button>}</h2></div>
      <p className="muted">{[KINDS[n.kind], n.role, n.group].filter(Boolean).join(' · ')}{!isGM ? '' : seen !== undefined ? ` · players see ${seen === n.name ? 'them' : `"${seen}"`} in this scene` : lurks ? " · hiding in this scene, and players don't know" : ''}{secret && ' · rolls are secret until you press Show everyone'}</p>
      {gm && !n.temp && <PlayerCard id={id} n={n} run={run} />}
      {gm && <Lend id={id} n={n} players={gm.players} run={run} />}
      {!brief && <div className="chars">{(Object.keys(CHARACTERISTICS) as CharKey[]).map((k) => <div key={k} className="char"><b className={now[k] < n.chars[k] ? 'bad-text' : ''}>{now[k]}</b><span>{CHARACTERISTICS[k]}</span></div>)}</div>}
      <div className="trackers">
        <div className="tracker"><span>Soak</span><b>{n.soak}</b></div>
        <div className="tracker"><span>Defense M / R</span><b>{defense.melee} / {defense.ranged}</b></div>
        <div className="tracker"><span>{n.kind === 'minion' ? `Group wounds (${n.wounds} each)` : 'Wounds'}</span><b>{n.taken} / {max}</b></div>
        {n.kind === 'nemesis' && <div className="tracker"><span>Strain</span><b>{n.strainTaken} / {n.strain}</b></div>}
        <div className="tracker"><span>{n.kind === 'minion' ? 'Standing' : 'Status'}</span><b className={up ? '' : 'bad-text'}>{n.kind === 'minion' ? `${up} of ${n.count}` : up ? 'Up' : 'Down'}</b></div>
      </div>
      {!brief && health}
      <h3>Weapons</h3>
      <table className="cards"><tbody>{withUnarmed(n.weapons).map((w, i) => (
        <tr key={i}><td><b>{w.name}</b><small className="muted">{[skills[w.skill]?.name ?? 'No skill set', w.range, w.qualities].filter(Boolean).join(' · ')}</small></td>
          <td>{damage(w) ?? '–'} dmg</td><td>crit {w.crit ?? '–'}</td><td><DicePool dice={npcDice(n, w.skill, skills)} /></td>
          <td className="act-cell"><button className="primary" disabled={!skills[w.skill]} onClick={() => attack({ me: { kind: 'npc', id }, stance: n.stance, burden: (x) => burden(x, now), who: name, weapon: w, dice: [...npcDice(n, w.skill, skills), ...guard(w.skill)], damage: damage(w), pair: w === UNARMED ? undefined : { weapons: n.weapons.filter((_, j) => j !== i).map((x) => ({ weapon: x, damage: damage(x) })), dice: (a, b) => [...pairDice(now, (k) => npcRank(n, k), skills, a, b), ...guard(a, b)] }, at: isGM && !n.player ? 'pc' : 'foe', hidden: secret })}>Attack</button></td></tr>
      ))}</tbody></table>
      {brief && <Turn kind="npc" id={id} name={n.name} stance={n.stance} spent={n.spent} effects={n.effects} minion={n.kind === 'minion'} skilled={skilledIn(n.talents)} base={base} run={run} />}
      <h3>Skills</h3>
      {known.length === 0 && <p className="muted">None listed.</p>}
      <div className="npc-skills">{known.map((k) => (
        <div key={k} className="skill"><button className="skill-roll" title={`Roll ${skills[k].name}`} onClick={() => askFor(k)}>{skills[k].name}</button><span className="rank">{npcRank(n, k)}</span><DicePool dice={npcDice(n, k, skills)} /></div>
      ))}</div>
      <label className="row">Any other skill <select value="" onChange={(e) => e.target.value && askFor(e.target.value)}>
        <option value="">Choose one to roll</option>{Object.entries(skills).filter(([k]) => !(k in n.skills)).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>
      <Treat who={{ kind: 'npc', id }} name={name} droid={npcIsDroid(n)} dice={(k) => [...npcDice(n, k, skills), ...off]} kit="basic" steady={ranksIn(n.talents, TALENTS.steady) > 0} hidden={secret} care={n.care} />
      <NpcForce id={id} npc={n} name={name} skills={skills} dice={(k) => [...npcDice(n, k, skills), ...off]} hidden={secret} />
      {brief && <details open={(n.crits ?? []).some((c) => !c.healed)}><summary>Wounds and injuries by hand</summary>{health}</details>}
      {n.talents.length > 0 && <><h3>Talents and abilities</h3><ul className="plain">{n.talents.map((t, i) => <li key={i}><b>{t.name}</b>{t.text && <>: <RulesText text={t.text} /></>}</li>)}</ul></>}
      {!brief && n.gear && <><h3>Gear</h3><p><RulesText text={n.gear} /></p></>}
      {gm?.notes && <><h3>GM notes</h3><p className="pre">{gm.notes}</p></>}
    </section>
  )
}

function Editor({ value, skills, groups, onSave, onCancel }: { value: Editing; skills: Record<string, SkillInfo>; groups: string[]; onSave: (n: Npc, notes: string) => void; onCancel: () => void }) {
  const [n, setN] = useState(value.npc)
  const [notes, setNotes] = useState(value.notes)
  const [weapon, setWeapon] = useState<{ at: number; w: Weapon } | null>(null)
  const [picking, setPicking] = useState(false)
  const set = (p: Partial<Npc>) => setN({ ...n, ...p })
  const number = (label: string, key: 'soak' | 'wounds' | 'strain' | 'meleeDefense' | 'rangedDefense' | 'count', min = 0) =>
    <label>{label} <input type="number" min={min} value={n[key]} onChange={(e) => set({ [key]: Math.max(min, Math.floor(+e.target.value)) })} /></label>
  return (
    <section className="panel">
      <h2>{value.isNew ? 'New NPC' : `Edit ${value.npc.name}`}</h2>
      <div className="form">
        <label>Name <input value={n.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label>Role <input value={n.role} onChange={(e) => set({ role: e.target.value })} /></label>
        <label>Group <input list="npc-groups" value={n.group} onChange={(e) => set({ group: e.target.value })} /><datalist id="npc-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></label>
        <label>Kind <select value={n.kind} onChange={(e) => set({ kind: e.target.value as NpcKind })}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {(Object.keys(CHARACTERISTICS) as CharKey[]).map((k) => <label key={k}>{CHARACTERISTICS[k]} <input type="number" min={0} value={n.chars[k]} onChange={(e) => set({ chars: { ...n.chars, [k]: Math.max(0, Math.floor(+e.target.value)) } })} /></label>)}
        {number('Soak', 'soak')}{number(n.kind === 'minion' ? 'Wounds each' : 'Wounds', 'wounds', 1)}
        {n.kind === 'nemesis' && number('Strain', 'strain')}{n.kind === 'minion' && number('Minions in group', 'count', 1)}
        {number('Melee defense', 'meleeDefense')}{number('Ranged defense', 'rangedDefense')}
      </div>
      <h3>{n.kind === 'minion' ? 'Group skills' : 'Skills'}</h3>
      <div className="row wrap">
        {Object.keys(n.skills).map((k) => (
          <span key={k} className="stepper">{skills[k]?.name ?? k}
            {n.kind !== 'minion' && <input type="number" aria-label={`${skills[k]?.name ?? k} rank`} min={0} max={6} value={n.skills[k]} onChange={(e) => set({ skills: { ...n.skills, [k]: Math.min(6, Math.max(0, Math.floor(+e.target.value))) } })} />}
            <button aria-label={`Remove ${skills[k]?.name ?? k}`} onClick={() => { const rest = { ...n.skills }; delete rest[k]; set({ skills: rest }) }}>✕</button></span>
        ))}
        <select aria-label="Add a skill" value="" onChange={(e) => e.target.value && set({ skills: { ...n.skills, [e.target.value]: 1 } })}>
          <option value="">Add a skill…</option>{Object.entries(skills).filter(([k]) => !(k in n.skills)).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select>
      </div>
      <h3>Weapons</h3>
      {n.weapons.map((w, i) => <div key={i} className="row"><span>{w.name}</span><button onClick={() => setWeapon({ at: i, w })}>Edit</button><button onClick={() => { set({ weapons: n.weapons.filter((_, j) => j !== i) }); setWeapon(null) }}>Remove</button></div>)}
      {weapon ? <WeaponForm value={weapon.w} skills={skills} onChange={(w) => setWeapon({ ...weapon, w })} onCancel={() => setWeapon(null)}
        onSave={() => { const list = [...n.weapons]; list[weapon.at] = weapon.w; set({ weapons: list }); setWeapon(null) }} />
        : picking ? <WeaponCatalog isGM who="" skills={skills} onClose={() => setPicking(false)} onAdd={(w) => set({ weapons: [...n.weapons, toWeapon(w)] })}
          onBlank={() => { setPicking(false); setWeapon({ at: n.weapons.length, w: BLANK_WEAPON }) }} />
        : <button onClick={() => setPicking(true)}>Add weapon</button>}
      <h3>Talents and abilities</h3>
      {n.talents.map((t, i) => {
        const put = (p: Partial<typeof t>) => set({ talents: n.talents.map((x, j) => (j === i ? { ...x, ...p } : x)) })
        return <div key={i} className="row"><input aria-label="Talent name" value={t.name} onChange={(e) => put({ name: e.target.value })} /><input className="grow" aria-label="What it does" placeholder="What it does" value={t.text} onChange={(e) => put({ text: e.target.value })} /><button onClick={() => set({ talents: n.talents.filter((_, j) => j !== i) })}>Remove</button></div>
      })}
      <button onClick={() => set({ talents: [...n.talents, { name: '', text: '' }] })}>Add talent</button>
      <div className="form">
        <label className="full">Gear <input value={n.gear} onChange={(e) => set({ gear: e.target.value })} /></label>
        <label className="full">GM notes (never shown to players) <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        {value.isNew && <label className="full"><span><input type="checkbox" checked={n.shared} onChange={(e) => set({ shared: e.target.checked })} /> Show players a card with the name, role and this blurb</span></label>}
        {value.isNew && n.shared && <label className="full">Blurb players see <textarea rows={2} value={n.blurb} onChange={(e) => set({ blurb: e.target.value })} /></label>}
      </div>
      <div className="row"><button className="primary" disabled={!n.name.trim() || !!weapon} title={weapon ? 'Save or cancel the weapon first' : ''} onClick={() => onSave({ ...n, name: n.name.trim(), talents: n.talents.filter((t) => t.name.trim()) }, notes)}>Save</button><button onClick={onCancel}>Cancel</button></div>
    </section>
  )
}
