import type { Band } from './encounter'
import type { Die } from './roller'

// What talents do to a roll, by the talent's key in the rules data. Each number is per rank,
// unless `flat`. Wording always comes from the campaign's own data, never from here.
interface Change { boost?: number; clear?: number; easier?: number; flat?: boolean; skills?: string[] }
export interface Ranked { cell: { key: string; name: string; text: string }; ranks: number }

export const KNOWLEDGE = ['CORE', 'EDU', 'LORE', 'OUT', 'UND', 'WARF', 'XEN']

// These always apply to checks with their skills.
const ALWAYS: Record<string, Change & { skills: string[] }> = {
  COM: { boost: 1, skills: ['LEAD'] }, COMBATVET: { boost: 1, skills: ['BRAWL', 'DISC'] }, PHYSTRAIN: { boost: 1, skills: ['ATHL', 'RESIL'] },
  SAVVY: { boost: 1, skills: ['CHARM', 'NEG'] }, STALK: { boost: 1, skills: ['STEAL', 'COORD'] }, UNCANREAC: { boost: 1, skills: ['VIGIL'] }, UNCANSENS: { boost: 1, skills: ['PERC'] },
  COMMPRES: { clear: 1, skills: ['LEAD', 'COOL'] }, CONDITIONED: { clear: 1, skills: ['ATHL', 'COORD'] }, CONV: { clear: 1, skills: ['DECEP', 'SKUL'] },
  GALMAP: { clear: 1, skills: ['ASTRO'] }, GEARHD: { clear: 1, skills: ['MECH'] }, IRONBODY: { clear: 1, skills: ['COORD', 'RESIL'] }, KEENEYED: { clear: 1, skills: ['PERC', 'VIGIL'] },
  KILL: { clear: 1, skills: ['CHARM', 'LEAD'] }, LEVER: { clear: 1, skills: ['COOL', 'NEG'] }, PLAUSDEN: { clear: 1, skills: ['COERC', 'DECEP'] }, RESEARCH: { clear: 1, skills: KNOWLEDGE },
  SAVVYNEG: { clear: 1, skills: ['NEG', 'SW'] }, SKILLJOCK: { clear: 1, skills: ['PILOTPL', 'PILOTSP'] }, STEADYNERVES: { clear: 1, skills: ['COOL', 'SKUL'] }, STRSMART: { clear: 1, skills: ['SW', 'UND'] },
}
// Lowers the difficulty once however many ranks they have, so it's kept apart from its setback dice.
const ALSO_EASIER: Record<string, string[]> = { SECRETLORE: ['LORE'] }
ALWAYS.SECRETLORE = { clear: 1, skills: ['LORE'] }

// These depend on what the check is for, so whoever is rolling decides. The skills are the ones
// such checks usually use, so they aren't offered on every roll.
const SITUATIONS: Record<string, Change & { skills: string[]; once?: Change }> = {
  BEASTWRANG: { boost: 1, skills: ['SURV'] }, BYP: { clear: 1, skills: ['SKUL', 'COMP', 'MECH'] }, COD: { clear: 1, once: { easier: 1 }, skills: ['COMP', 'EDU', 'SKUL'] }, CONF: { easier: 1, skills: ['DISC'] },
  CONSTSPEC: { clear: 1, skills: ['MECH', 'SURV'] }, CYBERNETICIST: { clear: 1, skills: ['MECH', 'MED'] }, DEFTMAKER: { clear: 1, skills: ['MECH', 'COMP'] }, EXHANDLER: { clear: 1, skills: ['SURV'] },
  EXTRACK: { clear: 1, skills: ['SURV', 'PERC'] }, FORAG: { clear: 2, flat: true, skills: ['SURV', 'PERC'] }, HUNT: { boost: 1, skills: ['SURV', 'PERC', 'STEAL', 'MED'] }, INVENT: { boost: 1, skills: ['MECH'] },
  OUTDOOR: { clear: 1, skills: ['SURV', 'ATHL', 'COORD', 'RESIL'] }, PLANMAP: { clear: 1, skills: ['SW', 'SURV'] }, SENSDEMO: { boost: 1, flat: true, skills: ['CHARM', 'COERC', 'DECEP'] },
  SHORTCUT: { boost: 1, skills: ['PILOTPL', 'PILOTSP', 'ATHL', 'COORD'] }, SLEIGHTMIND: { boost: 1, flat: true, skills: ['STEAL'] }, UTINNI: { clear: 1, skills: ['PERC', 'SURV', 'SW'] },
}
const IN_FIGHTS: Record<string, Change> = {
  HUNT: { boost: 1 }, QUICKST: { boost: 1 }, PERSTARGET: { boost: 1, flat: true }, PRESSHOT: { boost: 1, flat: true, skills: ['RANGLT'] },
  DUELTRAIN: { boost: 1, flat: true, skills: ['MELEE', 'LTSABER'] }, MULTOPP: { boost: 1, flat: true, skills: ['BRAWL', 'MELEE', 'LTSABER'] },
}
// Rolls the app knows the reason for.
export type Purpose = 'initiative' | 'poison'
const FOR: Record<Purpose, Record<string, Change>> = { initiative: { READANY: { clear: 1 } }, poison: { BLO: { boost: 1 } } }

const many = (d: Die, n: number) => Array<Die>(Math.max(0, n)).fill(d)
const diceOf = (c: Change, ranks: number): Die[] => { const n = c.flat ? 1 : ranks; return [...many('b', (c.boost ?? 0) * n), ...many('x', (c.clear ?? 0) * n), ...many('e', (c.easier ?? 0) * n)] }
const fits = (c: Change | undefined, skill: string) => !!c && (!c.skills || c.skills.includes(skill))

