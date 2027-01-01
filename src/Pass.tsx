import { useContext, useState } from 'react'
import { useGuest } from './guest'
import { PassContext, type Purse } from './passContext'
import { dropDie, passDie } from './passActions'
import { pay } from './rules/encounter'
import { CHEAPEST, forWhom, type Gift, GIFTS, type Passed } from './rules/passed'

const Die = ({ d }: { d: 'b' | 's' }) => <i className={`die die-${d}`} />
const NAME = { b: 'Boost', s: 'Setback' }

// Spends what a roll has left on a die for someone's next check. `secret` keeps the name of an NPC
// the players haven't met out of a record they can read.
export function PassDice({ from, secret, purse, onPay }: { from: string; secret?: boolean; purse: Purse; onPay: (left: Purse) => void }) {
  const { sidesOf, player, turnOf, sceneFor, sideOf } = useContext(PassContext), sides = sidesOf(from), guest = useGuest()
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [given, setGiven] = useState<string[]>([])
  if (guest || (!pay(purse, CHEAPEST) && !given.length)) return null
  const side = secret ? 'foes' : sideOf(from) // only the GM rolls in secret, for an NPC
  const button = (g: Gift) => <button key={g.kind} disabled={busy || !(g.kind === 'next' ? side : to) || !pay(purse, g.cost)} onClick={() => give(g)}><Die d={g.die} /> {g.label}<small>{g.hint}. Costs {g.cost} advantage or a triumph.</small></button>
  const give = (g: Gift) => {
    const left = pay(purse, g.cost)
    if (!left) return
    setBusy(true); setError('')
    const p: Passed = { player, from: secret ? 'Someone' : from, to: g.kind === 'next' ? '' : to, die: g.die, ...(g.kind === 'next' && { side: side!, turn: turnOf(from) }), scene: sceneFor(from) }
    passDie(p).then(() => { onPay(left); setGiven((l) => [...l, `${NAME[g.die]}: ${forWhom(p)}`]) }, (e) => setError(e.message)).finally(() => setBusy(false))
  }
  const group = (label: string, names: string[]) => names.length > 0 && <optgroup label={label}>{names.map((n) => <option key={n} value={n}>{n}{n === from && ' (this roll)'}</option>)}</optgroup>
  return (
    <details className="pass-dice"><summary>Pass a boost or setback</summary>
      {error && <p className="bad-text">{error}</p>}
      {given.map((g, i) => <p key={i} className="ok-text small" role="status">✓ {g}</p>)}
      <div className="targets">{GIFTS.filter((g) => g.kind === 'next').map(button)}</div>
      <label className="row">Or choose who <select value={to} onChange={(e) => setTo(e.target.value)}><option value="">Pick someone</option>
        {group('Party', sides.party)}{group('Enemies', sides.foes)}{group('Also in the scene', sides.here)}{group('Others', sides.others)}</select></label>
      <div className="targets">{GIFTS.filter((g) => g.kind !== 'next').map(button)}</div>
      <p className="muted small">Left to spend: {Math.max(0, purse.advantage)} advantage{purse.triumph > 0 && `, ${purse.triumph} triumph`}.</p>
    </details>
  )
}

// Before a roll: the passed dice that will join it.
export function Joining({ who }: { who: string }) {
  const mine = useContext(PassContext).comingTo(who)
  return mine.length ? <p className="ok-text small joining">Joining this roll: {mine.map((p) => <span key={p.id}><Die d={p.die} /> from {p.from}</span>)}</p> : null
}

// Every die still waiting. Anyone playing can take back a mistake.
export function WaitingDice({ run }: { run: (p: Promise<unknown>) => void }) {
  const { list } = useContext(PassContext), guest = useGuest()
  return list.length ? <div className="waiting-dice"><b>Waiting for their next check</b>
    {list.map((p) => <div key={p.id} className="row item"><span><Die d={p.die} /> {forWhom(p)} <small className="muted">{NAME[p.die].toLowerCase()} from {p.from}</small></span>
      {!guest && <button aria-label={`Remove ${NAME[p.die].toLowerCase()} for ${forWhom(p)}`} onClick={() => run(dropDie(p.id))}>✕</button>}</div>)}</div> : null
}
