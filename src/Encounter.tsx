import { useGuest } from './guest'
import { spend } from './rules/shipFire'
import { Hints, Net } from './Symbols'
import { collection, onSnapshot } from 'firebase/firestore'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { at } from './campaign'
import { useDoc } from './data'
import * as act from './encounterActions'
import { db } from './firebase'
import type { Bio, NpcCard } from './model'
import { Portrait } from './Portrait'
import { DicePool, useRoll } from './Rolls'
import { type Sheet, skillDice, type Weapon } from './rules/character'
import { d100 } from './rules/crits'
import { against, type Band, bandsFor, critTriggers, currentSlot, type Encounter, foeFrom, type Foe, type Hit, isClose, pastRange, type Person, personFor, qualities, slots } from './rules/encounter'
import { type Npc, npcDice } from './rules/npc'
import { type Die, type RollResult } from './rules/roller'
import { aimDice, coverNow, defenseNow, guardedNow, type Stance } from './rules/stance'
import { weaponSound } from './rules/sounds'
import { loadCrits, useGameData, useSheets, useSkills } from './useCharacters'

export type Run = (p: Promise<unknown>) => void
export interface AttackSpec {
  who: string; weapon: Weapon; dice: Die[]; damage?: number
  lethal?: number // ranks of Lethal Blows
  at: 'foe' | 'pc'
  hidden?: boolean // the attacker is an NPC the players haven't seen
}
// Shows a person on the Combat page.
export type Go = (p: Person) => void
export const EncounterContext = createContext<{ enc: Encounter | null; attack: (a: AttackSpec) => void }>({ enc: null, attack: () => {} })
const PeopleContext = createContext<{ isGM: boolean; email: string; player: string; npcs: Record<string, Npc>; bios: Record<string, Bio>; cards: Record<string, NpcCard>; go: Go; peek: (p: Person) => void }>({ isGM: false, email: '', player: '', npcs: {}, bios: {}, cards: {}, go: () => {}, peek: () => {} })
export const useEncounter = () => ({ ...useContext(EncounterContext), people: useContext(PeopleContext) })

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
      <PeopleContext.Provider value={{ isGM, email, player, npcs: npcs ?? {}, bios, cards, go, peek: setPeek }}>{children}</PeopleContext.Provider>
      {peek && <Peek bio={peek.kind === 'character' ? bios[peek.id] : undefined} card={peek.kind === 'npc' ? cards[peek.id] : undefined} onClose={() => setPeek(null)} />}
      {isGM && enc && npcs && <HitEngine enc={enc} npcs={npcs} />}
      {enc && spec && <AttackDialog enc={enc} spec={spec} targets={targets(spec)} player={player} email={email} onPlain={() => { plain(spec); setSpec(null) }} onClose={() => setSpec(null)} />}
    </EncounterContext.Provider>
  )
}

