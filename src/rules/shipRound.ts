import type { Arc, Department, Ship, StationId, ZoneId } from '../model'
import { currentSlot, type Encounter, nextEncounterRound, type Score } from './encounter'
import { POWER_ACTIONS } from './power'
import type { Sky } from './flight'
import type { Die, RollResult } from './roller'
import type { Shot, ShownShip } from './shipFire'
import type { Wing } from './wings'

// A ship fight. A turn is one officer spending orders, and the teams do the work. Turn order
// works as it does between people, so this builds on the same record.

// What a success does, as the campaign's station data describes it.
export type Amount = number | 'each' // 'each' is one per success
export interface Gives {
  teams?: string[] // who gets the dice: these teams,
  skills?: string[] // any check with these skills,
  all?: 'teams' | 'officers' // every team, or every check on the bridge,
  enemy?: boolean // or attacks against the ship
  pick?: 'team' | 'zone' | 'craft' | 'foe' | 'gun' | 'system' // chosen when the order is given
  boost?: Amount; setback?: Amount; upgrade?: number
  calm?: Amount // setback dice removed
  until?: 'next' | 'round' // used up by the next check it helps, or lasts the round
  damage?: Amount // added to battery hits
  defense?: number // added to the shields of the zone picked
  fire?: string[] | 'any' // the officer fires one of these weapons in person
  strain?: Amount; hull?: Amount // recovered by the ship
  mend?: Amount // hull recovered by one small craft in the hangar
  rally?: boolean // the GM picks someone wounded to go back on duty
  heal?: Amount // or a character to get back this many wounds
  speed?: number // added to our ship's top speed
  foeStrain?: Amount // system strain on the enemy picked
  slice?: boolean // takes a point off the strongest shields of the enemy picked
  reveal?: boolean // shows everyone the enemy's weapons and limits
  jump?: boolean // starts the countdown to hyperspace, or shortens it
  rest?: number // strain for one character the GM picks; treat: one of their injuries
  treat?: boolean
  calmSelf?: number // strain the officer gets back
  wake?: boolean // the system picked comes back online
  move?: boolean // our ship can make one more maneuver, without using an order
  crit?: number // taken off our weapons' critical rating
  near?: boolean // the enemy picked must be at close range
  ready?: boolean // the weapon picked needs no more reloading
  label?: string // what the button says, for a team that can also fire
  cost?: number // strain the officer suffers, whatever the result
  note?: string // anything else; {n} is the number of successes
}
// Something leftover advantage, or a triumph, can buy after the roll, whether or not it succeeded.
export interface Perk { cost: number; label: string; gives: Gives; again?: boolean } // again: as often as they can pay
export interface Spare { advantage: number; triumph: number }
export interface Effect {
  id: string; order: string; name: string
  teams?: string[]; skills?: string[]; all?: 'teams' | 'officers'; enemy?: boolean
  boost: number; setback: number; upgrade: number; calm: number
  next: boolean; note: string
  damage?: number; defense?: number; zone?: ZoneId
  guns?: ZoneId // helps weapons mounted in this zone
  crit?: number
  speed?: number; foe?: string; lower?: Arc // foe: only that enemy's shots, if it hinders the enemy. lower: the side of that enemy whose shields lose a point
}
export type OrderKind = 'action' | 'team' | 'move'
export interface Order { id: string; kind: OrderKind; name: string; team?: string; said: string; result: string; gun?: string; landed?: string; ask?: string; spare?: Spare; bought?: string[] } // landed: what it did to the ship, once the GM's app has made the change
export interface ShipTurn { who: string; by: string; station: StationId | ''; done: boolean; orders: Order[] }
// Changes to the ship itself wait for the GM's app, which makes them and can take them back.
export interface Due { id: string; text: string; strain: number; hull: number; more?: number; zone: ZoneId | ''; ammo?: string; launch?: string; mend?: { craft: string; hull: number }; rally?: boolean; heal?: number; rest?: number; treat?: boolean; wake?: string; foe?: { id: string; strain?: number; reveal?: boolean }; hit?: { foe: string; shot: Shot }; push?: { craft: string[]; strain: number } } // push: strain from hard flying, on these small craft or on our ship if there are none
export interface ShipRound extends Omit<Encounter, 'turns' | 'foes'>, Sky {
  hazard?: number // setback from flying through something dangerous; the GM sets it
  foes: Record<string, ShownShip>
  fired?: Record<string, number> // the round each weapon last fired; enemy ones are "ship:number"
  turns: Record<string, ShipTurn>
  wings?: Record<string, Wing> // our other ships in the fight; each has a slot in `init` under wing:id
  launched?: Record<string, number> // the round each ship left the hangar
  alone: Record<string, string> // teams that acted without an officer, and what came of it
  effects: Effect[]
  due: Due[]
  jump?: number // rounds until we can jump to hyperspace
  scene?: string // the scene it's in, whose people take part
  gone?: string[] // officers who left after acting, whose slots go when the round ends
}
export const newShipRound = (id: string, scene = ''): ShipRound => ({ ...(scene && { scene }), id, round: 1, init: {}, turns: {}, foes: {}, foeTurns: {}, alone: {}, effects: [], due: [] })
export const enemyShip = (name: string, init: Score): ShownShip => ({ name, state: '', down: false, melee: 0, ranged: 0, adversary: 0, init })

