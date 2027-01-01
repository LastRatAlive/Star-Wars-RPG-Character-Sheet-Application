import { type ReactNode, useState } from 'react'
import { at } from './campaign'
import { useCollection } from './data'
import type { Run } from './Encounter'
import { Distances } from './Flight'
import type { Craft, Department, Member } from './model'
import { officerDice } from './officerDice'
import { Opposing } from './Opposing'
import { currentSlot, slots } from './rules/encounter'
import type { EnemyShip } from './rules/shipFire'
import type { ShipRound } from './rules/shipRound'
import { wingOf } from './rules/wings'
import { Changes, EndShip, InEffect, ShipOrder } from './ShipCombat'
import { AddShip, EnemyPanel } from './ShipFire'
import * as act from './shipRoundActions'
import { shipTargets } from './shipTargets'
import { useSheets, useSkills } from './useCharacters'
import { type Hands, WingPanel } from './Wing'

const NONE = {}

// A battle for a campaign with no ship of its own: players fly and crew small ones, with no officers
// or teams. On its turn, a ship's pilot flies it and everyone aboard can fire once.
export function SkyPage({ round, craft, members, me, people }: { round: ShipRound; craft: Record<string, Craft>; members: Record<string, Member>; me: { isGM: boolean; name: string; email: string; station: Member['station'] | '' }; people?: ReactNode }) {
  const [error, setError] = useState('')
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const sheets = useSheets(me.isGM, me.email), { skills } = useSkills()
  const enemies = useCollection<EnemyShip>(at('gm/shipFight/list'), me.isGM)
  const now = currentSlot(round), wing = wingOf(round, now?.id), mine = { ...me, station: me.station ?? '' as const }
  const sheet = me.isGM ? undefined : Object.values(sheets ?? {})[0]
  const aboard = !!wing && (wing.by === me.name || !!wing.crew?.includes(me.name))
  const hands: Hands | undefined = !aboard || !wing || wing.craft.length > 1 || !sheet || !skills?.GUNN || !skills.PILOTSP ? undefined
    : { who: me.name, flies: wing.by === me.name, fires: true, gunnery: officerDice(sheet, 'GUNN', skills), piloting: officerDice(sheet, 'PILOTSP', skills) }
  if (!skills) return <p className="loading">Loading the battle…</p>
  const departments: Record<string, Department> = NONE
  return (
    <div className="sheet combat ship-combat">
      {error && <div className="panel error-bar">{error}</div>}
      {!me.isGM && <Opposing round={round} />}
      <div className="sheet-cols">
        <div className="combat-side"><ShipOrder round={round} me={mine} run={run} /><Distances solo round={round} isGM={me.isGM} run={run} /><InEffect effects={round.effects} teams={departments} skills={skills} isGM={me.isGM} run={run} />
          {me.isGM && <section className="panel"><h2>Add to the battle</h2><AddShip solo round={round} members={members} run={run} /></section>}{!me.isGM && people}</div>
        <div className={`sheet-right acting-ship ${aboard ? 'mine' : ''}`}>
          {wing && now ? <WingPanel key={now.id + round.round} id={now.id.slice(5)} wing={wing} round={round} craft={craft} targets={shipTargets(round)} can={me.isGM || aboard} hands={hands} isGM={me.isGM} run={run} />
            : !(me.isGM && now) && <section className="panel"><h2>{now ? now.name : slots(round).length ? 'Round over' : 'Ship battle'}</h2><p className="muted">{now ? 'The enemy is acting.' : slots(round).length ? 'Everyone has gone.' : 'No ships in the order yet.'}</p></section>}
          {me.isGM && Object.entries(enemies ?? {}).sort(([a, x], [b, y]) => +(b === now?.id) - +(a === now?.id) || x.name.localeCompare(y.name)).map(([id, e]) => round.foes[id] && <EnemyPanel key={id} id={id} e={e} acting={now?.id === id} round={round} ship={null} craft={craft} departments={departments} crew={NONE} effects={round.effects} who={me.name} run={run} />)}
          {me.isGM && <>{people}<Changes who={me.name} run={run} /><section className="panel"><EndShip solo onEnd={() => run(act.endShip(me.name))} /></section></>}
        </div>
      </div>
    </div>
  )
}