// A name in the turn order. It shows that person on the Combat page: anyone for the GM, and for
// players only those they run. They
// get the public card for anyone else; an enemy without one stays plain text.
export function PersonLink({ who, foe, children }: { who: string; foe?: string; children?: ReactNode }) {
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

// Their picture beside the turn order, under the same rule: no face that gives away a false name.
export function Face({ who, foe }: { who: string; foe?: string }) {
  const { isGM, npcs, bios, cards } = useContext(PeopleContext)
  const p: Person | null = foe ? { kind: 'npc', id: foe } : personFor(who, bios, npcs)
  const art = !p ? '' : p.kind === 'character' ? bios[p.id]?.art : isGM || npcs[p.id] ? npcs[p.id]?.art : cards[p.id]?.name === who ? cards[p.id].art : ''
  return <Portrait size="tiny" name={who} art={art} />
}

function Peek({ bio, card, onClose }: { bio?: Bio; card?: NpcCard; onClose: () => void }) {
  const text = bio ? [bio.appearance, bio.background].filter(Boolean) : card?.blurb ? [card.blurb] : []
  return (
    <BottomSheet title={bio?.name ?? card?.name ?? ''} onClose={onClose}>
      {(bio?.art || card?.art) && <Portrait size="large" name={bio?.name ?? card?.name ?? ''} art={bio?.art || card?.art} />}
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
      const now = foeFrom(npcs[id], was, enc, id)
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
  const [aim, setAim] = useState(0) // maneuvers spent aiming
  const [spot, setSpot] = useState(false)
  const [boost, setBoost] = useState(0)
  const [setback, setSetback] = useState(0)
  const [stun, setStun] = useState(q.stunOnly)
  const [result, setResult] = useState<RollResult | null>(null)
  const [damage, setDamage] = useState(0)
  const [uses, setUses] = useState(1)
  const [purse, setPurse] = useState({ advantage: 0, triumph: 0 }) // left to spend
  const [sent, setSent] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [pc, setPc] = useState<{ id: string; melee: number; ranged: number; adversary: number } | null>(null)
  useEffect(() => {
    if (spec.at !== 'pc' || !target) return
    let live = true
    act.pcStatsById(target).then((s) => live && setPc({ id: target, ...defenseNow(s, s.stance, enc, targets.find((t) => t.id === target)?.name ?? ''), adversary: 0 }), (e) => live && setError(e.message))
    return () => { live = false }
  }, [spec.at, target, enc.round, enc.turns]) // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the target's name on screen even if this hit takes it down.
  const [name, setName] = useState('')
  const stats = spec.at === 'pc' ? (pc?.id === target ? pc : null) : enc.foes[target] ?? NO_STATS
  const extra = [...against(w, band, stats ?? NO_STATS), ...aimDice(aim, spot), ...Array<Die>(boost).fill('b'), ...Array<Die>(setback).fill('s')]
  const triggers = result ? critTriggers(result, w.crit) : 0
  const bonus = (q.vicious + (spec.lethal ?? 0) + (uses - 1)) * 10

  const go = () => {
    const targetName = targets.find((t) => t.id === target)?.name ?? ''
    setName(targetName)
    rollIt(spec.who, `${w.name} at ${targetName}`, [...spec.dice, ...extra], spec.damage, weaponSound(w), spec.hidden, (r) => { setResult(r); setPurse({ advantage: r.advantage, triumph: r.triumph }); setDamage((spec.damage ?? 0) + Math.max(0, r.success)) })
  }
  const send = (crit: boolean) => {
    setError('')
    const hit: Hit = {
      encounter: enc.id, by: email, player, attacker: spec.hidden ? 'Someone' : spec.who, weapon: spec.hidden ? '' : w.name, kind: spec.at, target,
      damage: Math.max(0, Math.round(damage)), pierce: q.pierce, stun, crit: crit ? { roll: d100(), bonus } : null,
    }
    setSent('')
    act.sendHit(hit).then((id) => { setSent(id); if (crit && w.crit) setPurse((p) => spend(p, uses, w.crit!, false)) }, (e) => { setSent(null); setError(e.message) })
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
        <h3>Aiming</h3>
        <div className="targets">{['No', 'One maneuver', 'Two maneuvers'].map((l, i) => <button key={l} aria-pressed={aim === i} onClick={() => setAim(i)}>{l}</button>)}</div>
        {aim > 0 && <label className="toggle"><input type="checkbox" checked={spot} onChange={(e) => setSpot(e.target.checked)} /> At something in particular, such as a weapon or a leg (setback instead of boost)</label>}
        <div className="row wrap">{step('Boost', boost, setBoost)}{step('Setback', setback, setSetback)}</div>
        {q.canStun && <label className="toggle"><input type="checkbox" checked={stun} onChange={(e) => setStun(e.target.checked)} /> Set to stun</label>}
        <p><DicePool dice={[...spec.dice, ...extra]} /></p>
        <p className="muted small">Difficulty and the target's defenses are already in. Dice you set in the tray join too.</p>
        <div className="row wrap"><button className="primary roll-now" disabled={!target || !stats} onClick={go}>{target ? 'Roll attack' : 'Pick a target'}</button><button onClick={onPlain}>Roll without a target</button></div>
      </div> : <div className="attack" role="status">
        <span className="big-result"><strong className={result.succeeded ? 'ok-text' : 'bad-text'}>{result.succeeded ? 'Hit' : 'Miss'}</strong><Net r={result} /></span>
        {result.succeeded && sent === null && <>
          <label className="row">Damage <input type="number" min={0} max={500} value={damage} onChange={(e) => setDamage(+e.target.value)} /> {stun ? 'stun' : ''}{q.pierce > 0 && ` · ignores ${q.pierce} soak`}</label>
          {triggers > 1 && <span className="stepper">Critical triggers to use <button aria-label="Fewer triggers" disabled={uses === 1} onClick={() => setUses(uses - 1)}>−</button><b>{uses} of {triggers}</b><button aria-label="More triggers" disabled={uses === triggers} onClick={() => setUses(uses + 1)}>+</button></span>}
          <div className="row wrap">
            {triggers > 0 && <button className="primary roll-now" onClick={() => send(true)}>Hit {name} and roll crit{bonus > 0 && ` (+${bonus})`}</button>}
            <button className={triggers ? '' : 'primary roll-now'} onClick={() => send(false)}>Hit {name}{triggers > 0 && ', no crit'}</button>
          </div></>}
        {sent !== null && <Reply id={sent} />}
        {result.succeeded && sent && q.again && <p><button onClick={() => { setSent(null); setUses(1) }}>Hit again (Linked or Auto-fire)</button></p>}
        <Hints r={{ ...result, ...purse }} where={['fight']} noCrit />
      </div>}
    </BottomSheet>
  )
}

// Cover and guarded stance for one person in the fight.
export function Stances({ kind, id, name, stance, base, run }: { kind: Person['kind']; id: string; name: string; stance?: Stance; base: { melee: number; ranged: number }; run: Run }) {
  const { enc } = useContext(EncounterContext)
  if (!enc) return null
  const foe = kind === 'npc' ? id : undefined
  const cover = coverNow(stance, enc), guarded = guardedNow(stance, enc, name, foe)
  const save = (c: number, g: boolean) => run(act.setStance(kind, id, { fight: enc.id, ...(c && { cover: c }), ...(g && { guard: guarded ? stance!.guard! : enc.round }) }))
  const now = defenseNow(base, stance, enc, name, foe)
  return (
    <div className="stances">
      <h3>Stance</h3>
      <div className="row wrap">
        <button aria-pressed={cover > 0} onClick={() => save(cover ? 0 : 1, guarded)}>{cover ? 'Leave cover' : 'Take cover'}</button>
        {cover > 0 && <label>Cover gives <select value={cover} onChange={(e) => save(+e.target.value, guarded)}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
        <button aria-pressed={guarded} onClick={() => save(cover, !guarded)}>{guarded ? 'Drop guard' : 'Guarded stance'}</button>
      </div>
      <p className="muted small">{cover || guarded ? `Defense is now ${now.melee} melee, ${now.ranged} ranged.${guarded ? ' Guarded adds a setback to their attacks, until the end of their next turn.' : ''}` : 'Each takes a maneuver.'}</p>
    </div>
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
export function Initiative({ player, sheets, bios, lent, run, save = act.playerInitiative }: { save?: typeof act.playerInitiative; player: string; sheets: Record<string, Sheet>; bios: Record<string, Bio>; lent: Record<string, Npc>; run: Run }) {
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
      (r) => run(save(player, a.name, { s: Math.max(0, r.success), a: r.advantage })))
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
  const guest = useGuest()
  const mine = !isGM && !!now && now.side === 'pc' && now.who === (me?.who ?? player)
  // Once you've acted this round, the next player slot is someone else's.
  const acted = Object.values(enc.turns).some((t) => t.done && t.who === (me?.who ?? player))
  return (
    <div className={`gm-message combat-strip ${onOpen ? '' : 'stuck'} ${mine || (isGM && now?.side === 'foe') ? 'your-turn' : ''}`} role="status">
      <b>Round {enc.round}</b>
      {!isGM && !guest && !me && sheets && <><span>Roll initiative. Cool if you were ready, Vigilance if surprised.</span><Initiative player={player} sheets={sheets} bios={bios} lent={lent} run={run} /></>}
      {now ? now.side === 'foe' ? <><span><PersonLink who={now.name} foe={now.id} />'s turn</span>{isGM && <button className="primary" onClick={() => run(act.foeDone(now.id, true))}>End turn</button>}</>
        : now.who ? <><span>{mine ? <PersonLink who={now.who}>Your turn</PersonLink> : <><PersonLink who={now.who} />'s turn</>}</span>{(mine || isGM) && <button className="primary" onClick={() => run(act.endSlot(now.id, now.who))}>End turn</button>}{(mine || isGM) && <button onClick={() => run(act.reopenSlot(now.id))}>Give back</button>}</>
        : <><span>A player's turn{acted && !isGM && '. You have already gone'}</span>{!isGM && me && !acted && <button className="primary" onClick={() => run(act.takeSlot(now.id, me.who))}>I'll go</button>}{isGM && <button onClick={() => run(act.endSlot(now.id, 'Skipped'))}>Skip</button>}</>
        : slots(enc).length > 0 ? <><span>Everyone has gone.</span>{isGM && <button className="primary" onClick={() => run(act.nextRound(enc.round))}>Next round</button>}</> : isGM && <span>Waiting for initiative.</span>}
      {onOpen && <button onClick={onOpen}>Combat</button>}
      {error && <span className="bad-text">{error}</span>}
    </div>
  )
}
