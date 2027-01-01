import { useGuest } from './guest'
import { spend } from './rules/shipFire'
import { Hints, Net } from './Symbols'
import { collection, onSnapshot } from 'firebase/firestore'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { type Actor, actorsOf, npcId } from './actors'
import { BottomSheet } from './BottomSheet'
import { at } from './campaign'
import { useDoc } from './data'
import * as act from './encounterActions'
import { db } from './firebase'
import type { Bio, NpcCard } from './model'
import { pruneScenes } from './sceneActions'
import { useScenes } from './scenesContext'
import { Portrait } from './Portrait'
import { DicePool, useRoll } from './Rolls'
import { type Sheet, skillDice, talentRanks, type Weapon } from './rules/character'
import { d100 } from './rules/crits'
import { against, type Band, bandsFor, EXTRA_COST, MISSED_BLAST_COST, oneHanded, pairAgainst, pairBands, pay, critTriggers, currentSlot, type Encounter, foeFrom, type Foe, type Hit, type Score, isClose, pastRange, fromKey, type Person, personFor, slots, stillToAct, turnKey } from './rules/encounter'
import { type Npc, npcDice, standing } from './rules/npc'
import { type Die, type RollResult } from './rules/roller'
import { purposeDice, rerollGone, type Situation, tickedDice } from './rules/talentDice'
import { sceneIn } from './rules/scenes'
import { Situations } from './Situations'
import { isSkilled, type Skilled, upgradesFrom, type Wards, wardsNow } from './rules/defend'
import { aimDice, aimNow, coverNow, defenseNow, guardedNow, type Stance } from './rules/stance'
import { type Active, EFFECTS, type EffectKind, effectsNow, type Effects, turnsLeft } from './rules/effects'
import { Joining, PassDice } from './Pass'
import { edge, edgeText, qualities, type Trigger, triggers as triggersOf } from './rules/qualities'
import { actionsUsed, type Cost, COSTS, overspent, type Spent, spentNow } from './rules/turn'
import { readySound, weaponSound } from './rules/sounds'
import { useHeldSound } from './sound'
import { loadCrits, useGameData, useSheets, useSkills } from './useCharacters'

export type Run = (p: Promise<unknown>) => void
export interface AttackSpec {
  who: string; weapon: Weapon; dice: Die[]; damage?: number
  lethal?: number // ranks of Lethal Blows
  rerolls?: string[] // reminders of talents that allow one
  maybe?: Situation[] // talents that depend on the target or the moment
  plus?: (skill: string, band?: Band) => { amount: number; names: string[] } // damage talents add to one hit
  at: 'foe' | 'pc'
  hidden?: boolean // the attacker is an NPC the players haven't seen
  me: Person; stance?: Stance
  burden: (w: Weapon) => number // how much harder a weapon is for them to handle
  pair?: { weapons: Armed[]; dice: (a: string, b: string) => Die[] } // the other weapons they carry, and the dice for using two
}
interface Armed { weapon: Weapon; damage?: number }
interface Caught { kind: Hit['kind']; id: string; name: string }
// Shows a person on the Scenes page.
export type Go = (p: Person) => void
interface Fighting { enc: Encounter | null; attack: (a: AttackSpec) => void; targetsOf: (side: AttackSpec['at']) => Target[] }
export const EncounterContext = createContext<Fighting>({ enc: null, attack: () => {}, targetsOf: () => [] })
// The same, for any scene.
const SceneFight = createContext<((scene: string | undefined) => Fighting) | null>(null)
const PeopleContext = createContext<{ isGM: boolean; email: string; player: string; npcs: Record<string, Npc>; bios: Record<string, Bio>; cards: Record<string, NpcCard>; go: Go; peek: (p: Person) => void }>({ isGM: false, email: '', player: '', npcs: {}, bios: {}, cards: {}, go: () => {}, peek: () => {} })
export const useEncounter = () => ({ ...useContext(EncounterContext), people: useContext(PeopleContext) })

// Everything inside acts as this person, in whatever fight they're in. Without one, dice are just rolled.
export function InScene({ of, children }: { of: string; children: ReactNode }) {
  const scene = useScenes().sceneOf(of), fightIn = useContext(SceneFight), outer = useContext(EncounterContext)
  return <EncounterContext.Provider value={fightIn?.(scene) ?? outer}>{children}</EncounterContext.Provider>
}

