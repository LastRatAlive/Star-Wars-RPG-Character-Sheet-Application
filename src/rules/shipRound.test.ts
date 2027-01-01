import { describe, expect, it } from 'vitest'
import type { Ship } from '../model'
import { currentSlot, turnKey } from './encounter'
import { askText, critRating, givesText, applyDue, bonusDamage, canOrder, disembark, reboard, type Effect, effectText, enemyShip, type Gives, helping, newShipRound, nextShipRound, type Order, outcome, powerEffects, type ShipRound, undoDue, usedBy, withEffects, jumpAfter } from './shipRound'

const order = (kind: Order['kind'], team?: string): Order => ({ id: 'o', kind, name: '', said: '', result: '', ...(team && { team }) })
const eff = (over: Partial<Effect>): Effect => ({ id: 'e', order: 'e', name: 'E', boost: 0, setback: 0, upgrade: 0, calm: 0, next: false, note: '', ...over })
const hit = (success: number) => ({ success, succeeded: success > 0 })
const round = (over: Partial<ShipRound> = {}): ShipRound => ({ ...newShipRound('r'), ...over })

describe('leaving the ship', () => {
  const score = { s: 1, a: 0 }, init = { A: { who: 'Ada', ...score }, B: { who: 'Bo', ...score }, 'wing:w': { who: 'Ada', ...score } }
  const turn = (by: string, done: boolean, orders: Order[] = []) => ({ who: by, by, station: '' as const, done, orders })
  it('gives up a slot nobody has used', () => {
    expect(disembark(round({ init }), ['Ada'])).toEqual({ turns: {}, init: { B: init.B, 'wing:w': init['wing:w'] }, gone: [] })
    expect(disembark(round({ init }), ['Cy'])).toBeNull()
  })
  it('keeps orders already given, and drops the slot next round', () => {
    const r = round({ init, turns: { A: turn('B', true), B: turn('A', false, [order('team', 'guns')]) } }), after = { ...r, ...disembark(r, ['Ada']) }
    expect([after.turns.B.done, usedBy(after, 'guns'), Object.keys(after.init), after.gone]).toEqual([true, 'for A', ['A', 'B', 'wing:w'], ['A']])
    expect([Object.keys({ ...after, ...nextShipRound(after) }.init), { ...after, ...nextShipRound(after) }.gone]).toEqual([['B', 'wing:w'], []])
    expect(reboard(after, ['Ada'])).toEqual({ gone: [] })
    expect(reboard(after, ['Bo'])).toBeNull()
  })
  it('hands back a turn taken but not used', () => {
    const r = round({ init, turns: { B: turn('A', false) } })
    expect(disembark(r, ['Ada'])).toEqual({ turns: {}, init: { B: init.B, 'wing:w': init['wing:w'] }, gone: [] })
  })
})

describe('orders in a turn', () => {
  it('allows one special action and one command, or two commands', () => {
    expect(canOrder([], 'action')).toBe(true)
    expect(canOrder([order('action')], 'action')).toBe(false)
    expect(canOrder([order('action')], 'team')).toBe(true)
    expect(canOrder([order('team')], 'team')).toBe(true)
    expect(canOrder([order('team')], 'action')).toBe(true)
    expect(canOrder([order('move'), order('team')], 'team')).toBe(false)
  })
  it('lets each team act once a round, whoever orders it', () => {
    const r = round({ turns: { A: { who: 'Ada', by: 'A', station: 'command', done: true, orders: [order('move', 'dc'), order('team', 'guns')] } }, alone: { medical: 'x' } })
    expect([usedBy(r, 'guns'), usedBy(r, 'dc'), usedBy(r, 'medical')]).toEqual(['for Ada', '', 'on their own'])
    expect(usedBy({ ...r, ...nextShipRound(r) }, 'guns')).toBe('')
  })
  it('shares its turn order with enemy ships', () => {
    const r = round({ init: { A: { who: 'Ada', s: 1, a: 0 } }, foes: { x: enemyShip('Corvette', { s: 2, a: 0 }) } })
    expect(currentSlot(r)?.name).toBe('Corvette')
    const after = { ...r, foeTurns: { x: true } }
    expect(currentSlot(after)?.id).toBe('A')
    expect(turnKey(after)).not.toBe(turnKey(r))
  })
})

