import { CHARACTERISTICS, type CharKey, type SkillInfo, type TalentCell } from './character'
import { KNOWLEDGE } from './talentDice'
import type { Often } from './usedTalents'

// Talents a player chooses to use. What each one needs is read from the campaign's own talent
// text, so nothing from the books is kept here.
export interface Ranked { cell: Pick<TalentCell, 'key' | 'name' | 'text' | 'type'>; ranks: number }
export type When = 'action' | 'maneuver' | 'free' | 'reaction'
export const WHEN: Record<When, string> = { action: 'Action', maneuver: 'Maneuver', free: 'Free', reaction: 'When something happens' }
export interface Check { skills: string[]; char?: CharKey; difficulty: number; challenge: number; force: boolean }
// `most` is the largest amount, when the player picks how much to suffer.
export interface Strain { least: number; most: number }
export interface TalentUse { talent: Ranked; when: When; check?: Check; strain?: Strain; limit: string; often?: Often }
interface Who { chars: Record<CharKey, number>; skills: Record<string, number> }

const DICE = String.raw`\(((?:\[(?:Difficulty|Challenge)\]\s*)+)\)`
const NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 }
const flat = (t: string) => t.replace(/\s+/g, ' ')

function skillsIn(words: string, skills: Record<string, SkillInfo>): string[] {
  const said = words.toLowerCase(), named = Object.keys(skills).filter((k) => said.includes(skills[k].name.toLowerCase()))
  if (named.length) return named
  const loose = said.includes('piloting') ? ['PILOTPL', 'PILOTSP'] : said.includes('knowledge') ? KNOWLEDGE : []
  return loose.filter((k) => skills[k])
}
const count = (dice: string) => ({ difficulty: dice.match(/\[Difficulty\]/g)?.length ?? 0, challenge: dice.match(/\[Challenge\]/g)?.length ?? 0 })

function checkIn(text: string, skills: Record<string, SkillInfo>): Check | undefined {
  const m = new RegExp(`${DICE}\\s*([^.;:]{3,70}?) check`, 'i').exec(text)
  const found = m ? skillsIn(m[2], skills) : []
  if (!m || !found.length) return undefined
  const char = (Object.keys(CHARACTERISTICS) as CharKey[]).find((k) => m[2].includes(`(${CHARACTERISTICS[k]})`))
  return { skills: found, ...count(m[1]), ...(char && { char }), force: /^[^.]*\[Force\]/.test(text.slice(m.index)) }
}

function strainIn(text: string, ranks: number, who: Who, skills: Record<string, SkillInfo>): Strain | undefined {
  // Strain that lands on someone else, or on a ship, isn't a price.
  for (const m of text.matchAll(/\bsuffer(?:ing)? (?:(\d|one|two|three|four) strain|(?:a number of )?strain (?:no greater than|up to|to upgrade))([^.]*)/gi)) {
    if (/\b(caus|forc|enem|allies)\w*[^.]*$/i.test(text.slice(0, m.index)) || /^ (every|per) /i.test(m[2])) continue
    if (m[1]) { const n = NUMBER[m[1].toLowerCase()] ?? +m[1]; return { least: n, most: n } }
    const limit = `${m[2]} ${/(?:cannot|may not) exceed ([^.]*)/i.exec(text)?.[1] ?? ''}`
    const char = (Object.keys(CHARACTERISTICS) as CharKey[]).find((k) => limit.includes(CHARACTERISTICS[k]))
    const skill = Object.keys(skills).find((k) => limit.includes(`ranks in ${skills[k].name}`))
    const most = char ? who.chars[char] : skill ? who.skills[skill] ?? 0 : /ranks/i.test(limit) ? ranks * (/twice/i.test(limit) ? 2 : 1) : 10
    return { least: 1, most: Math.max(1, most) }
  }
  return undefined
}

export function talentUses(list: Ranked[], who: Who, skills: Record<string, SkillInfo>): TalentUse[] {
  const text = (t: Ranked) => flat(t.cell.text)
  return list.filter((t) => t.cell.type !== 'Passive').map((t) => {
    const words = text(t), better = list.find((x) => x.cell.key === `${t.cell.key}IMP`)
    let when: When = t.cell.type === 'Action' ? 'action' : t.cell.type === 'Maneuver' ? 'maneuver' : t.cell.type === 'IncidentalOOT' ? 'reaction' : 'free'
    let check = checkIn(words, skills)
    // An improved talent may make the first one easier, or let it be done as a maneuver.
    const easier = better && !/as a maneuver/i.test(text(better)) && new RegExp(`reduced to \\w+ ${DICE}`, 'i').exec(text(better))
    if (check && easier) check = { ...check, ...count(easier[1]) }
    const first = !check && t.cell.key.endsWith('IMP') ? list.find((x) => `${x.cell.key}IMP` === t.cell.key) : undefined
    const quick = first && /as a maneuver/i.test(words) && new RegExp(DICE).exec(words), base = first && checkIn(text(first), skills)
    if (quick && base) { check = { ...base, ...count(quick[1]) }; when = 'maneuver' }
    const strain = strainIn(words, t.ranks, who, skills)
    const limit = /once per (?:game )?session/i.test(words) ? 'once per session' : /once per encounter/i.test(words) ? 'once per encounter' : /once per round/i.test(words) ? 'once per round' : ''
    const often: Often | undefined = limit === 'once per session' ? 'session' : limit === 'once per encounter' ? 'encounter' : undefined
    return { talent: t, when, ...(often && { often }), ...(check && { check }), ...(strain && { strain }), limit }
  })
}
// A button only helps when the app has something to do.
export const canPress = (u: TalentUse, fighting: boolean) => !!u.check || !!u.strain || (fighting && (u.when === 'action' || u.when === 'maneuver'))