// Effects for "this round" go; one waiting for the next check it helps stays until it's used.
export const nextShipRound = (r: ShipRound) => ({ ...(r.gone?.length && { init: omit(r.init, r.gone), gone: [] }), ...nextEncounterRound(r), turns: {}, alone: {}, effects: r.effects.filter((e) => e.next), ...(r.jump && { jump: r.jump - 1 }) })

// An officer who leaves the ship's scene gives up their slot, at the end of the round if they or
// someone else has used it. Orders already given stand. Null when nobody here was taking part.
const omit = <T>(from: Record<string, T>, keys: string[]) => Object.fromEntries(Object.entries(from).filter(([k]) => !keys.includes(k)))
const slotsOf = (r: ShipRound, names: string[]) => Object.keys(r.init).filter((k) => !k.startsWith('wing:') && names.includes(r.init[k].who))
export function disembark(r: ShipRound, names: string[]): Pick<ShipRound, 'init' | 'turns' | 'gone'> | null {
  const left = slotsOf(r, names)
  if (!left.length) return null
  const turns = Object.fromEntries(Object.entries(r.turns).flatMap(([slot, t]) => (t.done || !left.includes(t.by) ? [[slot, t]] : t.orders.length ? [[slot, { ...t, done: true }]] : [])))
  const used = left.filter((k) => turns[k] || Object.values(turns).some((t) => t.by === k))
  return { turns, init: omit(r.init, left.filter((k) => !used.includes(k))), gone: [...new Set([...(r.gone ?? []), ...used])] }
}
// Back before the round ended, so their slot stays.
export function reboard(r: ShipRound, names: string[]): Pick<ShipRound, 'gone'> | null {
  const back = slotsOf(r, names).filter((k) => r.gone?.includes(k))
  return back.length ? { gone: r.gone!.filter((k) => !back.includes(k)) } : null
}

// Two orders a turn, and only one of them a special action.
export const ORDERS = 2
export const canOrder = (orders: Order[], kind: OrderKind) => orders.length < ORDERS && (kind !== 'action' || !orders.some((o) => o.kind === 'action'))

// Each team acts once a round. Says who used it.
export function usedBy(r: ShipRound, team: string): string {
  if (r.alone[team]) return 'on their own'
  for (const t of Object.values(r.turns)) if (t.orders.some((o) => o.kind === 'team' && o.team === team)) return `for ${t.who}`
  return ''
}

