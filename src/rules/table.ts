import { currentSlot, type Encounter, slots } from './encounter'
import { type Die, summary, tally } from './roller'

// What a panel on a virtual tabletop shows. The panel has no account, so this may hold only what
// every player already sees: never emails, players' own names, hidden enemies or secret rolls.
export interface TableSlot { name: string; roll: string; side: 'pc' | 'foe'; now: boolean; done: boolean; down: boolean }
export interface TableSide { name: string; state: string; down: boolean }
export interface TableRoll { id: string; title: string; faces: string; line: string; good: boolean | null }
export interface TableView {
  title: string
  fight: { round: number; order: TableSlot[]; allies: TableSide[]; foes: TableSide[] } | null
  rolls: TableRoll[]
}
export interface SharedRoll { id: string; player: string; who: string; what: string; faces: { die: Die; face: string }[]; damage: number | null }

const side = (list: Encounter['foes'] | undefined): TableSide[] =>
  Object.values(list ?? {}).map((f) => ({ name: f.name, state: f.state, down: f.down })).sort((a, b) => a.name.localeCompare(b.name))

export function tableView(title: string, enc: Encounter | null, rolls: SharedRoll[]): TableView {
  const now = enc && currentSlot(enc)
  return {
    title,
    fight: enc && {
      round: enc.round,
      order: slots(enc).map((s) => ({
        name: s.side === 'foe' ? s.name : s.who || 'Any player', roll: s.side === 'pc' ? s.name : '', side: s.side,
        now: !!now && now.id === s.id && now.side === s.side, done: s.done, down: s.skip,
      })),
      allies: side(enc.allies), foes: side(enc.foes),
    },
    rolls: rolls.map((r) => {
      const result = tally(r.faces), check = r.faces.some((f) => f.die !== 'w')
      return {
        id: r.id, title: r.who === r.player ? r.what : `${r.who}: ${r.what}`, faces: r.faces.map((f) => f.die).join(''),
        line: r.faces.length ? summary(result, r.damage) : '', good: check ? result.succeeded : null,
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