describe('what an order leaves behind', () => {
  it('counts one per success or a flat amount, and nothing on a failure', () => {
    const gives: Gives = { teams: ['guns'], boost: 'each', until: 'next' }
    expect(outcome('1', 'Salvo', gives, hit(3)).effect).toMatchObject({ boost: 3, teams: ['guns'], next: true })
    expect(outcome('1', 'Salvo', { ...gives, boost: 1 }, hit(3)).effect?.boost).toBe(1)
    expect(outcome('1', 'Salvo', gives, hit(0))).toEqual({ effect: null, due: null })
    expect(outcome('1', 'Hail', undefined, hit(2))).toEqual({ effect: null, due: null })
  })
  it('aims at the team or zone picked', () => {
    expect(outcome('1', 'Reroute', { pick: 'team', boost: 1 }, hit(1), { team: 'helm' }).effect?.teams).toEqual(['helm'])
    expect(outcome('1', 'Shields', { pick: 'zone', note: '+1 defense, {zone}' }, hit(1), { zone: 'port' }).effect?.note).toBe('+1 defense, port')
    expect(outcome('1', 'Patch', { pick: 'zone', hull: 'each' }, hit(2), { zone: 'aft', more: 4 }).due).toMatchObject({ hull: 2, more: 4 })
    expect(outcome('1', 'Patch', { pick: 'zone', hull: 'each' }, hit(0), { zone: 'aft', more: 4 }).due).toBeNull()
    expect(outcome('1', 'Calm', { strain: 1 }, hit(1), { more: 4 }).due).not.toHaveProperty('more')
    expect(outcome('1', 'Patch', { pick: 'zone', hull: 'each' }, hit(2), { zone: 'aft' })).toEqual({ effect: null, due: { id: '1', text: 'Patch', strain: 0, hull: 2, zone: 'aft' } })
  })
  it('adds damage to hits and defense to a zone', () => {
    const e = outcome('1', 'Salvo', { teams: ['guns'], damage: 'each' }, hit(2)).effect!
    expect([bonusDamage([e, eff({})]), effectText(e, { guns: { name: 'Guns' } }, {})]).toEqual([2, 'Guns: +2 damage on a hit'])
    expect(outcome('1', 'Shields', { pick: 'zone', defense: 1 }, hit(1), { zone: 'aft' }).effect).toMatchObject({ defense: 1, zone: 'aft' })
  })
  it('keeps unused "next check" effects into the next round and drops the rest', () => {
    const r = round({ effects: [eff({ id: 'a', next: true }), eff({ id: 'b' })] })
    expect(nextShipRound(r).effects.map((e) => e.id)).toEqual(['a'])
  })
})

describe('effects on a check', () => {
  const list = [eff({ id: 'team', teams: ['guns'] }), eff({ id: 'skill', skills: ['GUNN'] }), eff({ id: 'teams', all: 'teams' }), eff({ id: 'bridge', all: 'officers' }), eff({ id: 'enemy', enemy: true, teams: ['guns'] })]
  it('finds those that apply', () => {
    expect(helping(list, { team: 'guns', skill: 'GUNN', officer: true }).map((e) => e.id)).toEqual(['team', 'skill', 'teams', 'bridge'])
    expect(helping(list, { skill: 'GUNN', officer: true }).map((e) => e.id)).toEqual(['skill', 'bridge'])
    expect(helping(list, { skill: 'LEAD', officer: true }).map((e) => e.id)).toEqual(['bridge'])
    expect(helping(list, { team: 'medical', skill: 'MED', officer: false }).map((e) => e.id)).toEqual(['teams'])
  })
  it('adds boosts and upgrades, and removes setback', () => {
    expect(withEffects(['g', 'g', 's', 's'], [eff({ boost: 2, upgrade: 1 }), eff({ calm: 1 })]).join('')).toBe('ygbbs')
    expect(withEffects(['y'], [eff({ upgrade: 1, calm: 2 })]).join('')).toBe('yg')
  })
  it('reads clearly', () => {
    expect(effectText(eff({ enemy: true, upgrade: 1 }), {}, {})).toBe('Attacks on the ship: difficulty upgraded once')
    expect(effectText(eff({ teams: ['g'], boost: 2, next: true }), { g: { name: 'Guns' } }, {})).toBe('Guns: +2 boost, next check only')
  })
})