// Effects that change a check. A team's check also counts as its skill.
export interface Check { team?: string; skill: string; officer: boolean; gun?: ZoneId }
export const helping = (effects: Effect[], c: Check) => effects.filter((e) => !e.enemy && (
  (e.all === 'officers' && c.officer) || (e.all === 'teams' && !!c.team) || (!!c.team && !!e.teams?.includes(c.team)) || !!e.skills?.includes(c.skill) || (!!e.guns && e.guns === c.gun)))
export const critRating = (crit: number | null, effects: Effect[]) => crit && Math.max(1, crit - effects.reduce((n, e) => n + (e.crit ?? 0), 0))
export const bonusDamage = (effects: Effect[]) => effects.reduce((n, e) => n + (e.damage ?? 0), 0)

export function withEffects(dice: Die[], effects: Pick<Effect, 'boost' | 'setback' | 'upgrade' | 'calm'>[]): Die[] {
  const sum = (k: 'boost' | 'setback' | 'upgrade' | 'calm') => effects.reduce((n, e) => n + e[k], 0)
  let out = [...dice]
  for (let i = 0; i < sum('upgrade'); i++) { const g = out.indexOf('g'); if (g >= 0) out[g] = 'y'; else out.push('g') }
  out = [...out, ...Array<Die>(sum('boost')).fill('b'), ...Array<Die>(sum('setback')).fill('s')]
  for (let i = 0; i < sum('calm'); i++) { const s = out.lastIndexOf('s'); if (s >= 0) out.splice(s, 1) }
  const order = 'ygbrps'
  return out.sort((a, b) => order.indexOf(a) - order.indexOf(b))
}

const amount = (a: Amount | undefined, successes: number) => (a === 'each' ? successes : a ?? 0)

// Working out a jump takes three rounds, less one for each success past the first. More checks
// take off a round for each success.
export const jumpAfter = (left: number | undefined, successes: number) => (left === undefined ? Math.max(1, 4 - successes) : Math.max(0, left - successes))

// What an order leaves behind: a lasting effect, a change to the ship, or nothing.
export interface Picked { team?: string; zone?: ZoneId; craft?: string; foe?: string; gun?: string; system?: string }
export interface Made { effect: Effect | null; due: Due | null; jump?: number; ready?: string; move?: boolean }
export function outcome(id: string, name: string, gives: Gives | undefined, r: Pick<RollResult, 'success' | 'succeeded'>, pick: Picked & { more?: number; lower?: Arc; jump?: number } = {}): Made {
  if (!gives || !r.succeeded) return { effect: null, due: null }
  const n = r.success
  const teams = gives.pick === 'team' && pick.team ? [pick.team] : gives.teams
  const e: Effect = {
    id, order: id, name, boost: amount(gives.boost, n), setback: amount(gives.setback, n), upgrade: gives.upgrade ?? 0, calm: amount(gives.calm, n),
    next: gives.until === 'next', note: (gives.note ?? '').replace('{n}', String(n)).replace('{zone}', pick.zone ?? ''),
    ...(teams && { teams }), ...(gives.skills && { skills: gives.skills }), ...(gives.all && { all: gives.all }), ...(gives.enemy && { enemy: true }),
    ...(gives.damage && { damage: amount(gives.damage, n) }), ...(gives.defense && pick.zone && { defense: gives.defense, zone: pick.zone }),
    ...(gives.speed && { speed: gives.speed }), ...(gives.crit && { crit: gives.crit }), ...(gives.enemy && pick.foe && { foe: pick.foe }), ...(gives.slice && pick.foe && pick.lower && { foe: pick.foe, lower: pick.lower }),
  }
  const strain = amount(gives.strain, n), hull = amount(gives.hull, n), mend = pick.craft ? amount(gives.mend, n) : 0
  const wake = gives.wake && pick.system
  const heal = amount(gives.heal, n), hurt = amount(gives.foeStrain, n), foe = pick.foe && (hurt || gives.reveal) ? { id: pick.foe, ...(hurt && { strain: hurt }), ...(gives.reveal && { reveal: true }) } : null
  return {
    ...(gives.jump && { jump: jumpAfter(pick.jump, n) }), ...(gives.ready && pick.gun && { ready: pick.gun }), ...(gives.move && { move: true }),
    effect: e.boost || e.setback || e.upgrade || e.calm || e.damage || e.defense || e.speed || e.lower || e.crit || e.note ? e : null,
    due: strain || hull || mend || gives.rally || foe || gives.rest || gives.treat || wake ? { id, text: name, strain, hull, zone: hull ? pick.zone ?? '' : '', ...(hull > 0 && pick.more && { more: pick.more }), ...(mend > 0 && { mend: { craft: pick.craft!, hull: mend } }), ...(gives.rally && { rally: true }), ...(heal && { heal }), ...(gives.rest && { rest: gives.rest }), ...(gives.treat && { treat: true }), ...(wake && { wake }), ...(foe && { foe }) } : null,
  }
}

