import { useState } from 'react'
import type { Run } from './Encounter'
import type { Arc } from './model'
import { DicePool, useRoll } from './Rolls'
import { canFree, type Band, BANDS, canMove, type Course, courses, gainDifficulty, handlingDice, hasEdge, hazardDice, isSmall, type Move, movesLeft, movesMade, SECOND, sidesOf, speedIn, US } from './rules/flight'
import type { Die, RollResult } from './rules/roller'
import type { ShipRound } from './rules/shipRound'
import { flyingNow, gapBetween } from './flightNow'
import * as act from './shipRoundActions'

export interface Rival { key: string; name: string; sil: number; top: number }
const DANGER = ['Clear space', 'Tricky (1 setback)', 'Dangerous (2 setback)', 'Deadly (3 setback)']
const LABEL: Record<Move, string> = { faster: 'Speed up', slower: 'Slow down', fly: 'Fly', evasive: 'Evasive Maneuvers', onTarget: 'Stay on Target', punch: 'Punch It' }
const HELP: Partial<Record<Move, string>> = { evasive: 'Shots at it and from it are harder until the end of its next turn', onTarget: 'Its shots are better, and so are shots at it, until the end of its next turn', punch: 'Straight to top speed, for 1 system strain a point' }

// One ship's speed, distances and maneuvers.
export function FlyPanel({ k, who, sil, top, handling, dice, defense, rivals, round, can, isGM, craft = [], slot, spent, pilot, run }: {
  spent?: boolean // no orders left, so only a free maneuver can be made
  pilot?: string // the player at the controls, if they're rolling for themselves
  k: string; who: string; sil: number; top: number; handling: number
  dice: Die[] // the pilot's own, for piloting checks
  defense: Record<Arc, number> // shields, as angled now
  rivals: Rival[]; round: ShipRound; can: boolean; isGM: boolean
  craft?: string[] // small craft that suffer the strain
  slot?: string // the turn whose orders this uses
  run: Run
}) {
  const rollIt = useRoll()
  const [busy, setBusy] = useState(false), [picked, setPicked] = useState(''), [from, setFrom] = useState<Arc | ''>(''), [to, setTo] = useState<Arc | ''>('')
  const f = round.flight?.[k], speed = speedIn(f, top), free = canFree(f, round.round), left = movesLeft(f, round.round, sil) + +free, second = movesMade(f, round.round) > 0
  const rival = rivals.find((r) => r.key === picked) ?? rivals[0], gap = rival && gapBetween(round, k, rival.key), now = flyingNow(round, k)
  const mine = round.turns[k]?.orders ?? [], acted = mine.some((o) => o.kind === 'action' && (!pilot || o.said === pilot))
  const hold = (p: Promise<unknown>) => { setBusy(true); run(p.finally(() => setBusy(false))) }
  const go = (move: Move, text: string, course?: Course) => {
    const flown = { key: k, who, sil, top, craft, move, ...(free && { free }), ...(course && { course, other: rival!.key }) }
    if (move !== 'fly' || !round.hazard) return hold(act.fly(flown, text, free ? undefined : slot))
    setBusy(true)
    rollIt(who, `${text} through danger`, [...dice, ...handlingDice(handling), ...hazardDice(speed, sil, round.hazard)], undefined, undefined, undefined, (r: RollResult) => hold(act.fly({ ...flown, lost: !r.succeeded }, text, free ? undefined : slot)))
  }
  const gain = () => {
    const d = gainDifficulty(round, k, rival!.key, speed, speedIn(round.flight?.[rival!.key], rival!.top))
    setBusy(true)
    rollIt(who, `${act.GAIN} over ${rival!.name}`, [...dice, ...handlingDice(handling), ...Array<Die>(d).fill('p')], undefined, undefined, undefined, (r: RollResult) => hold(act.gainEdge(k, who, rival!.key, r.succeeded, pilot)))
  }
  const button = (move: Move) => canMove(move, sil, speed, top) && <button key={move} title={HELP[move]} disabled={busy || !left} onClick={() => go(move, LABEL[move])}>{LABEL[move]}</button>
  const sides = sidesOf(sil), state = [now.evasive && 'evading', now.onTarget && 'staying on target', rival && hasEdge(round, k, rival.key, round.round) && `has the advantage over ${rival.name}`, rival && hasEdge(round, rival.key, k, round.round) && `${rival.name} has the advantage over it`].filter(Boolean).join(', ')
  return (
    <div className="fly">
      <h3>Flying</h3>
      <p>Speed <b>{speed}</b> of {top}{rival && <>, <b>{gap!.band}</b> range from {rival.name}{gap!.half && ` (halfway to ${gap!.half})`}</>}{state && `. Now ${state}`}.</p>
      {rivals.length > 1 && <div className="targets" role="group" aria-label="Distance from">{rivals.map((r) => <button key={r.key} aria-pressed={r.key === rival!.key} onClick={() => setPicked(r.key)}>{r.name}<small>{gapBetween(round, k, r.key).band}</small></button>)}</div>}
      {can && <>
        <div className="row wrap">{button('faster')}{button('slower')}
          {rival && courses(speed, gap!.band).map((c) => { const closer = BANDS.indexOf(c.to) < BANDS.indexOf(gap!.band), whole = c.whole || gap!.half === c.to
            return <button key={c.to} disabled={busy || !left} onClick={() => go('fly', `${closer ? 'Move in to' : 'Pull back to'} ${c.to} range, ${rival.name}`, c)}>{closer ? 'Move in to' : 'Pull back to'} {c.to}{!whole && ' (1 of 2)'}</button> })}
          {button('evasive')}{button('onTarget')}{button('punch')}
          {rival && isSmall(sil) && isSmall(rival.sil) && speed >= 4 && <button disabled={busy || acted} title="A piloting check, instead of firing. Ignores evasive flying, and picks which side to hit" onClick={gain}>{act.GAIN}</button>}</div>
        <p className="muted small">{free ? 'One free maneuver, bought with advantage.' : !left ? 'No maneuver left this round.' : slot ? 'One maneuver a round, and it uses one order.' : isSmall(sil) ? second ? `A second maneuver costs ${SECOND} system strain.` : `One maneuver a round, or two for ${SECOND} system strain.` : 'One maneuver a round.'}
          {!!round.hazard && ' Flying here takes a check:'}</p>
        {!!round.hazard && <DicePool dice={[...dice, ...handlingDice(handling), ...hazardDice(speed, sil, round.hazard)]} />}
        {!spent && sides.some((a) => defense[a] > 0) && <div className="row wrap"><span>Move 1 shield</span>
          <select aria-label="Take a shield from" value={from} onChange={(e) => setFrom(e.target.value as Arc)}><option value="">from</option>{sides.filter((a) => defense[a] > 0).map((a) => <option key={a} value={a}>{a} ({defense[a]})</option>)}</select>
          <select aria-label="Add a shield to" value={to} onChange={(e) => setTo(e.target.value as Arc)}><option value="">to</option>{sides.filter((a) => a !== from && defense[a] < 4).map((a) => <option key={a} value={a}>{a} ({defense[a]})</option>)}</select>
          <button disabled={busy || !from || !to || from === to || defense[from] < 1 || defense[to] > 3} onClick={() => { hold(act.shiftShields(k, who, from as Arc, to as Arc, slot)); setFrom(''); setTo('') }}>Shift{slot && ' (one order)'}</button></div>}
      </>}
      {isGM && <details><summary>Correct its speed or distance</summary><div className="row wrap">
        <label>Speed <select value={speed} onChange={(e) => run(act.placeShip(k, +e.target.value))}>{Array.from({ length: top + 1 }, (_, i) => <option key={i}>{i}</option>)}</select></label>
        {rival && <label>From {rival.name} <select value={gap!.band} onChange={(e) => run(act.placeGap(k, rival.key, e.target.value as Band))}>{BANDS.map((b) => <option key={b}>{b}</option>)}</select></label>}</div></details>}
    </div>
  )
}

