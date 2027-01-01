import { type Craft, type Crit, hasStats } from '../model'
import { critCraft, type CritRow, hullLimit, strainLimit } from './crits'
import { commandDice } from './dice'
import { berthsForSize, placeOf } from './hangar'
import { type Die, parsePool } from './roller'
import { critFor, type EnemyGun, type EnemyShip, flying, gunLines, isDisguised, nothing, parseGuns, pastArmor, type Shot } from './shipFire'
import type { ShipRound } from './shipRound'

// Our other ships in a ship fight. Alike ships can share a turn as a wing. As with any minion
// group, they make one attack between them, and it gets weaker as they are lost.
export interface Wing {
  name: string; craft: string[]
  by: string // the player who flies it, or '' for the GM
  agility: number // for a wing; its skill is one less than the ships still flying
  gunners: string // dice for a ship on its own, such as yyg
  from: number // the first round it acts in
  crew?: string[] // other players aboard, who can fire its weapons
  listed?: string // its entry in the GM's ship list, which keeps its damage
}
type Fleet = Record<string, Craft>

export const wingKey = (id: string) => `wing:${id}`
export const wingOf = (r: Pick<ShipRound, 'wings'>, slot: string | undefined) => (slot?.startsWith('wing:') ? r.wings?.[slot.slice(5)] : undefined)
export const canFight = (c: Craft | undefined): c is Craft => !!c && hasStats(c) && !c.destroyed && placeOf(c) === 'formation' && c.hullTrauma <= hullLimit(c)
export const flyingIn = (w: Wing, fleet: Fleet) => w.craft.filter((id) => canFight(fleet[id]))
export const wingDice = (w: Wing, left: number): Die[] => (w.craft.length > 1 ? commandDice(w.agility, Math.max(0, left - 1), 0) : parsePool(w.gunners))
// Turns to pass over: wings with nobody left to fly, and those still launching.
export const withWings = (r: ShipRound, fleet: Fleet): ShipRound =>
  ({ ...r, out: Object.entries(r.wings ?? {}).filter(([, w]) => r.round < w.from || !flyingIn(w, fleet).length).map(([id]) => wingKey(id)) })
export const inWing = (r: Pick<ShipRound, 'wings'>, craft: string) => Object.values(r.wings ?? {}).some((w) => w.craft.includes(craft))
// Ships that could share a turn.
export function alike(list: [string, Craft][]): [string, Craft][][] {
  const groups = new Map<string, [string, Craft][]>()
  for (const x of list) {
    const c = x[1], k = [c.type || c.name, c.silhouette, c.hullThreshold, c.weapons].join('|')
    groups.set(k, [...(groups.get(k) ?? []), x])
  }
  return [...groups.values()]
}

// A ship from the GM's list, joining our side for one fight. Players can see our ships, so its notes
// stay behind, and so does its picture when it goes by another name. A squadron becomes one record
// for each craft still flying, the last carrying any damage not yet enough to lose another.
export function asAllies(e: EnemyShip): Craft[] {
  const left = e.count > 1 ? flying(e) : 1, over = e.count > 1 ? e.hullTrauma - (e.count - left) * e.hullThreshold : e.hullTrauma
  return Array.from({ length: left }, (_, i): Craft => ({
    name: e.count > 1 ? `${e.name} ${i + 1}` : e.name, type: e.count > 1 ? e.name : '', pilot: '', notes: '', silhouette: e.silhouette, speed: e.speed, handling: e.handling, armor: e.armor,
    hullThreshold: e.hullThreshold, strainThreshold: e.strainThreshold, hullTrauma: i === left - 1 ? over : 0, systemStrain: e.count > 1 ? 0 : e.systemStrain, defense: e.defense,
    weapons: gunLines(e.weapons), crits: e.count > 1 ? [] : e.crits, destroyed: false, place: 'formation', launched: true, berths: berthsForSize(e.silhouette), visiting: true, ...(e.art && !isDisguised(e) && { art: e.art }),
  }))
}

// Weapons are typed either as in the GM's ship list, or as "Name: Forward, Dmg 5, Crit 3, Close, Linked 1".
const RANGES = /^(close|short|medium|long|extreme)$/i
export const craftGuns = (text: string): EnemyGun[] => text.split('\n').flatMap((line) => {
  if (line.includes(';')) return parseGuns(line)
  const m = /^\s*([^:]+):(.*)$/.exec(line), damage = /\bd(?:mg|amage)\s*(\d+)/i.exec(line)
  if (!m || !damage) return []
  const parts = m[2].split(',').map((x) => x.trim()).filter((x) => x && !/^(d(mg|amage)|crit(ical)?)\b/i.test(x))
  const range = parts.find((x) => RANGES.test(x)), arc = parts.find((x) => /^(all|fore|forward|aft|port|starboard|turret)\b/i.test(x))
  const crit = /\bcrit(?:ical)?\s*(\d+)/i.exec(line)
  return [{ name: m[1].trim(), damage: +damage[1], crit: crit ? +crit[1] : null, arc: arc ?? 'All', range: range ?? 'Close', qualities: parts.filter((x) => x !== range && x !== arc).join(', ') }]
})

export const craftState = (c: Craft) => c.destroyed ? 'destroyed' : c.hullTrauma > hullLimit(c) ? 'disabled' : `hull ${c.hullTrauma}/${hullLimit(c)}`
export interface CraftChange { hull: number; strain: number; crit: Pick<Crit, 'name' | 'roll'> | null; destroyed: boolean }
export function hitCraft(c: Craft, s: Shot, rows: CritRow[] | null): { craft: Craft; did: CraftChange; text: string } {
  const dealt = pastArmor(s, c.armor)
  if (!dealt) return { craft: c, did: { hull: 0, strain: 0, crit: null, destroyed: false }, text: nothing(s) }
  const hurt = { ...c, hullTrauma: c.hullTrauma + (s.ion ? 0 : dealt), systemStrain: c.systemStrain + (s.ion ? dealt : 0) }
  const x = critFor(s, c.crits?.length ?? 0, rows), craft = x ? critCraft(hurt, x.row, x.total, s.arc) : hurt
  return {
    craft, text: `${dealt} ${s.ion ? 'system strain' : 'damage'} after armor.${x?.text ?? ''} Now ${craftState(craft)}${craft.systemStrain > strainLimit(craft) ? ', systems down' : ''}.`,
    did: { hull: craft.hullTrauma - c.hullTrauma, strain: craft.systemStrain - c.systemStrain, crit: x && { name: x.row.name, roll: x.total }, destroyed: craft.destroyed && !c.destroyed },
  }
}
export function unhitCraft(c: Craft, d: CraftChange): Craft {
  const at = d.crit ? (c.crits ?? []).findIndex((x) => x.name === d.crit!.name && x.roll === d.crit!.roll) : -1
  return { ...c, hullTrauma: Math.max(0, c.hullTrauma - d.hull), systemStrain: Math.max(0, c.systemStrain - d.strain), crits: (c.crits ?? []).filter((_, i) => i !== at), destroyed: c.destroyed && !d.destroyed }
}
