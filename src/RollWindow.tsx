import { useState, type ReactNode } from 'react'
import { BottomSheet } from './BottomSheet'
import { EXTRAS } from './Rolls'
import { adjust, type Change, type Die, type RealDie, settle } from './rules/roller'
import { type Situation, tickedDice } from './rules/talentDice'
import { Situations } from './Situations'
import { Joining } from './Pass'

import { Against, type Facing } from './Against'
import { RESISTS, resisting } from './rules/opposed'

export interface Asking { skill?: string; who: string; what: string; dice: Die[]; talents?: (Situation & { on: boolean })[]; damage?: number; sound?: string; hidden?: boolean }
const ORDER = 'ygbrpsw'
const WEAPONS = ['BRAWL', 'MELEE', 'RANGLT', 'RANGHVY', 'GUNN', 'LTSABER']
const LEVELS = ['', 'Easy (1)', 'Average (2)', 'Hard (3)', 'Daunting (4)', 'Formidable (5 or more)']

// One roll, laid out like the dice tray: the skill's dice and whatever is set in the tray are
// already in. Changes here are for this roll only, so the tray keeps what it had.
export function RollWindow({ ask, isGM, tray, passed, secret, destiny, onClose, onRoll }: {
  ask: Asking; isGM: boolean; tray: RealDie[]; passed: RealDie[]; secret: ReactNode; destiny: { left: number; side: string; armed: boolean; onArm: (on: boolean) => void } | null; onClose: () => void; onRoll: (dice: Die[], what: string, hidden?: boolean) => void
}) {
  const talents = ask.talents ?? []
  const [ticked, setTicked] = useState(() => talents.filter((t) => t.on).map((t) => t.key))
  const [change, setChange] = useState<Change>({})
  const [facing, setFacing] = useState<Facing | null>(null)
  const pool = adjust([...ask.dice, ...(facing ? resisting(facing.who, facing.skill) : []), ...tickedDice(talents, ticked), ...tray, ...passed], change)
  const real = pool.filter((d): d is RealDie => d !== 'x' && d !== 'e').sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
  const { dice, cleared, eased } = settle(pool), count = (d: RealDie) => real.filter((x) => x === d).length
  const move = (d: RealDie, by: number) => setChange((c) => ({ ...c, [d]: (c[d] ?? 0) + by }))
  const hard = count('p') + count('r')
  return (
    <BottomSheet title={ask.what} onClose={onClose} footer={<button className="primary roll-now" disabled={!dice.length} onClick={() => onRoll(pool, facing ? `${ask.what} against ${facing.who.name}` : ask.what, facing?.who.hidden)}>Roll {dice.length} {dice.length === 1 ? 'die' : 'dice'}</button>}>
      <div className="dice-set">{real.map((d, i) => <button key={i} aria-label={`Remove ${EXTRAS.find(([k]) => k === d)?.[1]}`} onClick={() => move(d, -1)}><i className={`big-die die-${d}`} /></button>)}</div>
      <p className="muted small">Tap a die above to take it out, or one below to add it.{tray.length > 0 && ` The ${tray.length} set in your dice tray ${tray.length === 1 ? 'is' : 'are'} already in.`}</p>
      {passed.length > 0 && <Joining who={ask.who} />}
      <p className={`small ${hard ? 'muted' : 'warn-text'}`}>{hard ? `Difficulty: ${LEVELS[Math.min(hard, 5)]}` : `No difficulty yet.${isGM ? '' : ' Ask the GM how hard it is.'}`}</p>
      {ask.skill && RESISTS[ask.skill] && <Against isGM={isGM} who={ask.who} skill={ask.skill} facing={facing} onPick={setFacing} />}
      {ask.skill && WEAPONS.includes(ask.skill) && <p className="muted small">To hit someone, close this and press Attack{ask.skill === 'BRAWL' ? ' beside Unarmed' : ' beside the weapon'}.</p>}
      {facing?.who.hidden && !ask.hidden && <p className="warn-text small">Players don't know {facing.who.name}, so this roll will be secret.</p>}
      <div className="dice-grid">{EXTRAS.map(([d, label]) => (
        <button key={d} disabled={count(d) >= 8} aria-label={`Add ${label}, ${count(d)} in this roll`} onClick={() => move(d, 1)}><i className={`big-die die-${d}`} />{label}{count(d) > 0 && <b className="badge">{count(d)}</b>}</button>))}</div>
      {talents.length > 0 && <><h3>Talents</h3><Situations list={talents} ticked={ticked} onChange={setTicked} /></>}
      {(cleared > 0 || eased > 0) && <p className="ok-text small">Your talents take away {[cleared && `${cleared} setback`, eased && `${eased} difficulty`].filter(Boolean).join(' and ')} when you roll.</p>}
      {destiny && <label className={`secret-box ${destiny.armed ? 'ok-text' : ''}`}><input type="checkbox" disabled={!destiny.left} checked={destiny.armed} onChange={(e) => destiny.onArm(e.target.checked)} /> Spend a {destiny.side} side point to upgrade one die</label>}
      {secret}
    </BottomSheet>
  )
}
