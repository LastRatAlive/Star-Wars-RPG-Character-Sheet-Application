import { useState } from 'react'
import type { Run } from './Encounter'
import type { Ship, ZoneId } from './model'
import { PassDice } from './Pass'
import { pay } from './rules/encounter'
import { ARCS } from './rules/shipFire'
import { type Order, outcome, type Perk, type Picked, type ShipRound } from './rules/shipRound'
import { wakeable } from './rules/zones'
import type { Target } from './ShipFire'
import * as act from './shipRoundActions'

// What an order's leftover advantage or triumph can buy. Boosts for others come out of the same pot.
export function Perks({ order, slot, who, perks, round, ship, targets, onRest, run }: {
  order: Order; slot: string; who: string; perks: Perk[]; round: ShipRound; ship: Ship; targets: Target[]
  onRest: (n: number) => Promise<unknown> // strain back to the officer
  run: Run
}) {
  const [picks, setPicks] = useState<Record<number, string>>({}), [busy, setBusy] = useState(false)
  const spare = order.spare
  if (!spare || (spare.advantage <= 0 && !spare.triumph)) return null
  const hold = (p: Promise<unknown>) => { setBusy(true); run(p.finally(() => setBusy(false))) }
  const choices = (p: Perk): [string, string][] | null => p.gives.pick === 'foe' ? targets.map((t) => [t.id, t.name]) : p.gives.pick === 'zone' ? ARCS.map((a) => [a, a])
    : p.gives.pick === 'system' ? wakeable(ship).map((s) => [`${s.zone}.${s.id}`, `${s.name} (${s.zone})`]) : null
  const buy = (p: Perk, pick: string) => {
    const d = targets.find((t) => t.id === pick)?.defense, chosen: Picked = p.gives.pick === 'foe' ? { foe: pick } : p.gives.pick === 'zone' ? { zone: pick as ZoneId } : { system: pick }
    const made = outcome(order.id + act.newId(), `${order.name}: ${p.label}`, p.gives, { success: 1, succeeded: true }, { ...(pick && chosen), jump: round.jump, ...(d && { lower: ARCS.reduce((a, b) => (d[b] > d[a] ? b : a)) }) })
    hold(act.spendSpare(slot, order.id, p.cost, p.label, made).then(() => (p.gives.calmSelf ? onRest(p.gives.calmSelf) : undefined)))
  }
  const open = perks.map((p, i) => ({ p, i })).filter(({ p }) => pay(spare, p.cost) && (p.again || !order.bought?.includes(p.label)) && (!p.gives.jump || !!round.jump) && choices(p)?.length !== 0)
  return <div className="perks">
    <b>{[spare.advantage > 0 && `${spare.advantage} advantage`, spare.triumph > 0 && `${spare.triumph} triumph`].filter(Boolean).join(' and ')} to spend</b>
    {open.map(({ p, i }) => { const list = choices(p), pick = list?.some(([k]) => k === picks[i]) ? picks[i] : list?.length === 1 ? list[0][0] : ''
      return <div key={i} className="row wrap">{list && list.length > 1 && <select aria-label={`Choose for ${p.label}`} value={pick} onChange={(e) => setPicks({ ...picks, [i]: e.target.value })}><option value="">Which?</option>{list.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
        <button disabled={busy || (!!list && !pick)} onClick={() => buy(p, pick)}>{p.label}{list?.length === 1 && `: ${list[0][1]}`} ({pay(spare, p.cost)!.triumph < spare.triumph ? '1 triumph' : p.cost})</button></div> })}
    <PassDice from={who} purse={spare} onPay={(left) => hold(act.spendSpare(slot, order.id, spare.triumph > left.triumph ? spare.advantage + 1 : spare.advantage - left.advantage, 'Passed a die'))} />
    <small className="muted">Anything else: ask the GM.</small>
  </div>
}
