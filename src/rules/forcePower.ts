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