// What an order does if it works, for whoever is about to give it.
export function givesText(g: Gives | undefined, team: (ids: string[]) => string, skill: (id: string) => string): string {
  if (!g) return 'The GM decides the effect'
  const each = (a: Amount | undefined, what: string) => a && `${a === 'each' ? 1 : a} ${what}${a === 'each' ? ' per success' : ''}`
  const dice = [each(g.boost, 'boost'), each(g.setback, 'setback'), g.upgrade && `difficulty upgraded ${g.upgrade === 1 ? 'once' : `${g.upgrade} times`}`, g.calm && (g.calm === 'each' ? '1 setback removed per success' : `up to ${g.calm} setback removed`), g.damage && `${each(g.damage, 'extra damage')} on a hit`].filter(Boolean).join(', ')
  const who = g.enemy ? 'Attacks on the ship' : g.pick === 'team' ? 'The team you pick' : g.all === 'teams' ? 'Every team' : g.all === 'officers' ? 'Every bridge check' : [...(g.teams?.length ? [team(g.teams)] : []), ...(g.skills ?? []).map((s) => `${skill(s)} checks`)].join(', ')
  const lasts = g.until === 'next' ? ', next check only' : g.until === 'round' ? ', this round' : ''
  return [dice && `${who}: ${dice}${lasts}`, g.defense && `+${g.defense} defense in the zone you pick${lasts}`, g.fire && 'You fire the weapon yourself',
    g.hull && `${each(g.hull, 'hull repaired')}`, g.strain && `${each(g.strain, 'system strain recovered')}`, g.mend && `${each(g.mend, 'hull repaired')} on one small craft in the hangar`,
    g.rally && (g.heal ? `${each(g.heal, 'wound healed')} for one character, or a wounded crew member goes back on duty. The GM picks who` : 'One wounded crew member goes back on duty. The GM picks who'),
    g.speed && `Top speed +${g.speed}${lasts}`, g.foeStrain && `${each(g.foeStrain, 'system strain')} on the enemy you pick${g.near ? ', at close range' : ''}`, g.slice && `The enemy you pick loses 1 defense on its strongest side${lasts}`,
    g.reveal && 'Shows everyone the weapons and limits of the enemy you pick', g.jump && 'Starts a 3-round countdown to hyperspace. Each extra success takes off a round', g.ready && 'The weapon you pick is ready to fire again', g.note && !/[{]/.test(g.note) && `${g.note}${lasts}`, g.cost && `Costs you ${g.cost} strain`].filter(Boolean).join('. ')
}
// The app never spends these, so it says who does.
export function askText(r: Pick<RollResult, 'advantage' | 'triumph' | 'despair'>, bought = false): string { // bought: what's good is spent on the order itself
  const good = [r.triumph && `${r.triumph} triumph`, r.advantage > 0 && `${r.advantage} advantage`].filter(Boolean).join(' and ')
  const bad = [r.despair && `${r.despair} despair`, r.advantage < 0 && `${-r.advantage} threat`].filter(Boolean).join(' and ')
  return [!bought && good && `${good}: ask the GM how to spend it`, bad && `${bad}: the GM decides what it costs`].filter(Boolean).join('. ')
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
export function effectText(e: Effect, teams: Record<string, Pick<Department, 'name'>>, skills: Record<string, { name: string }>): string {
  const what = [e.boost && `+${e.boost} boost`, e.setback && `+${e.setback} setback`, e.upgrade && (e.enemy ? `difficulty upgraded ${e.upgrade === 1 ? 'once' : `${e.upgrade} times`}` : `${count(e.upgrade, 'upgrade')}`), e.calm && `up to ${count(e.calm, 'setback')} removed`, e.damage && `+${e.damage} damage on a hit`].filter(Boolean).join(', ')
  const who = e.enemy ? 'Attacks on the ship' : e.all === 'teams' ? 'All teams' : e.all === 'officers' ? 'Every bridge check' : [...(e.guns ? [`${e.guns} weapons`] : []), ...(e.teams ?? []).map((t) => teams[t]?.name ?? t), ...(e.skills ?? []).map((s) => `${skills[s]?.name ?? s} checks`)].join(', ')
  const shields = [e.defense && `+${e.defense} defense, ${e.zone}`, e.speed && `Top speed +${e.speed}`, e.crit && `critical rating ${e.crit} lower`, e.lower && `${e.lower} shields down by 1`].filter(Boolean).join('. ')
  return [what && `${who}: ${what}${e.next ? ', next check only' : ''}`, shields, e.note].filter(Boolean).join('. ')
}

// Power tokens the Engineer has spent count as effects too, until the round ends.
export function powerEffects(ship: Ship): Effect[] {
  const none = { boost: 0, setback: 0, upgrade: 0, calm: 0, next: false, note: '' }
  return ship.power.spent.map((s, i): Effect => {
    const base = { ...none, id: `power${i}`, order: '', name: POWER_ACTIONS[s.action].label }
    if (s.action === 'concentrateForwardFirepower') return { ...base, upgrade: 1, guns: 'fore' }
    return { ...base, note: `${POWER_ACTIONS[s.action].effect}${s.zone ? ` (${s.zone})` : ''}` }
  })
}

// Makes a waiting change to the ship, within its limits, and says exactly what changed so it can
// be undone.
export type Done = Pick<Due, 'strain' | 'hull' | 'zone'> & { integrity: number }
export function applyDue(ship: Ship, d: Due): { ship: Ship; did: Done } {
  const strain = Math.min(ship.systemStrain, Math.max(0, d.strain)), hull = Math.min(ship.hullTrauma, Math.max(0, d.hull) + (d.more ?? 0)) // `more` is from the officer's talents, and only mends the hull
  const z = d.zone ? ship.zones[d.zone] : undefined
  const integrity = z ? Math.min(z.maxIntegrity - z.integrity, Math.max(0, d.hull)) : 0
  const did: Done = { strain, hull, zone: z ? d.zone : '', integrity }
  return { ship: shift(ship, did, 1), did }
}
export const undoDue = (ship: Ship, did: Done) => shift(ship, did, -1)
function shift(ship: Ship, d: Done, way: 1 | -1): Ship {
  const s = { ...ship, systemStrain: Math.max(0, ship.systemStrain - way * d.strain), hullTrauma: Math.max(0, ship.hullTrauma - way * d.hull) }
  if (!d.zone) return s
  const z = ship.zones[d.zone]
  return { ...s, zones: { ...ship.zones, [d.zone]: { ...z, integrity: Math.min(z.maxIntegrity, Math.max(0, z.integrity + way * d.integrity)) } } }
}
export const doneText = (d: Done) => [d.hull && `${d.hull} hull repaired`, d.integrity && `${d.zone} integrity +${d.integrity}`, d.zone && !d.integrity && `${d.zone} had no damage to repair`, d.strain && `${d.strain} system strain recovered`].filter(Boolean).join(', ') || 'nothing left to repair'

// The officer whose turn it is.
export const officerTurn = (r: ShipRound) => { const s = currentSlot(r); return s?.side === 'pc' ? { slot: s.id, turn: r.turns[s.id] } : null }
