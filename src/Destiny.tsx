import { useState } from 'react'
import * as act from './actions'
import { type RollResult, roll } from './rules/roller'

type Run = (p: Promise<unknown>) => void
type OnRolled = (r: RollResult) => void

// Each player rolls one Force die for the shared pool when the GM opens it.
export const rollForDestiny = (player: string, onRolled: OnRolled) => {
  const r = roll(['w'])
  return act.joinDestiny(player, r.light, r.dark).then(() => onRolled(r))
}
export const mayRoll = (pool: act.Destiny | null | undefined, player: string, isGM: boolean) => !isGM && !!pool?.open && !pool.rolled?.includes(player)

// The shared destiny pool. Players spend light side points and the GM spends dark ones; each
// point spent turns over to the other side.
export function DestinyPool({ pool, player, isGM, players, armed, onArm, onRolled, run }: {
  pool: act.Destiny | null; player: string; isGM: boolean; players: number; armed: boolean; onArm: (on: boolean) => void; onRolled: OnRolled; run: Run
}) {
  const [setup, setSetup] = useState(false)
  const [fresh, setFresh] = useState(false)
  if (!pool || (!pool.open && pool.light + pool.dark === 0 && !setup)) return isGM ? <div className="destiny"><b>Destiny</b><button onClick={() => run(act.openDestiny())}>Start destiny rolls</button><small className="muted">Each player gets a button to roll one Force die.</small></div> : null
  const { light, dark, last, open, rolled = [] } = pool
  const side = isGM ? 'dark' : 'light', left = pool[side], any = light + dark > 0
  const missing = Math.max(0, players - rolled.length)
  const finish = () => { const r = roll(Array(missing).fill('w')); run(act.closeDestiny(r.light, r.dark).then(() => onRolled(r))) }
  return (
    <div className="destiny">
      <div className="row"><b>Destiny</b><span className="points" role="img" aria-label={`${light} light side, ${dark} dark side`}>
        {Array.from({ length: light }, (_, i) => <i key={`l${i}`} className="light" />)}{Array.from({ length: dark }, (_, i) => <i key={`d${i}`} />)}{light + dark === 0 && <span className="muted">Empty</span>}</span></div>
      <small className="muted">{light} light, {dark} dark{last && ` · ${last}`}</small>
      {mayRoll(pool, player, isGM) && <button className="primary" onClick={() => run(rollForDestiny(player, onRolled))}>Roll for destiny</button>}
      {isGM && open && <>
        <small>{rolled.length} of {players} players have rolled{rolled.length > 0 && `: ${rolled.join(', ')}`}</small>
        <div className="row wrap">{missing > 0 && <button onClick={finish}>Roll for the other {missing}</button>}<button onClick={() => run(act.closeDestiny(0, 0))}>Close rolling</button></div>
      </>}
      {any && <label className={`secret-box ${armed ? 'ok-text' : ''}`}><input type="checkbox" disabled={left === 0} checked={armed} onChange={(e) => onArm(e.target.checked)} /> Use a {side} side point on my next roll</label>}
      {armed && <small className="muted">Upgrades one ability die. The point is spent when you roll.</small>}
      <div className="row wrap">{any && <button disabled={left === 0} title="For a lucky detail in the story, or to upgrade someone else's roll" onClick={() => run(act.spendDestiny(side, player))}>Spend one now</button>}
        {isGM && <button aria-expanded={setup} onClick={() => { setSetup(!setup); setFresh(false) }}>{setup ? 'Done' : 'Set up'}</button>}</div>
      {isGM && setup && <>
        {(['light', 'dark'] as const).map((s) => <div key={s} className="stepper"><i className={`die ${s === 'light' ? 'die-w' : 'die-s'}`} /><span>{s === 'light' ? 'Light side' : 'Dark side'}</span>
          <button aria-label={`Less ${s} side`} disabled={pool[s] === 0} onClick={() => run(act.adjustDestiny(s, -1))}>−</button><b>{pool[s]}</b>
          <button aria-label={`More ${s} side`} onClick={() => run(act.adjustDestiny(s, 1))}>+</button></div>)}
        {fresh ? <div className="row wrap"><span>Clear the pool and let everyone roll again?</span><button onClick={() => { setSetup(false); run(act.openDestiny()) }}>Yes, new session</button><button onClick={() => setFresh(false)}>Cancel</button></div>
          : <div className="row wrap"><button onClick={() => setFresh(true)}>New session</button><button title="For the end of a session. Nobody rolls until you start again" onClick={() => { setSetup(false); run(act.clearDestiny()) }}>Clear the pool</button></div>}
      </>}
    </div>
  )
}