// How far off each enemy is, for everyone, and how dangerous the area is, which the GM sets.
export function Distances({ round, isGM, solo, run }: { solo?: boolean; // no main ship
  round: ShipRound; isGM: boolean; run: Run }) {
  const foes = Object.entries(round.foes).filter(([, f]) => !f.down).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const wings = Object.entries(round.wings ?? {}).map(([id, w]) => ({ key: `wing:${id}`, name: w.name }))
  return (
    <section className="panel"><h2>Distances</h2>
      {!foes.length && <p className="muted">No enemy ships yet.</p>}
      {foes.map(([id, f]) => { const ours = solo ? '' : gapBetween(round, US, id).band, now = flyingNow(round, id), apart = wings.filter((w) => gapBetween(round, w.key, id).band !== ours)
        return <div key={id} className="item"><b>{f.name}</b>{ours && ` ${ours} range`}
          <small className="muted">{[f.speed !== undefined && `speed ${speedIn(round.flight?.[id], f.speed)}`, now.evasive && 'evading', now.onTarget && 'staying on target', ...apart.map((w) => `${gapBetween(round, w.key, id).band} from ${w.name}`)].filter(Boolean).join(' · ')}</small>
          {f.known && <small>Armor {f.known.armor}, hull {f.known.hull}, strain {f.known.strain}. {f.known.guns}</small>}</div> })}
      {isGM ? <label className="row">Area <select value={round.hazard ?? 0} onChange={(e) => run(act.setHazard(+e.target.value))}>{DANGER.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
        : !!round.hazard && <p className="warn-text">{DANGER[round.hazard]}: flying takes a piloting check.</p>}
      {round.jump !== undefined && <p className="row wrap"><b>{round.jump > 0 ? `Hyperspace jump in ${round.jump} round${round.jump === 1 ? '' : 's'}` : 'Ready to jump to hyperspace'}</b>
        {isGM && <><button aria-label="One round sooner" disabled={!round.jump} onClick={() => run(act.setJump(round.jump! - 1))}>−</button><button aria-label="One round later" onClick={() => run(act.setJump(round.jump! + 1))}>+</button><button onClick={() => run(act.setJump(null))}>Cancel</button></>}</p>}
    </section>
  )
}