// Holds the fights in progress for every page. Attacks made during one ask for a target.
export function EncounterProvider({ isGM, player, email, npcs, bios: loaded, cards, go, children }: {
  isGM: boolean; player: string; email: string; npcs: Record<string, Npc> | undefined; bios: Record<string, Bio> | undefined; cards: Record<string, NpcCard>; go: Go; children: ReactNode
}) {
  const rollIt = useRoll()
  const { fights, all, sceneOf } = useScenes()
  const [open, setOpen] = useState<{ spec: AttackSpec; scene: string } | null>(null)
  const [peek, setPeek] = useState<Person | null>(null)
  const [error, setError] = useState('')
  const bios = loaded ?? {}
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  const fightIn = (scene: string | undefined) => {
    const enc = (scene && fights[scene]) || null, here = (key: string) => sceneOf(key) === scene
    const used = (a: AttackSpec, moves: number) => { if (enc) { setError(''); act.takeTurn(a.me.kind, a.me.id, enc, { actions: 1, moves }).catch((e) => setError(e.message ?? String(e))) } }
    // Attacking uses the action, and any aiming not already counted.
    const plain = (a: AttackSpec, aim: Die[] = aimDice(aimNow(a.stance, enc), false), moves = 0, plus = a.plus?.(a.weapon.skill).amount ?? 0) => { rollIt(a.who, a.weapon.name + edgeText(edge(a.weapon.qualities)), [...a.dice, ...aim], a.damage === undefined ? undefined : a.damage + plus, weaponSound(a.weapon), a.hidden); used(a, moves) }
    // Only people in the scene can be hit. NPCs lent to players are on their side. Only the GM's app
    // attacks that side, and it knows them all.
    const lent = !isGM || !enc ? [] : Object.entries(npcs ?? {}).filter(([id, n]) => n.player && !enc.foes[id] && standing(n) && here(`npc:${id}`)).map(([id, n]) => ({ id, name: n.name, state: foeFrom(n, undefined, enc, id).state, kind: 'ally' as const }))
    const party = Object.entries(bios).filter(([id]) => here(`character:${id}`)).map(([id, b]) => ({ id, name: b.name, state: '', kind: 'pc' as const }))
    const foes = Object.entries(enc?.foes ?? {}).filter(([, f]) => !f.down).map(([id, f]) => ({ id, name: f.name, state: f.state, kind: 'foe' as const }))
    const targetsOf = (side: AttackSpec['at']): Target[] => (!enc ? [] : side === 'pc' ? [...party, ...lent] : foes).sort(byName)
    // Everyone a blast could catch. Players can only land hits on enemies; the GM can on anyone.
    const near: Caught[] = !enc ? [] : [...foes, ...(isGM ? party : []), ...lent].map(({ kind, id, name }) => ({ kind, id, name })).sort(byName)
    const attack = (a: AttackSpec) => (scene && targetsOf(a.at).length ? setOpen({ spec: a, scene }) : plain(a))
    return { enc, attack, targetsOf, near, used, plain }
  }
  const spec = open?.spec, on = open && fightIn(open.scene)
  const exists = (key: string) => { const p = fromKey(key); return !!p && p.id in (p.kind === 'npc' ? npcs! : bios) }
  return (
    <SceneFight.Provider value={fightIn}><EncounterContext.Provider value={fightIn(undefined)}>
      <PeopleContext.Provider value={{ isGM, email, player, npcs: npcs ?? {}, bios, cards, go, peek: setPeek }}>{children}</PeopleContext.Provider>
      {peek && <Peek bio={peek.kind === 'character' ? bios[peek.id] : undefined} card={peek.kind === 'npc' ? cards[peek.id] : undefined} onClose={() => setPeek(null)} />}
      {error && <div className="gm-message" role="alert"><span className="bad-text">Their turn couldn't be updated: {error}</span></div>}
      {isGM && <HitEngine />}
      {isGM && npcs && Object.entries(fights).map(([id, e]) => <FightEngine key={id} enc={e} npcs={npcs} bios={bios} email={email} player={player} />)}
      {isGM && npcs && loaded && all && <CastEngine gone={[...new Set(Object.values(all.list).flatMap((s) => Object.keys(s.cast)).filter((k) => !exists(k)))].join('/')} />}
      {on?.enc && spec && <AttackDialog enc={on.enc} spec={spec} targets={on.targetsOf(spec.at)} near={on.near} npcs={npcs ?? {}} isGM={isGM} player={player} email={email} onRolled={(moves) => on.used(spec, moves)} onPlain={(aim, moves, plus) => { on.plain(spec, aim, moves, plus); setOpen(null) }} onClose={() => setOpen(null)} />}
    </EncounterContext.Provider></SceneFight.Provider>
  )
}

// A name in the turn order. It shows that person on the Scenes page: anyone for the GM, and for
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
function HitEngine() {
  const [error, setError] = useState('')
  const busy = useRef(new Set<string>())
  const line = useRef<Record<string, Promise<unknown>>>({})
  useEffect(() => onSnapshot(collection(db, at('combatHits')), (s) => s.docChanges().forEach((c) => {
    const id = c.doc.id
    if (c.type === 'removed' || busy.current.has(id)) return
    busy.current.add(id)
    // Those on the same person go one at a time, so they don't compete to save.
    const who = c.doc.get('target')
    line.current[who] = (line.current[who] ?? Promise.resolve()).then(loadCrits).then((t) => act.applyHit(id, t?.injuries ?? null)).then(() => setError(''), (e) => { busy.current.delete(id); setError(e.message ?? String(e)) })
  }), (e) => setError(e.message)), [])
  return error ? <div className="gm-message" role="alert"><span className="bad-text">A hit couldn't be applied: {error}</span></div> : null
}

// Takes people who no longer exist out of every scene.
function CastEngine({ gone }: { gone: string }) {
  useEffect(() => { if (gone) { const keys = gone.split('/'); pruneScenes((k) => !keys.includes(k)).catch(() => {}) } }, [gone])
  return null
}

// One for each fight.
function FightEngine({ enc, npcs, bios, email, player }: { enc: Encounter; npcs: Record<string, Npc>; bios: Record<string, Bio>; email: string; player: string }) {
  const [error, setError] = useState('')
  useEffect(() => {
    for (const [id, was] of Object.entries(enc.foes)) {
      if (!npcs[id]) { act.dropFoe(enc.id, id).catch(() => {}); continue }
      const now = foeFrom(npcs[id], was, enc, id)
      if ((['state', 'down', 'melee', 'ranged', 'adversary', 'prone', 'resist', 'dodge', 'side', 'stand'] as (keyof Foe)[]).some((k) => now[k] !== was[k])) act.setFoe(enc.id, id, now).catch(() => {})
    }
  }, [enc, npcs])
  // The same for NPCs fighting beside the players. One that's been taken back loses its slot.
  useEffect(() => {
    for (const k of Object.keys(enc.init)) {
      const p = fromKey(k)
      if (p?.kind !== 'npc') continue
      if (!npcs[p.id]) { act.dropInitiative(enc.id, k).catch(() => {}); continue }
      const was = enc.allies?.[p.id], now = foeFrom(npcs[p.id], undefined, enc, p.id)
      if (!was || (Object.keys({ ...was, ...now }) as (keyof Foe)[]).some((x) => now[x] !== was[x])) act.setAlly(enc.id, p.id, now).catch(() => {})
    }
  }, [enc, npcs])
  // Burn damage, as each turn starts.
  const key = turnKey(enc)
  useEffect(() => {
    const s = currentSlot(enc), p: Person | null = !s ? null : s.side === 'foe' ? { kind: 'npc', id: s.id } : s.who ? fromKey(s.key) ?? personFor(s.who, bios, npcs) : null
    if (s && p) act.burn(p.kind, p.id, s.who, enc, email, player).catch((e) => setError(e.message ?? String(e)))
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return error ? <div className="gm-message" role="alert"><span className="bad-text">A hit couldn't be applied: {error}</span></div> : null
}

export interface Target { id: string; name: string; state: string; kind: Hit['kind'] }
const NO_STATS = { melee: 0, ranged: 0, adversary: 0 }

function AttackDialog({ enc, spec, targets, near, npcs, isGM, player, email, onRolled, onPlain, onClose }: {
  enc: Encounter; spec: AttackSpec; targets: Target[]; near: Caught[]; npcs: Record<string, Npc>; isGM: boolean; player: string; email: string; onRolled: (moves: number) => void; onPlain: (aim: Die[], moves: number, plus: number) => void; onClose: () => void
}) {
  const w = spec.weapon
  const [other, setOther] = useState('') // the weapon in their other hand
  const spare = oneHanded(w.skill) ? spec.pair?.weapons.filter((x) => oneHanded(x.weapon.skill)) ?? [] : []
  const second = other === '' ? undefined : spare[+other]
  const [switched, setSwitched] = useState(false) // now hitting with the second weapon
  const inHand: Armed = switched && second ? second : { weapon: w, damage: spec.damage }
  const first = qualities(w.qualities), also = second && qualities(second.weapon.qualities)
  const canSpray = first.auto || !!also?.auto
  const [wantSpray, setSpray] = useState(false)
  const spray = canSpray && (wantSpray || first.autoOnly || !!also?.autoOnly) // firing on Auto-fire
  const [mark, setMark] = useState('') // who this hit is for, once Auto-fire moves on from the target
  const [links, setLinks] = useState(0) // extra Linked hits so far with the weapon in hand
  const q = qualities(inHand.weapon.qualities), bands = second ? pairBands(w, second.weapon) : bandsFor(w)
  const rollIt = useRoll()
  const [target, setTarget] = useState(targets.length === 1 ? targets[0].id : '')
  const [picked, setBand] = useState<Band>(bands.find((b) => b === 'Short') ?? bands[0])
  const band = bands.includes(picked) ? picked : bands[0]
  const held = aimNow(spec.stance, enc) // aimed already, this turn or last
  const [aim, setAim] = useState(held) // maneuvers spent aiming
  const [spot, setSpot] = useState(false)
  const [ticked, setTicked] = useState<string[]>([])
  const helps = tickedDice(spec.maybe ?? [], ticked), plus = spec.plus?.(w.skill, band) ?? { amount: 0, names: [] }
  const [boost, setBoost] = useState(0)
  const [setback, setSetback] = useState(0)
  const [stun, setStun] = useState(q.stunOnly)
  const [result, setResult] = useState<RollResult | null>(null)
  const [damage, setDamage] = useState(0)
  const [uses, setUses] = useState(1)
  const [purse, setPurse] = useState({ advantage: 0, triumph: 0 }) // left to spend
  const [sent, setSent] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false) // tried to close with a hit not sent yet
  const unsent = !!result?.succeeded && sent === null
  useHeldSound(result || spec.hidden ? undefined : readySound(w))
  const [error, setError] = useState('')
  const [pc, setPc] = useState<{ id: string; stats: act.PcStats } | null>(null)
  const kindOf = (id: string) => targets.find((t) => t.id === id)?.kind ?? (spec.at === 'pc' && npcs[id] ? 'ally' : spec.at) // someone just taken down is no longer listed
  const side = kindOf(target)
  useEffect(() => {
    if (side !== 'pc' || !target) return
    return act.watchPc(target, (now) => setPc({ id: target, stats: now }), (e) => setError(e.message))
  }, [side, target])
  // Keep the target's name on screen even if this hit takes it down.
  const [name, setName] = useState('')
  const stats = side === 'pc' ? (pc?.id === target ? act.pcDefends(pc.stats, enc, targets.find((t) => t.id === target)?.name ?? '') : null) : side === 'ally' && npcs[target] ? foeFrom(npcs[target], undefined, enc, target) : enc.foes[target] ?? NO_STATS
  const loads = [spec.burden(w), second ? spec.burden(second.weapon) : 0]
  const luck = edge(w.qualities) + (second ? edge(second.weapon.qualities) : 0) // advantage or threat that comes with the weapon
  const dice = second ? spec.pair!.dice(w.skill, second.weapon.skill) : spec.dice
  const extra = [...(second ? pairAgainst(w, second.weapon, band, stats ?? NO_STATS, spray ? 1 : 0, loads) : against(w, band, stats ?? NO_STATS, (spray ? 1 : 0) + loads[0])), ...aimDice(aim, spot), ...helps, ...Array<Die>(boost).fill('b'), ...Array<Die>(setback).fill('s')]
  const triggers = result ? critTriggers({ ...result, ...purse }, inHand.weapon.crit) : 0
  const bonus = (q.vicious + (spec.lethal ?? 0) + (uses - 1)) * 10

  const go = () => {
    const targetName = targets.find((t) => t.id === target)?.name ?? ''
    setName(targetName); setMark(target)
    onRolled(Math.max(0, aim - held))
    if (stats?.dodge) act.payDodge({ encounter: enc.id, by: email, player, attacker: spec.hidden ? 'Someone' : spec.who, weapon: spec.hidden ? '' : w.name, kind: side, target }, stats.dodge).catch((e) => setError(`Their dodge couldn't be paid for: ${e.message}`))
    rollIt(spec.who, `${w.name}${second ? ` and ${second.weapon.name}` : ''} at ${targetName}${edgeText(luck)}`, [...dice, ...extra], spec.damage === undefined ? undefined : spec.damage + plus.amount, weaponSound(w), spec.hidden, (raw) => { const r = { ...raw, advantage: raw.advantage + luck }; setResult(r); setPurse({ advantage: r.advantage, triumph: r.triumph }); setDamage((spec.damage ?? 0) + plus.amount + Math.max(0, r.success)) }, true)
  }
  const send = (crit: boolean) => {
    setError(''); setLeaving(false)
    const hit: Hit = {
      encounter: enc.id, by: email, player, attacker: spec.hidden ? 'Someone' : spec.who, weapon: spec.hidden ? '' : inHand.weapon.name, kind: kindOf(mark), target: mark,
      damage: Math.max(0, Math.round(damage)), pierce: q.pierce, stun, crit: crit ? { roll: d100(), bonus } : null, close: isClose(inHand.weapon.skill),
    }
    setSent('')
    act.sendHit(hit).then((id) => { setSent(id); if (crit && inHand.weapon.crit) setPurse((p) => spend(p, uses, inHand.weapon.crit!, false)) }, (e) => { setSent(null); setError(e.message) })
  }
  // Another hit from the same roll, once it's paid for.
  const more = (next: Armed, who = target) => {
    const left = pay(purse, EXTRA_COST)
    if (!left || !result) return
    setPurse(left); setSent(null); setUses(1); setSwitched(next === second); setMark(who)
    setName(targets.find((t) => t.id === who)?.name ?? name)
    setLinks(next === inHand ? links + 1 : 0)
    setDamage((next.damage ?? 0) + Math.max(0, result.success))
    if (next === second && !switched) setStun(qualities(next.weapon.qualities).stunOnly)
  }
  const canPay = !!pay(purse, EXTRA_COST)
  const step = (label: string, n: number, set: (n: number) => void) => <span className="stepper"><i className={`die die-${label === 'Boost' ? 'b' : 's'}`} />{label} <button aria-label={`Less ${label}`} disabled={!n} onClick={() => set(n - 1)}>−</button><b>{n}</b><button aria-label={`More ${label}`} onClick={() => set(n + 1)}>+</button></span>
  return (
    <BottomSheet title={`${spec.who}: ${w.name}`} onClose={() => (unsent ? setLeaving(true) : onClose())} footer={unsent && leaving && <div className="unsent" role="alert">
      <p className="warn-text">This hit on {name} hasn't been sent, so it won't do any damage. Press the Hit button first.</p>
      <div className="row wrap"><button className="primary" onClick={() => setLeaving(false)}>Go back</button><button onClick={onClose}>Close without hitting</button></div></div>}>
      {error && <p className="bad-text">{error}</p>}
      {spec.rerolls?.map((n) => <p key={n} className={`${rerollGone(n) ? 'muted' : 'ok-text'} small`}>{n}</p>)}
      {!result ? <div className="attack">
        <h3>Target</h3>
        <div className="targets">{targets.map((t) => <button key={t.id} aria-pressed={target === t.id} onClick={() => setTarget(t.id)}>{t.name}{t.state && <small>{t.state}</small>}</button>)}</div>
        {!isClose(w.skill) && <><h3>Range</h3><div className="targets bands">{bands.map((b) => <button key={b} aria-pressed={band === b} onClick={() => setBand(b)}>{b}</button>)}</div>
          {pastRange(w, band) && <p className="warn-text">That's past this weapon's {w.range.toLowerCase()} range. Check with the GM.</p>}</>}
        {spare.length > 0 && <label className="row">Other hand <select value={other} onChange={(e) => setOther(e.target.value)}><option value="">Nothing, or not attacking with it</option>{spare.map((x, i) => <option key={i} value={i}>{x.weapon.name}</option>)}</select></label>}
        {second && <p className="muted small">A combined check: {w.skill === second.weapon.skill ? 'one' : 'two'} harder, with your lower skill and characteristic. Both must be one-handed.</p>}
        {canSpray && <label className="toggle"><input type="checkbox" checked={spray} disabled={first.autoOnly || !!also?.autoOnly} onChange={(e) => setSpray(e.target.checked)} /> Auto-fire: one harder, with a chance of extra hits</label>}
        {spray && targets.length > 1 && <p className="muted small">Spraying more than one target? Decide now, and aim at the hardest one to hit.</p>}
        {[w, second?.weapon].map((x, i) => x && loads[i] > 0 && <p key={i} className="warn-text">{x.name} is too much for them to handle well: {loads[i]} harder.</p>)}
        <h3>Aiming</h3>
        <div className="targets">{['No', 'One maneuver', 'Two maneuvers'].map((l, i) => <button key={l} aria-pressed={aim === i} onClick={() => setAim(i)}>{l}</button>)}</div>
        {aim > held && <p className="muted small">Uses {aim - held === 1 ? 'a maneuver' : 'both maneuvers'} this turn.</p>}
        {aim > 0 && <label className="toggle"><input type="checkbox" checked={spot} onChange={(e) => setSpot(e.target.checked)} /> At something in particular, such as a weapon or a leg (setback instead of boost)</label>}
        {!!spec.maybe?.length && <><h3>Talents</h3><Situations list={spec.maybe} ticked={ticked} onChange={setTicked} /></>}
        {plus.amount > 0 && <p className="muted small">{plus.names.join(' and ')}: +{plus.amount} damage on this hit.</p>}
        {stats && <Guarding wards={stats} close={isClose(w.skill)} />}
        <div className="row wrap">{step('Boost', boost, setBoost)}{step('Setback', setback, setSetback)}</div>
        {q.canStun && <label className="toggle"><input type="checkbox" checked={stun} onChange={(e) => setStun(e.target.checked)} /> {inHand.weapon.skill === 'BRAWL' ? 'Strain instead of wounds' : 'Set to stun'}</label>}
        {q.canStun && stun && !['Engaged', 'Short'].includes(band) && <p className="warn-text">Set to stun, a weapon only reaches short range.</p>}
        <p><DicePool dice={[...dice, ...extra]} /></p>
        <Joining who={spec.who} />
        <p className="muted small">Difficulty and the target's defenses are already in. Dice you set in the tray join too.</p>
        <div className="row wrap"><button className="primary roll-now" disabled={!target || !stats} onClick={go}>{target ? 'Roll attack' : 'Pick a target'}</button><button onClick={() => onPlain([...aimDice(aim, spot), ...helps], Math.max(0, aim - held), plus.amount)}>Roll without a target</button></div>
      </div> : <div className="attack" role="status">
        <span className="big-result"><strong className={result.succeeded ? 'ok-text' : 'bad-text'}>{result.succeeded ? 'Hit' : 'Miss'}</strong><Net r={result} /></span>
        {luck !== 0 && <p className="muted small">Includes{edgeText(luck).replace(/[()]/g, '')}.</p>}
        {result.succeeded && sent === null && <>
          <label className="row">Damage <input type="number" min={0} max={500} value={damage} onChange={(e) => setDamage(+e.target.value)} /> {stun ? 'stun' : ''}{q.pierce > 0 && ` · ignores ${q.pierce} soak`}</label>
          {switched && q.canStun && <label className="toggle"><input type="checkbox" checked={stun} onChange={(e) => setStun(e.target.checked)} /> {inHand.weapon.skill === 'BRAWL' ? 'Strain instead of wounds' : 'Set to stun'}</label>}
          {triggers > 1 && <span className="stepper">Critical triggers to use <button aria-label="Fewer triggers" disabled={uses === 1} onClick={() => setUses(uses - 1)}>−</button><b>{uses} of {triggers}</b><button aria-label="More triggers" disabled={uses === triggers} onClick={() => setUses(uses + 1)}>+</button></span>}
          <div className="row wrap">
            {triggers > 0 && <button className="primary roll-now" onClick={() => send(true)}>Hit {name}{second && ` with ${inHand.weapon.name}`} and roll crit{bonus > 0 && ` (+${bonus})`}</button>}
            <button className={triggers ? '' : 'primary roll-now'} onClick={() => send(false)}>Hit {name}{second && ` with ${inHand.weapon.name}`}{triggers > 0 && ', no crit'}</button>
          </div></>}
        {sent !== null && <Reply id={sent} />}
        {result.succeeded && sent && <Triggers key={sent} list={triggersOf(inHand.weapon.qualities)} name={name} purse={purse} onPay={setPurse}
          make={(t) => ({ encounter: enc.id, by: email, player, attacker: spec.hidden ? 'Someone' : spec.who, weapon: spec.hidden ? '' : inHand.weapon.name, kind: kindOf(mark), target: mark, damage: t.kind === 'burning' ? Math.max(0, inHand.damage ?? 0) : 0, pierce: q.pierce, stun: false, crit: null, effect: { kind: t.kind, n: t.n } })} />}
        {result.succeeded && sent && links < q.linked && !(spray && q.auto) && <p><button disabled={!canPay} onClick={() => more(inHand)}>Hit again, Linked ({COST_TEXT})</button></p>}
        {result.succeeded && sent && spray && q.auto && <><h3>Auto-fire</h3><p className="muted small">Each extra hit takes {COST_TEXT}. Who does the next one hit?</p>
          <div className="targets">{targets.map((t) => <button key={t.id} disabled={!canPay} onClick={() => more(inHand, t.id)}>{t.name}{t.state && <small>{t.state}</small>}</button>)}</div></>}
        {result.succeeded && sent && second && !switched && <p><button className="primary" disabled={!canPay} onClick={() => more(second)}>Also hit with {second.weapon.name} ({COST_TEXT})</button></p>}
        {q.blast > 0 && (!result.succeeded || sent) && <Blast key={String(switched)} rating={q.blast} hit={result.succeeded} success={result.success} purse={purse} onPay={setPurse} near={near} target={{ kind: kindOf(mark), id: mark }} isGM={isGM}
          make={(c, damage) => ({ encounter: enc.id, by: email, player, attacker: spec.hidden ? 'Someone' : spec.who, weapon: spec.hidden ? '' : `${inHand.weapon.name} (blast)`, kind: c.kind, target: c.id, damage, pierce: q.pierce, stun, crit: null })} />}
        <Hints r={{ ...result, ...purse }} where={['fight']} noCrit />
        <PassDice from={spec.who} secret={spec.hidden} purse={purse} onPay={setPurse} />
      </div>}
    </BottomSheet>
  )
}

// Why an attack got harder.
export function Guarding({ wards, close }: { wards: Wards; close: boolean }) {
  const list = [wards.dodge && `dodging (${wards.dodge})`, close ? wards.stand && `in Defensive Stance (${wards.stand})` : wards.side && `using Side Step (${wards.side})`].filter(Boolean)
  return list.length ? <p className="warn-text small">They're {list.join(' and ')}, so the difficulty is upgraded {upgradesFrom(wards, close) === 1 ? 'once' : `${upgradesFrom(wards, close)} times`}.</p> : null
}

const COST_TEXT = `${EXTRA_COST} advantage or a triumph`

// Qualities the roll can still pay to set off on whoever was just hit. Each works once per hit,
// except Sunder.
export function Triggers({ list, name, purse, onPay, make }: { list: Trigger[]; name: string; purse: { advantage: number; triumph: number }; onPay: (p: { advantage: number; triumph: number }) => void; make: (t: Trigger) => Hit }) {
  const [sent, setSent] = useState<{ kind: string; id: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!list.length) return null
  const go = (t: Trigger) => {
    const left = pay(purse, t.cost)
    if (!left) return
    setError(''); setBusy(true)
    act.sendHit(make(t)).then((id) => { onPay(left); setSent((s) => [...s, { kind: t.kind, id }]) }, (e) => setError(e.message)).finally(() => setBusy(false))
  }
  return (
    <div className="triggers"><h3>Effects on {name}</h3>
      {error && <p className="bad-text">{error}</p>}
      <div className="targets">{list.map((t) => { const done = t.kind !== 'sunder' && sent.some((s) => s.kind === t.kind); return (
        <button key={t.kind} disabled={busy || done || !pay(purse, t.cost)} onClick={() => go(t)}>{done && '✓ '}{t.label}<small>{t.does}. Costs {t.cost} advantage or a triumph.</small></button>) })}</div>
      {list.some((t) => t.kind === 'prone') && <p className="muted small">Knockdown costs one more advantage for each size larger than a person.</p>}
      {sent.map((s) => <Reply key={s.id} id={s.id} />)}
    </div>
  )
}

// Everyone close to the target takes the blast. On a miss it can still go off, and then the
// target is caught in it too.
function Blast({ rating, hit, success, purse, onPay, near, target, isGM, make }: {
  rating: number; hit: boolean; success: number; purse: { advantage: number; triumph: number }; onPay: (p: { advantage: number; triumph: number }) => void
  near: Caught[]; target: { kind: Hit['kind']; id: string }; isGM: boolean; make: (c: Caught, damage: number) => Hit
}) {
  const keyOf = (c: { kind: string; id: string }) => `${c.kind}:${c.id}`
  const [on, setOn] = useState<string[]>(hit ? [] : [keyOf(target)])
  const [sent, setSent] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const left = pay(purse, hit ? EXTRA_COST : MISSED_BLAST_COST, hit), damage = rating + (hit ? Math.max(0, success) : 0)
  const list = near.filter((c) => !hit || keyOf(c) !== keyOf(target)), caught = list.filter((c) => on.includes(keyOf(c)))
  if (sent) return <div><h3>Blast</h3>{error && <p className="bad-text">{error}</p>}{sent.map((id) => <Reply key={id} id={id} />)}</div>
  if (!left) return <p className="muted">Blast doesn't go off{hit ? ' any wider' : ''}: it takes {hit ? COST_TEXT : `${MISSED_BLAST_COST} advantage on a miss`}.</p>
  // Each is a hit of its own, so one that fails to send doesn't hold up the rest.
  const go = () => {
    setError('')
    Promise.allSettled(caught.map((c) => act.sendHit(make(c, damage)))).then((all) => {
      const ok = all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])), bad = caught.filter((_, i) => all[i].status === 'rejected')
      if (ok.length) onPay(left)
      if (ok.length) setSent(ok)
      if (bad.length) setError(`Not sent for ${bad.map((c) => c.name).join(', ')}. Tell the GM: ${damage} damage each, before soak.`)
    })
  }
  return (
    <div><h3>Blast {rating}</h3>
      {error && <p className="bad-text">{error}</p>}
      <p className="muted small">{hit ? 'Catches everyone engaged with the target' : 'It missed, but can still go off and catch the target and everyone engaged with them'}, for {damage} damage each. Uses {hit ? COST_TEXT : `${MISSED_BLAST_COST} advantage`}.{!isGM && ' It catches friends too, so tell the GM if any are that close.'}</p>
      <div className="targets">{list.map((c) => { const k = keyOf(c); return <button key={k} aria-pressed={on.includes(k)} onClick={() => setOn(on.includes(k) ? on.filter((x) => x !== k) : [...on, k])}>{c.name}</button> })}</div>
      {list.length === 0 ? <p className="muted">Nobody else is in the fight.</p> : <p><button className="primary" disabled={!caught.length} onClick={go}>{caught.length ? `Set it off on ${caught.length}` : 'Pick who is close by'}</button></p>}
    </div>
  )
}

