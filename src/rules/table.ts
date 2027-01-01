import type { Craft } from '../model'
import { currentSlot, type Encounter, slots } from './encounter'
import { isScore, type Die, summary, tally } from './roller'
import type { ShipRound } from './shipRound'
import { craftState, flyingIn, wingOf } from './wings'

// What a panel on a virtual tabletop shows. The panel has no account, so this may hold only what
// every player already sees: never emails, players' own names, hidden enemies or secret rolls.
export interface TableSlot { name: string; roll: string; side: 'pc' | 'foe'; now: boolean; done: boolean; down: boolean }
export interface TableSide { name: string; state: string; down: boolean }
export interface TableRoll { id: string; title: string; faces: string; line: string; good: boolean | null }
export interface TableFight { round: number; order: TableSlot[]; allies: TableSide[]; foes: TableSide[] }
export interface TableView {
  title: string
  scene?: string // the one on the table
  here?: string[] // those in view there, less anyone the fight already lists
  fight: TableFight | null
  ships?: TableFight | null // a feed last written by an older copy of the app has none
  rolls: TableRoll[]
}
export interface SharedRoll { id: string; player: string; who: string; what: string; faces: { die: Die; face: string }[]; damage: number | null }

const side = (list: Encounter['foes'] | undefined): TableSide[] =>
  Object.values(list ?? {}).map((f) => ({ name: f.name, state: f.state, down: f.down })).sort((a, b) => a.name.localeCompare(b.name))

// Our cruiser's officers, the wings flying with it, and the ships they face.
function shipView(r: ShipRound, craft: Record<string, Craft>): TableFight {
  const now = currentSlot(r)
  return {
    round: r.round,
    order: slots(r).filter((s) => !(wingOf(r, s.id) && wingOf(r, s.id)!.from > r.round)).map((s) => {
      const fixed = s.side === 'foe' || !!wingOf(r, s.id)
      return { name: fixed ? s.name : s.who || 'Any officer', roll: fixed ? '' : s.name, side: s.side, now: !!now && now.id === s.id && now.side === s.side, done: s.done, down: s.skip }
    }),
    allies: Object.values(r.wings ?? {}).map((w) => {
      const up = flyingIn(w, craft).length, one = craft[w.craft[0]]
      return { name: w.name, state: w.craft.length > 1 ? `${up} of ${w.craft.length} flying` : one ? craftState(one) : 'gone', down: !up }
    }).sort((a, b) => a.name.localeCompare(b.name)),
    foes: side(r.foes),
  }
}

export function tableView(title: string, enc: Encounter | null, rolls: SharedRoll[], ships: ShipRound | null = null, craft: Record<string, Craft> = {}, party: TableSide[] = [], scene = '', cast: string[] = []): TableView {
  const listed = enc ? [...party, ...side(enc.allies), ...side(enc.foes)].map((x) => x.name) : []
  const here = cast.filter((n) => !listed.includes(n)).sort((a, b) => a.localeCompare(b))
  const now = enc && currentSlot(enc)
  return {
    title, ...(scene && { scene, here }),
    fight: enc && {
      round: enc.round,
      order: slots(enc).map((s) => ({
        name: s.side === 'foe' ? s.name : s.who || 'Any player', roll: s.side === 'pc' ? s.name : '', side: s.side,
        now: !!now && now.id === s.id && now.side === s.side, done: s.done, down: s.skip,
      })),
      allies: [...party].sort((a, b) => a.name.localeCompare(b.name)).concat(side(enc.allies)), foes: side(enc.foes),
    },
    ships: ships && shipView(ships, craft),
    rolls: rolls.map((r) => {
      const result = tally(r.faces), check = r.faces.some((f) => f.die !== 'w')
      return {
        id: r.id, title: r.who === r.player ? r.what : `${r.who}: ${r.what}`, faces: r.faces.map((f) => f.die).join(''),
        line: r.faces.length ? summary(result, r.damage, r.what) : '', good: check && !isScore(r.what) ? result.succeeded : null,
      }
    }),
  }
}

// The code a GM pastes into the panel: which campaign, and its feed's random ID.
export const tableCode = (campaign: string, feed: string) => `${campaign}.${feed}`
export function readCode(text: string): { campaign: string; feed: string } | null {
  const m = /^([a-z0-9-]{1,60})\.([0-9a-f]{32})$/.exec(text.trim())
  return m && { campaign: m[1], feed: m[2] }
}
