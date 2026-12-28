import { derive, type GameData, type Price, type Sheet } from './character'

// A Force power's tree. Cell 0 is the basic power; the rest are upgrades, which can span more
// than one of the four columns.
export interface PowerCell { key: string; name: string; text: string; cost: number; row: number; col: number; span: number; joins: number[] }
export interface PowerInfo { name: string; text: string; rating: number; books: string[]; cells: PowerCell[] } // rating: the Force rating it needs
export interface OwnedPower { key: string; bought: number[] } // always includes 0

const no = (why: string): Price => ({ ok: false, why })

export const forceRating = (sheet: Sheet, data: GameData) => derive(sheet, data.specs).forceRating.value

export function powerPrice(sheet: Sheet, power: string, i: number, data: GameData): Price {
  const info = data.powers?.[power], mine = sheet.powers?.find((p) => p.key === power)
  if (!info?.cells[i]) return no('Unknown Force power')
  if (mine?.bought.includes(i)) return no('Already bought')
  if (i === 0) {
    const need = Math.max(1, info.rating)
    return forceRating(sheet, data) < need ? no(`Needs Force rating ${need}`) : { ok: true, cost: info.cells[0].cost }
  }
  if (!mine) return no('Buy the basic power first')
  return info.cells[i].joins.some((j) => mine.bought.includes(j)) ? { ok: true, cost: info.cells[i].cost } : no('Buy a connected upgrade first')
}

export function addPower(list: OwnedPower[] = [], power: string, i: number): OwnedPower[] {
  if (i === 0) return [...list, { key: power, bought: [0] }]
  return list.map((p) => (p.key === power ? { ...p, bought: [...p.bought, i].sort((a, b) => a - b) } : p))
}

// Where to draw a cell's lines: down to cells in the next row, placed by column, and to the right.
export function lines(cells: PowerCell[], i: number) {
  const a = cells[i], joined = a.joins.map((j) => cells[j])
  return {
    down: joined.filter((b) => b.row === a.row + 1).map((b) => {
      const from = Math.max(a.col, b.col), to = Math.min(a.col + a.span, b.col + b.span)
      return ((from + to) / 2 - a.col) / a.span // 0 is the left edge of the cell, 1 the right
    }),
    right: joined.some((b) => b.row === a.row && b.col > a.col),
  }
}

// Bought upgrades for the sheet, with repeats such as three Range upgrades counted together.
export function upgrades(info: PowerInfo, bought: number[]) {
  const out = new Map<string, { cell: PowerCell; ranks: number }>()
  for (const i of bought) {
    const cell = info.cells[i]
    if (i === 0 || !cell) continue
    const have = out.get(cell.key)
    if (have) have.ranks++
    else out.set(cell.key, { cell, ranks: 1 })
  }
  return [...out.values()]
}

// How many Force points each way of using an ability costs, read from its text: "spend [Force
// point] [Force point]" is 2. Statblocks write a Force point as LightDark.
export function pointCosts(text: string): number[] {
  const t = text.replace(/LightDark/g, '[Force point]')
  const found = [...t.matchAll(/\bspend(?:s|ing)?\b(?: up to)?((?: ?\[Force point\])+)/gi)].map((m) => m[1].match(/\[/g)!.length)
  return [...new Set(found)].sort((a, b) => a - b)
}
// Force dice an ongoing effect needs, or 0 when the text describes no such effect.
export function commitCost(text: string): number {
  const m = /\bcommit(?:ting)?\b(?: one or more| one additional)?((?: ?\[Force\])+)/i.exec(text)
  return m ? m[1].match(/\[/g)!.length : 0
}

// Force dice tied up in ongoing effects. Until freed, each lowers the Force rating by one.
export interface Committed { name: string; dice: number }
export const committedDice = (list: Committed[] = []) => list.reduce((n, c) => n + c.dice, 0)
// Changes the dice on one effect, never past what's free. At 0 the effect ends.
export function commit(list: Committed[] = [], name: string, by: number, rating: number): Committed[] {
  const has = list.find((c) => c.name === name), free = Math.max(0, rating - committedDice(list))
  if (by > free) throw new Error(free ? `Only ${free} Force ${free === 1 ? 'die is' : 'dice are'} free` : 'All of the Force dice are committed')
  const dice = (has?.dice ?? 0) + by
  return has ? list.flatMap((c) => (c.name !== name ? [c] : dice > 0 ? [{ name, dice }] : [])) : dice > 0 ? [...list, { name, dice }] : list
}

// What a statblock says about the Force: its rating, and its powers with their text.
export function statblockForce(talents: { name: string; text: string }[]) {
  const rating = talents.reduce((m, t) => Math.max(m, Number(/^Force Rating:? (\d+)/i.exec(t.name)?.[1] ?? 0)), 0)
  const powers = talents.filter((t) => /^Force Power/i.test(t.name)).map((t) => ({ name: t.name.replace(/^Force Power:? */i, '') || t.name, text: t.text.replace(/LightDark/g, '[Force point]') }))
  return { rating, powers, dark: talents.some((t) => /dark ?side force user/i.test(t.name)) }
}

// Light side users make points from light results, dark side users from dark ones. The other
// results can be used too, at a price: one strain each, a destiny point, and Conflict for the light.
export const pointsFrom = (r: { light: number; dark: number }, dark: boolean) => (dark ? { free: r.dark, tempting: r.light } : { free: r.light, tempting: r.dark })