const EFFECT_TEXT: Record<EffectKind, string> = {
  burning: 'Takes damage as each turn starts. An action and a Coordination check may put it out: Average, or Easy on soft ground.',
  disoriented: 'A setback on every check, already added to rolls from this app.',
  immobilized: "Can't use maneuvers. If ensnared, an action and a Hard Athletics check breaks free.",
  prone: 'A setback on close attacks. Easier to hit up close, harder from range.',
  staggered: "Can't use actions, or trade one for a maneuver.",
}

// What hits have done to someone, with a way to end each.
function Suffering({ on, enc, name, foe, take }: { on: Active; enc: Encounter; name: string; foe?: string; take: (m: act.Move) => void }) {
  return <>{EFFECTS.filter((k) => on[k]).map((k) => { const left = turnsLeft(on[k]!, enc, name, foe); return (
    <div key={k} className="row item"><span><b className="warn-text">{k[0].toUpperCase()}{k.slice(1)}</b>{left !== Infinity && ` · ${left} turn${left === 1 ? '' : 's'} left`}<small className="muted"> {EFFECT_TEXT[k]}</small></span>
      {k === 'prone' && <button onClick={() => take({ moves: 1, clear: k })}>Stand up</button>}<button onClick={() => take({ clear: k })}>Clear</button></div>) })}</>
}

