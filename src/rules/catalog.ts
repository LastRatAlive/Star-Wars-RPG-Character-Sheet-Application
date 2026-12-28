import { type Gear, isSuit, type Sheet, type Weapon } from './character'

// The campaign's list of weapons and gear to pick from. The list itself lives in the
// campaign's database, not in this public repo.
interface Listed { price: number | null; restricted: boolean; rarity: number | null }
export interface CatalogWeapon extends Weapon, Listed {}
export interface CatalogGear extends Listed { name: string; kind: string; encumbrance: number; soak: number; defense: number; link: string }

// Every word must appear. Names that start with what was typed come first.
export function search<T extends { name: string }>(list: T[], text: string, extra: (x: T) => boolean = () => true): T[] {
  const q = text.trim().toLowerCase()
  const words = q.split(/\s+/).filter(Boolean)
  const hits = list.filter((x) => extra(x) && words.every((w) => x.name.toLowerCase().includes(w)))
  return q ? [...hits.filter((x) => x.name.toLowerCase().startsWith(q)), ...hits.filter((x) => !x.name.toLowerCase().startsWith(q))] : hits
}

export function toWeapon({ name, skill, damage, addBrawn, crit, range, qualities, encumbrance }: CatalogWeapon): Weapon {
  return { name, skill, damage, addBrawn, crit, range, qualities, encumbrance }
}

// Another of something already carried adds to its quantity. Armor is kept as separate items,
// and a suit is put on only when no other is worn.
export function addGear(gear: Gear[], item: CatalogGear): Gear[] {
  const armor = item.soak > 0 || item.defense > 0
  const have = armor ? -1 : gear.findIndex((g) => g.name === item.name)
  if (have >= 0) return gear.map((g, i) => (i === have ? { ...g, quantity: g.quantity + 1 } : g))
  const { name, encumbrance, soak, defense, link } = item
  return [...gear, { name, encumbrance, soak, defense, quantity: 1, note: '', worn: armor && !gear.some((g) => g.worn && (isSuit(g) || !isSuit(item))), ...(link && { link }) }]
}

// What the characters' ship, base or employer hands out for nothing: item names, set by the GM.
export interface Armory { weapons: string[]; gear: string[] }
export type Part = keyof Armory
export const EMPTY_ARMORY: Armory = { weapons: [], gear: [] }

// The GM hands out anything. Players take what is in the armory, and pay for the rest.
export const isFree = (item: Listed & { name: string }, issued: string[], isGM: boolean) => isGM || issued.includes(item.name) || item.price === 0

export const canBuy = (sheet: Pick<Sheet, 'credits'>, item: Listed) => item.price !== null && item.price <= sheet.credits
export const priceText = (item: Listed) => (item.price === null ? 'Not for sale' : `${item.price.toLocaleString('en-US')} credits`) + (item.restricted ? ' · restricted' : '')
