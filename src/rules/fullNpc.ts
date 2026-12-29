import { derive, DEDICATION, talentRanks, type StatKey } from './character'
import type { Built, Draft, Rules } from './creation'
import type { OwnedPower } from './forcePower'
import { isDroid } from './medicine'
import { newNpc, type Npc, type NpcTemplate } from './npc'

// An NPC made in the character builder. The build stays with the GM and can be opened again to
// spend more XP. The statblock is made from it, and `made` is what it last gave, so that changes
// the GM made to the statblock by hand can be told apart and kept.
export interface Made extends NpcTemplate { role: string; powers: OwnedPower[] }
export interface NpcBuild { draft: Draft; made: Made | null }

export const START_XP = 300
export const npcDraft = (d: Draft): Draft => ({ ...d, npc: { xp: START_XP, adversary: 1, dark: false } })

// Their effect is already in the thresholds, or listed as the Force rating.
const COUNTED: StatKey[] = ['wounds', 'strain', 'forceRating']

export function statblockFrom(d: Draft, { sheet }: Built, rules: Rules): Made {
  const stats = derive(sheet, rules.data.specs), rating = stats.forceRating.value, species = rules.species[d.species]?.name ?? ''
  const talents = talentRanks(sheet, rules.data.specs)
    .filter(({ cell }) => cell.key !== DEDICATION && !(Object.keys(cell.effects).length && Object.keys(cell.effects).every((k) => COUNTED.includes(k as StatKey))))
    .map(({ cell, ranks }) => ({ name: cell.ranked ? `${cell.name} ${ranks}` : cell.name, text: cell.text }))
  return {
    name: d.name.trim(), role: [d.rank.trim(), rules.data.specs[d.spec]?.name].filter(Boolean).join(', '), kind: 'nemesis',
    chars: sheet.chars, skills: Object.fromEntries(Object.entries(sheet.skills).filter(([, n]) => n > 0)),
    soak: stats.soak.value, wounds: stats.wounds.value, strain: stats.strain.value, meleeDefense: stats.meleeDefense.value, rangedDefense: stats.rangedDefense.value,
    talents: [
      ...(d.npc?.adversary ? [{ name: `Adversary ${d.npc.adversary}`, text: '' }] : []),
      ...(rating > 0 ? [{ name: `Force Rating ${rating}`, text: '' }, ...(d.npc?.dark ? [{ name: 'Dark Side Force User', text: '' }] : [])] : []),
      ...(isDroid(species) ? [{ name: 'Droid', text: '' }] : []),
      ...(sheet.abilities ?? []), ...talents,
    ],
    weapons: sheet.weapons, gear: sheet.gear.map((g) => (g.quantity > 1 ? `${g.name} ×${g.quantity}` : g.name)).join(', '), powers: sheet.powers ?? [],
  }
}

export const firstStatblock = (m: Made): Npc => newNpc(m, { role: m.role, powers: m.powers, group: 'Full NPCs' })

// "Dodge 2" and "Dodge 3" are the same talent.
const base = (name: string) => name.replace(/ \d+$/, '')
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// What the build gives now, with anything the GM changed, added or took off by hand left as it is.
function mergeList<T extends { name: string }>(live: T[], was: T[], now: T[]): T[] {
  const find = (list: T[], x: T) => list.find((y) => base(y.name) === base(x.name))
  return [
    ...now.flatMap((x) => { const old = find(was, x), mine = find(live, x); return !old ? [x] : !mine ? [] : [same(old, mine) ? x : mine] }),
    ...live.filter((x) => !find(was, x) && !find(now, x)),
  ]
}

const NUMBERS = ['soak', 'wounds', 'strain', 'meleeDefense', 'rangedDefense'] as const
// Numbers move by as much as the build moved them. Wounds taken and everything else stay.
export function refit(live: Npc, was: Made, now: Made): Npc {
  const moved = (mine: number, a: number, b: number) => Math.max(0, mine + b - a)
  const skills = Object.fromEntries([...new Set([...Object.keys(live.skills), ...Object.keys(now.skills)])]
    .map((k) => [k, moved(live.skills[k] ?? 0, was.skills[k] ?? 0, now.skills[k] ?? 0)] as const).filter(([k, n]) => n > 0 || (k in live.skills && !(k in was.skills))))
  const powers = (live.powers ?? []), had = (key: string) => was.powers.find((p) => p.key === key)
  return {
    ...live, skills,
    chars: Object.fromEntries(Object.entries(now.chars).map(([k, n]) => [k, moved(live.chars[k as keyof typeof now.chars], was.chars[k as keyof typeof now.chars], n)])) as Npc['chars'],
    ...(Object.fromEntries(NUMBERS.map((k) => [k, moved(live[k], was[k], now[k])])) as Pick<Npc, (typeof NUMBERS)[number]>),
    name: live.name === was.name ? now.name : live.name, role: live.role === was.role ? now.role : live.role, gear: live.gear === was.gear ? now.gear : live.gear,
    talents: mergeList(live.talents, was.talents, now.talents), weapons: mergeList(live.weapons, was.weapons, now.weapons),
    powers: [
      ...now.powers.map((p) => { const mine = powers.find((x) => x.key === p.key)?.bought ?? [], old = had(p.key)?.bought ?? []; return { key: p.key, bought: [...new Set([...p.bought, ...mine.filter((i) => !old.includes(i))])].sort((a, b) => a - b) } }),
      ...powers.filter((p) => !had(p.key) && !now.powers.some((x) => x.key === p.key)),
    ],
  }
}