describe('power tokens', () => {
  it('upgrade the forward guns and describe the rest', () => {
    const ship = { power: { pool: 3, spent: [{ action: 'concentrateForwardFirepower' }, { action: 'angleDeflectors', zone: 'aft' }] } } as unknown as Ship
    const [guns, shields] = powerEffects(ship)
    expect(guns).toMatchObject({ guns: 'fore', upgrade: 1 })
    expect([helping([guns], { skill: 'GUNN', officer: true, gun: 'fore' }).length, helping([guns], { skill: 'GUNN', officer: true, gun: 'port' }).length]).toEqual([1, 0])
    expect(shields.note).toContain('aft')
  })
})

describe('repairs', () => {
  const ship = { hullTrauma: 5, systemStrain: 1, zones: { aft: { integrity: 9, maxIntegrity: 10 } } } as unknown as Ship
  it('stops at the limits and undoes only what it did', () => {
    const { ship: after, did } = applyDue(ship, { id: '1', text: '', strain: 3, hull: 2, zone: 'aft' })
    expect([after.hullTrauma, after.systemStrain, after.zones.aft.integrity]).toEqual([3, 0, 10])
    expect(did).toEqual({ strain: 1, hull: 2, zone: 'aft', integrity: 1 })
    expect(undoDue(after, did)).toEqual(ship)
  })
  it('ignores a request to make things worse', () => {
    expect(applyDue(ship, { id: '1', text: '', strain: -4, hull: -4, zone: '' }).ship).toEqual(ship)
  })
})

describe('what teams do', () => {
  const hit = (success: number) => ({ success, succeeded: success > 0 })
  const names = (ids: string[]) => ids.join(' and '), skill = (s: string) => s
  it('mends the small craft picked, and leaves who recovers to the GM', () => {
    expect(outcome('1', 'Deck', { pick: 'craft', mend: 'each' }, hit(3), { craft: 'alpha' }).due).toMatchObject({ hull: 0, mend: { craft: 'alpha', hull: 3 } })
    expect(outcome('1', 'Deck', { pick: 'craft', mend: 'each' }, hit(3)).due).toBeNull()
    expect(outcome('1', 'Medical', { rally: true }, hit(1)).due).toMatchObject({ rally: true, hull: 0, strain: 0 })
    expect(outcome('1', 'Medical', { rally: true }, hit(0)).due).toBeNull()
  })
  it('is explained before the order is given', () => {
    expect(givesText(undefined, names, skill)).toBe('The GM decides the effect')
    expect(givesText({ enemy: true, setback: 1, until: 'round' }, names, skill)).toBe('Attacks on the ship: 1 setback, this round')
    expect(givesText({ skills: ['Gunnery'], boost: 1, until: 'next' }, names, skill)).toBe('Gunnery checks: 1 boost, next check only')
    expect(givesText({ teams: ['a', 'b'], boost: 'each', until: 'next' }, names, skill)).toBe('a and b: 1 boost per success, next check only')
    expect(givesText({ strain: 'each', cost: 1 }, names, skill)).toBe('1 system strain recovered per success. Costs you 1 strain')
    expect(givesText({ pick: 'craft', mend: 'each' }, names, skill)).toBe('1 hull repaired per success on one small craft in the hangar')
  })
  it('says who spends advantage and threat', () => {
    expect(askText({ advantage: 2, triumph: 0, despair: 0 })).toBe('2 advantage: ask the GM how to spend it')
    expect(askText({ advantage: -1, triumph: 1, despair: 0 })).toBe('1 triumph: ask the GM how to spend it. 1 threat: the GM decides what it costs')
    expect(askText({ advantage: 0, triumph: 0, despair: 0 })).toBe('')
  })
})