// Talents that work while someone else is attacking.
function Defending({ skilled: k, stance, enc, name, foe, take }: { skilled: Skilled; stance?: Stance; enc: Encounter; name: string; foe?: string; take: (m: act.Move) => void }) {
  const s = stance?.fight === enc.id ? stance : undefined, now = wardsNow(s, enc, Infinity, name, foe)
  const amounts = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
  const picker = (label: string, key: 'dodge' | 'parry' | 'reflect', options: number[]) => !!s?.[key] && options.length > 1 && <label>{label} <select value={s[key]} onChange={(e) => take({ stance: { [key]: +e.target.value } })}>{options.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
  // Taking one back in the same round returns what it cost.
  const brace = (key: 'side' | 'stand', label: string) => { const on = now[key]; return k[key] > 0 && (on ? <button aria-pressed onClick={() => { const fresh = s![key]!.round === enc.round; take({ stance: { [key]: undefined }, ...(fresh && { moves: -1, strain: -on }) }) }}>✓ {label} ({on})</button>
    : amounts(k[key]).map((n) => <button key={n} onClick={() => take({ moves: 1, strain: n, stance: { [key]: { n, round: enc.round } } })}>{label}{k[key] > 1 && ` ${n}`}<small> a maneuver, {n} strain</small></button>)) }
  return (
    <>
      <h3>When attacked</h3>
      <div className="row wrap">
        {k.dodge > 0 && <button aria-pressed={!!s?.dodge} onClick={() => take({ stance: { dodge: s?.dodge ? undefined : k.dodge } })}>{s?.dodge ? '✓ Dodging' : 'Dodge attacks'}</button>}{picker('Strain each time', 'dodge', amounts(k.dodge))}
        {k.parry > 0 && <button aria-pressed={!!s?.parry} onClick={() => take({ stance: { parry: s?.parry ? undefined : k.parryCosts[0] } })}>{s?.parry ? '✓ Parrying' : 'Parry hits'}</button>}{picker('Parry costs', 'parry', k.parryCosts)}
        {k.reflect > 0 && <button aria-pressed={!!s?.reflect} onClick={() => take({ stance: { reflect: s?.reflect ? undefined : k.reflectCosts[0] } })}>{s?.reflect ? '✓ Reflecting' : 'Reflect hits'}</button>}{picker('Reflect costs', 'reflect', k.reflectCosts)}
      </div>
      {(k.side > 0 || k.stand > 0) && <div className="row wrap">{brace('side', 'Side Step')}{brace('stand', 'Defensive Stance')}</div>}
      <p className="muted small">{[k.dodge > 0 && 'Dodge upgrades every attack against them, and costs its strain each time.', k.parry > 0 && `Parry takes ${2 + k.parry} off a close hit, with a melee weapon or lightsaber in hand.`, k.reflect > 0 && `Reflect takes ${2 + k.reflect} off a ranged hit, with a lightsaber in hand.`, k.side > 0 && 'Side Step upgrades ranged attacks until their next turn.', k.stand > 0 && 'Defensive Stance upgrades close attacks until their next turn.', 'Switches stay on until you turn them off, and wait when there is too little strain left.'].filter(Boolean).join(' ')}</p>
    </>
  )
}

// One person's turn in the fight: what they've used of it, and their stance.
export function Turn({ kind, id, name, stance, spent, effects, base, minion, skilled, run }: { skilled?: Skilled; kind: Person['kind']; id: string; name: string; stance?: Stance; spent?: Spent; effects?: Effects; base: { melee: number; ranged: number; held?: number }; minion?: boolean; run: Run }) {
  const { enc } = useContext(EncounterContext)
  if (!enc) return null
  const foe = kind === 'npc' ? id : undefined
  const cover = coverNow(stance, enc), guarded = guardedNow(stance, enc, name, foe), aim = aimNow(stance, enc)
  const now = defenseNow(base, stance, enc, name, foe), used = spentNow(spent, enc), actions = actionsUsed(used)
  const take = (m: act.Move) => run(act.takeTurn(kind, id, enc, m))
  const facts = [
    (cover > 0 || guarded) && `Defense is now ${now.melee} melee, ${now.ranged} ranged.`,
    guarded && 'Guarded adds a setback to their attacks, until the end of their next turn.',
    aim > 0 && `Aiming gives the next attack ${aim} boost. Doing anything else first loses it.`,
  ].filter(Boolean)
  return (
    <div className="stances">
      <h3>This turn</h3>
      <Suffering on={effectsNow(effects, enc, name, foe)} enc={enc} name={name} foe={foe} take={take} />
      <div className="row wrap">
        <button aria-pressed={actions > 0} disabled={used.cost === 'action' && !used.actions} onClick={() => take({ actions: used.actions ? -1 : 1 })}>{actions ? '✓ ' : ''}Action</button>
        {[1, 2].map((n) => <button key={n} aria-pressed={used.moves >= n} onClick={() => take({ moves: used.moves >= n ? -1 : 1 })}>{used.moves >= n ? '✓ ' : ''}{n === 1 ? 'Maneuver' : 'Second maneuver'}</button>)}
      </div>
      {used.moves >= 2 && <label className="row">Second maneuver cost <select value={used.cost} onChange={(e) => take({ cost: e.target.value as Cost })}>{(Object.keys(COSTS) as Cost[]).filter((c) => !minion || c !== 'strain').map((c) => <option key={c} value={c}>{COSTS[c]}</option>)}</select></label>}
      {overspent(used) && <p className="warn-text">That's more than one turn usually allows{used.moves > 2 && ` (${used.moves} maneuvers)`}. Check with the GM.{used.moves > 2 && <> <button onClick={() => take({ moves: -1 })}>Take one off</button></>}</p>}
      <div className="row wrap">
        <button aria-pressed={aim > 0} disabled={aim > 1} onClick={() => take({ moves: 1, aim: 1 })}>{aim ? `Aiming (${aim})` : 'Aim'}</button>
        {aim > 0 && <button onClick={() => take({ stance: { aim: 0 } })}>Stop aiming</button>}
        <button aria-pressed={cover > 0} onClick={() => take(cover ? { stance: { cover: 0 } } : { moves: 1, stance: { cover: 1 } })}>{cover ? 'Leave cover' : 'Take cover'}</button>
        {cover > 0 && <label>Cover gives <select value={cover} onChange={(e) => take({ stance: { cover: +e.target.value } })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
        <button aria-pressed={guarded} onClick={() => take(guarded ? { stance: { guard: undefined } } : { moves: 1, stance: { guard: enc.round } })}>{guarded ? 'Drop guard' : 'Guarded stance'}</button>
      </div>
      {skilled && isSkilled(skilled) && <Defending skilled={skilled} stance={stance} enc={enc} name={name} foe={foe} take={take} />}
      <p className="muted small">{facts.length ? facts.join(' ') : 'Aim, cover and guarded stance each use a maneuver. Tick the rest yourself, such as moving or a skill check.'}</p>
    </div>
  )
}

// What the hit did, once the GM's app has worked it out.
export function Reply({ id }: { id: string }) {
  const said = useDoc<{ who: string; what: string }>(at(`rolls/${id || '_'}`), !!id)
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 5000); return () => clearTimeout(t) }, [])
  if (said) return <p className="note"><b>{said.who}</b> {said.what}</p>
  return <p className="muted">{slow ? "Sent. It lands as soon as the GM's app is open." : 'Applying…'}</p>
}

// Rolls Cool or Vigilance for each of these in turn. Everyone who rolls gets a slot of their own.
export function Initiative({ actors, sheets, lent, run, save, onLeaveOut }: { save: (key: string, who: string, score: Score) => Promise<unknown>; actors: Actor[]; sheets: Record<string, Sheet>; lent: Record<string, Npc>; run: Run; onLeaveOut?: (key: string) => void }) {
  const rollIt = useRoll()
  const [picked, setPicked] = useState('')
  const [busy, setBusy] = useState('')
  const a = actors.find((x) => x.key === picked) ?? actors[0]
  const sheet = a && !a.npc ? sheets[a.id] : undefined
  const { data } = useGameData(sheet)
  const { skills } = useSkills()
  if (!a) return <span className="muted">No character to roll for.</span>
  const ready = a.npc ? !!skills : !!data && !!sheet && sheet.specs.every((s) => data.specs[s.key])
  const go = (skill: 'COOL' | 'VIGIL', label: string) => {
    setBusy(a.key); setTimeout(() => setBusy((b) => (b === a.key ? '' : b)), 3000)
    rollIt(a.name, `Initiative (${label})`, a.npc ? npcDice(lent[a.id], skill, skills!) : [...skillDice(sheet!, skill, data!), ...purposeDice(talentRanks(sheet!, data!.specs), 'initiative')], undefined, undefined, undefined,
      (r) => run(save(a.key, a.name, { s: Math.max(0, r.success), a: r.advantage })))
  }
  return <span className="row wrap tight">
    {actors.length === 1 && onLeaveOut && <b>{a.name}</b>}
    {actors.length > 1 && <select aria-label="Roll as" value={a.key} onChange={(e) => setPicked(e.target.value)}>{actors.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select>}
    <button className="primary" title="You were ready for this fight" disabled={!ready || busy === a.key} onClick={() => go('COOL', 'Cool')}>Cool</button>
    <button className="primary" title="It took you by surprise" disabled={!ready || busy === a.key} onClick={() => go('VIGIL', 'Vigilance')}>Vigilance</button>
    {onLeaveOut && <button title={`${a.name} isn't in this scene`} onClick={() => onLeaveOut(a.key)}>Not here</button>}
  </span>
}

// Across the top of every page while a fight is on: whose turn it is, and what to do about it.
export function CombatStrip({ enc, scene, isGM, email, bios, lent, onOpen }: { enc: Encounter; scene: string; isGM: boolean; email: string; bios: Record<string, Bio>; lent: Record<string, Npc>; onOpen: (() => void) | null }) {
  const [error, setError] = useState('')
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const sheets = useSheets(isGM, email)
  const now = currentSlot(enc)
  const { sceneOf, live } = useScenes(), at = sceneIn(enc.id)
  const all = isGM || !sheets ? [] : actorsOf(sheets, bios, lent).filter((a) => sceneOf(a.key) === at)
  const toRoll = all.filter((a) => !enc.init[a.key])
  const ready = stillToAct(enc).filter((x) => all.some((a) => a.key === x.key)), rolled = all.some((a) => enc.init[a.key])
  const guest = useGuest()
  const mine = !isGM && !!now && now.side === 'pc' && all.some((a) => (now.key ? a.key === now.key : !!now.who && a.name === now.who))
  const several = all.filter((a) => enc.init[a.key]).length > 1
  // Those with nobody in this fight only follow the one on the table.
  if (!isGM && !all.length && live.on !== at) return null
  return (
    <div className={`gm-message combat-strip ${onOpen ? '' : 'stuck'} ${mine || (isGM && now?.side === 'foe') ? 'your-turn' : ''}`} role="status">
      <b>{scene && `${scene} · `}Round {enc.round}</b>
      {!isGM && !guest && sheets && toRoll.length > 0 && <><span>Roll initiative{toRoll.length > 1 && ' for each of yours here'}. Cool if you were ready, Vigilance if surprised.</span><Initiative actors={toRoll} sheets={sheets} lent={lent} run={run} save={(...a) => act.playerInitiative(enc.id, ...a)} /></>}
      {now ? now.side === 'foe' ? <><span><PersonLink who={now.name} foe={now.id} />'s turn</span>{isGM && <button className="primary" onClick={() => run(act.foeDone(enc.id, now.id, true))}>End turn</button>}</>
        : now.who ? <><span>{mine ? <PersonLink who={now.who} foe={npcId(now.key)}>{several ? `Your turn: ${now.who}` : 'Your turn'}</PersonLink> : <><PersonLink who={now.who} foe={npcId(now.key)} />'s turn</>}</span>{(mine || isGM) && <button className="primary" onClick={() => run(act.endSlot(enc.id, now.id, now.who, now.key))}>End turn</button>}{(mine || isGM) && <button onClick={() => run(act.reopenSlot(enc.id, now.id))}>Give back</button>}</>
        : <><span>A player's turn{rolled && !ready.length && !isGM && '. You have already gone'}</span>{ready.map((x) => <button key={x.key} className="primary" onClick={() => run(act.takeSlot(enc.id, now.id, x))}>{several ? `${x.who} goes` : "I'll go"}</button>)}{isGM && <button onClick={() => run(act.endSlot(enc.id, now.id, 'Skipped'))}>Skip</button>}</>
        : slots(enc).length > 0 ? <><span>Everyone has gone.</span>{isGM && <button className="primary" onClick={() => run(act.nextRound(enc.id, enc.round))}>Next round</button>}</> : isGM && <span>Waiting for initiative.</span>}
      {onOpen && <button onClick={onOpen}>Open</button>}
      {error && <span className="bad-text">{error}</span>}
    </div>
  )
}