const always = (t: Ranked, skill: string): Die[] => [...(fits(ALWAYS[t.cell.key], skill) ? diceOf(ALWAYS[t.cell.key], t.ranks) : []), ...(ALSO_EASIER[t.cell.key]?.includes(skill) ? ['e' as const] : [])]
export const talentDice = (list: Ranked[], skill: string): Die[] => list.flatMap((t) => always(t, skill))
export const purposeDice = (list: Ranked[], why: Purpose): Die[] => list.flatMap((t) => (FOR[why][t.cell.key] ? diceOf(FOR[why][t.cell.key], t.ranks) : []))

export function says(dice: Die[]) {
  const n = (d: Die) => dice.filter((x) => x === d).length
  return [n('b') && `+${n('b')} boost`, n('x') && `removes ${n('x')} setback`, n('e') && `${n('e')} easier`].filter(Boolean).join(', ')
}
export interface Situation { key: string; name: string; text: string; dice: Die[]; skills?: string[] }
const from = (list: Ranked[], table: Record<string, Change & { once?: Change }>): Situation[] => list.flatMap(({ cell, ranks }) => {
  const c = table[cell.key]
  return c ? [{ key: cell.key, name: cell.name, text: cell.text, dice: [...diceOf(c, ranks), ...(c.once ? diceOf(c.once, 1) : [])], ...(c.skills && { skills: c.skills }) }] : []
})
// Everything that could change a check with this skill. `on` is how it starts: talents that always
// apply are on, and the player can still turn one off.
export const optionsFor = (list: Ranked[], skill: string): (Situation & { on: boolean })[] => [
  ...list.flatMap((t) => { const dice = always(t, skill); return dice.length ? [{ key: t.cell.key, name: t.cell.name, text: t.cell.text, dice, on: true }] : [] }),
  ...from(list, SITUATIONS).filter((s) => s.skills!.includes(skill)).map((s) => ({ ...s, on: false })),
]
export const fightSituations = (list: Ranked[], skill: string) => from(list, IN_FIGHTS).filter((s) => !s.skills || s.skills.includes(skill))
export const tickedDice = (list: Situation[], ticked: string[]): Die[] => list.filter((s) => ticked.includes(s.key)).flatMap((s) => s.dice)

// Extra damage on one hit of an attack. Without a range, only what works at any range counts.
const DAMAGE: Record<string, { skills: string[]; bands?: Band[] }> = {
  POINTBL: { skills: ['RANGHVY', 'RANGLT'], bands: ['Engaged', 'Short'] }, BAR: { skills: ['RANGHVY', 'GUNN'], bands: ['Long', 'Extreme'] }, FERSTR: { skills: ['BRAWL', 'MELEE'] },
}
export function talentDamage(list: Ranked[], skill: string, band?: Band) {
  const mine = list.filter(({ cell }) => { const d = DAMAGE[cell.key]; return d?.skills.includes(skill) && (!d.bands || (!!band && d.bands.includes(band))) })
  return { amount: mine.reduce((n, t) => n + t.ranks, 0), names: mine.map((t) => t.cell.name) }
}
// Extra strain shaken off after a fight.
export const extraRest = (list: Ranked[]) => list.find((t) => t.cell.key === 'RAPREC')?.ranks ?? 0

// Talents that let a character reroll a check with these skills once a session. The app only
// reminds players; they keep track of using it.
const REROLLS: Record<string, string[]> = {
  NATATHL: ['ATHL', 'COORD'], NATBLADE: ['LTSABER', 'MELEE'], NATBRAW: ['BRAWL', 'MELEE'], NATCHAMP: ['LEAD', 'LTSABER'], NATCHARM: ['CHARM', 'DECEP'], NATCOMM: ['RANGLT', 'STEAL'], NATDOC: ['MED'],
  NATDRIV: ['PILOTPL', 'GUNN'], NATENF: ['COERC', 'SW'], NATHUN: ['PERC', 'VIGIL'], NATINST: ['DISC', 'LEAD'], NATLEAD: ['COOL', 'LEAD'], NATMAR: ['RANGLT', 'RANGHVY'], NATMERCH: ['SW', 'NEG'],
  NATNEG: ['COOL', 'NEG'], NATOP: ['PILOTPL', 'PILOTSP'], NATOUT: ['RESIL', 'SURV'], NATPIL: ['PILOTSP', 'GUNN'], NATPRO: ['COMP', 'ASTRO'], NATROG: ['SKUL', 'STEAL'], NATSCH: KNOWLEDGE, NATTIN: ['MECH'], NATTROOP: ['GUNN', 'RANGHVY'],
}
const GONE = 'reroll used this session'
export const rerollGone = (note: string) => note.endsWith(GONE)
export const rerolls = (list: Ranked[], skill: string, used: string[] = []) => list.filter((t) => REROLLS[t.cell.key]?.includes(skill)).map((t) => `${t.cell.name}: ${used.includes(t.cell.key) ? GONE : '1 reroll per session'}`)
// What to show under a skill's name.
export const skillNotes = (list: Ranked[], skill: string, used?: string[]) => { const names = optionsFor(list, skill).map((o) => o.name).join(', '); return [...(names ? [names] : []), ...rerolls(list, skill, used)] }

export const ranksOf = (list: Ranked[], key: string) => list.find((t) => t.cell.key === key)?.ranks ?? 0