describe('special actions that change the battle', () => {
  const won = (success: number) => ({ success, succeeded: true })
  it('removes a setback for each success', () => expect(outcome('a', 'Order', { all: 'teams', calm: 'each', until: 'next' }, won(3)).effect).toMatchObject({ calm: 3, next: true }))
  it('works on the enemy picked', () => {
    expect(outcome('a', 'Ultimatum', { pick: 'foe', foeStrain: 'each' }, won(2), { foe: 'raider' })).toMatchObject({ effect: null, due: { foe: { id: 'raider', strain: 2 } } })
    expect(outcome('a', 'Slice', { pick: 'foe', slice: true, until: 'round' }, won(1), { foe: 'raider', lower: 'aft' }).effect).toMatchObject({ foe: 'raider', lower: 'aft' })
    expect(outcome('a', 'Look up', { pick: 'foe', reveal: true }, won(1), { foe: 'raider' }).due).toMatchObject({ foe: { id: 'raider', reveal: true } })
  })
  it('heals, speeds up and readies a weapon', () => {
    expect(outcome('a', 'Triage', { rally: true, heal: 'each' }, won(2)).due).toMatchObject({ rally: true, heal: 2 })
    expect(outcome('a', 'Redline', { speed: 1, until: 'round' }, won(1)).effect).toMatchObject({ speed: 1 })
    expect(outcome('a', 'Clear', { pick: 'gun', ready: true }, won(1), { gun: 'missiles' })).toMatchObject({ ready: 'missiles', effect: null, due: null })
  })
  it('counts down to a jump', () => {
    expect([jumpAfter(undefined, 1), jumpAfter(undefined, 5), jumpAfter(3, 2), jumpAfter(1, 4)]).toEqual([3, 1, 1, 0])
    expect(nextShipRound({ ...newShipRound('r'), jump: 2 }).jump).toBe(1)
    expect(nextShipRound({ ...newShipRound('r'), jump: 0 })).not.toHaveProperty('jump')
    expect(outcome('a', 'Plot', { jump: true }, { success: 0, succeeded: false }, { jump: 2 })).toEqual({ effect: null, due: null })
  })
})

describe('spending advantage on an order', () => {
  const one = { success: 1, succeeded: true }
  it('aims at one enemy, and lowers critical ratings', () => {
    expect(outcome('a', 'Jam', { pick: 'foe', enemy: true, upgrade: 1, until: 'round' }, one, { foe: 'raider' }).effect).toMatchObject({ enemy: true, foe: 'raider', upgrade: 1 })
    const e = outcome('a', 'Scan', { skills: ['GUNN'], crit: 1, until: 'round' }, one).effect!
    expect([critRating(3, [e]), critRating(1, [e]), critRating(null, [e])]).toEqual([2, 1, null])
  })
  it('leaves patients to the GM, and wakes only the system picked', () => {
    expect(outcome('a', 'Triage', { rest: 2 }, one).due).toMatchObject({ rest: 2 })
    expect(outcome('a', 'Triage', { treat: true }, one).due).toMatchObject({ treat: true })
    expect(outcome('a', 'Patch', { pick: 'system', wake: true }, one, { system: 'aft.engines' }).due).toMatchObject({ wake: 'aft.engines' })
    expect(outcome('a', 'Patch', { pick: 'system', wake: true }, one).due).toBeNull()
  })
  it('only asks the GM about threat once the rest is spent on the order', () => expect(askText({ advantage: 3, triumph: 1, despair: 1 }, true)).toBe('1 despair: the GM decides what it costs'))
})
