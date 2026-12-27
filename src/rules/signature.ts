import { type GameData, neighbors, type Price, type Sheet, type TalentCell } from './character'

// A career's signature ability. It attaches under one of the character's own career trees, then
// has eight upgrades of its own: two rows of four.
export interface SignatureInfo {
  name: string; careers: string[]; cost: number
  text: string; short: string // the full rules, and a summary for the sheet
  needs: number[] // columns of the tree's bottom row that must be bought first
  base: number[] // first-row upgrades joined to the ability itself
  cells: TalentCell[]
}
export interface OwnedSignature { key: string; spec: string; bought: number[] } // spec: the tree it's attached to

const no = (why: string): Price => ({ ok: false, why })
const BOTTOM = 16

export const careerSignatures = (career: string, data: GameData) =>
  Object.entries(data.signatures ?? {}).filter(([, s]) => s.careers.includes(career)).sort(([, a], [, b]) => a.name.localeCompare(b.name))

// Trees of the character's own career, the only ones a signature ability can attach to.
export const careerTrees = (sheet: Sheet, data: GameData) =>
  sheet.specs.map((s) => s.key).filter((k) => data.careers[sheet.career]?.specs.includes(k))

export function signaturePrice(sheet: Sheet, ability: string, spec: string, data: GameData): Price {
  const info = data.signatures?.[ability], tree = data.specs[spec]
  if (!info) return no('Unknown signature ability')
  if (!info.careers.includes(sheet.career)) return no('Belongs to another career')
  if (sheet.signatures?.some((s) => s.key === ability)) return no('Already have this one')
  if (!tree || !careerTrees(sheet, data).includes(spec)) return no('Needs a specialization from your own career')
  if (sheet.signatures?.some((s) => s.spec === spec)) return no(`${tree.name} already has a signature ability`)
  const bought = sheet.specs.find((s) => s.key === spec)?.bought ?? []
  const missing = info.needs.filter((c) => !bought.includes(BOTTOM + c)).map((c) => tree.cells[BOTTOM + c].name)
  return missing.length ? no(`Buy ${missing.join(' and ')} in the bottom row of ${tree.name} first`) : { ok: true, cost: info.cost }
}

export function upgradePrice(sheet: Sheet, ability: string, i: number, data: GameData): Price {
  const info = data.signatures?.[ability], mine = sheet.signatures?.find((s) => s.key === ability)
  if (!info?.cells[i] || !mine) return no('Get the signature ability first')
  if (mine.bought.includes(i)) return no('Already bought')
  if (!info.base.includes(i) && !neighbors(info.cells, i).some((n) => mine.bought.includes(n))) return no('Buy a connected upgrade first')
  return { ok: true, cost: info.cells[i].cost }
}
