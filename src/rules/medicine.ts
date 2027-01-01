import type { Gear } from './character'
import { type Injury, healInjury } from './crits'
import type { Npc } from './npc'

// Healing. People get Medicine checks and stimpacks; droids get Mechanics checks and repair
// patches, under the same limits.
export type Method = 'medicine' | 'mechanics' | 'stimpack' | 'patch'
export type Kit = 'none' | 'basic' | 'full' // full: a physician's kit or full medpac
export const METHODS: Record<Method, { label: string; droid: boolean; takes: string; skill?: string; item?: RegExp; noun?: string }> = {
  medicine: { label: 'Medicine check', droid: false, takes: 'an action', skill: 'MED' },
  stimpack: { label: 'Use a stimpack', droid: false, takes: 'one maneuver, with no roll', item: /^stimpack/i, noun: 'stimpack' },
  mechanics: { label: 'Mechanics check (droids)', droid: true, takes: 'an action', skill: 'MECH' },
  patch: { label: 'Use a repair patch (droids)', droid: true, takes: 'one maneuver, with no roll', item: /repair patch/i, noun: 'repair patch' },
}

// The campaign's calendar, kept by the GM. Limits compare against it, so nothing has to be reset
// on every sheet when a day passes or a new scene starts.
export interface Clock {
  day: number; scene: number
  rest?: number // the scene that just ended in a chance to catch their breath
  over?: number // scenes and fights that have ended. Starting a fight is a new scene, but doesn't end one.
  session?: number // sessions that have ended
  due?: boolean // a new scene is owed once the last fight ends
}
// Before the GM first moves it on. Scenes start at 0 because the first step adds 1 to nothing.
export const CLOCK: Clock = { day: 1, scene: 0 }
const NEVER = -1
// What has been done for one patient: doses on that day, and the last scene with a wound check.
export interface Care { day?: number; stims?: number; patches?: number; scene?: number }
const DOSES = 5, PATCH = 3, WEEK = 7
// After an encounter, each character can shake off some strain once. A new scene ends the chance.
export const canRecover = (clock: Clock, recovered: number | undefined) => clock.rest === clock.scene && recovered !== clock.scene
// What the end of a fight does to the clock. Nothing comes back to anyone while another fight is
// still going on; the last one to end does it for all of them. `fresh` starts a new scene first,
// for a fight that didn't start one.
export function fightOver(c: Clock, others: boolean, fresh: boolean): Clock {
  if (others) return fresh ? { ...c, due: true } : c
  const scene = c.scene + (fresh || c.due ? 1 : 0)
  return { ...c, scene, rest: scene, over: (c.over ?? 0) + 1, due: false }
}
// A full night's rest heals one wound and clears strain. Droids mend themselves the same way.
export const slept = (b: { wounds: number }, nights: number) => ({ wounds: Math.max(0, b.wounds - nights), strain: 0 })
export const dosesToday = (care: Care | undefined, clock: Clock, kind: 'stims' | 'patches') => (care?.day === clock.day ? care[kind] ?? 0 : 0)

export const isDroid = (species: string) => /\bdroid\b/i.test(species)
export const npcIsDroid = (n: Pick<Npc, 'name' | 'talents'>) => isDroid(n.name) || n.talents.some((t) => /^droid\b/i.test(t.name.trim()))

// The best medical kit someone carries, as the first choice when they treat someone.
export function kitFrom(gear: Pick<Gear, 'name'>[]): Kit {
  const has = (r: RegExp) => gear.some((g) => r.test(g.name))
  return has(/physician.?s kit|^medpac\b/i) ? 'full' : has(/medpac|medical backpack/i) ? 'basic' : 'none'
}

export interface Patient { droid: boolean; wounds: number; limit: number; strain: number; crits: Injury[]; care: Care }
export interface Healer { self: boolean; kit: Kit; steady: boolean; surgeon: number; physician: number; stim: number } // steady: Master Doctor
export interface Option { id: string; label: string; difficulty: number; no?: string } // no: why it can't be tried

// Up to half the wound threshold, over half, and past it.
export const woundDifficulty = (wounds: number, limit: number) => (wounds > limit ? 3 : wounds * 2 > limit ? 2 : 1)

function difficulty(base: number, p: Patient, h: Healer) {
  const all = base + (h.self ? (p.droid ? 1 : 2) : 0) + (h.kit === 'none' ? 1 : 0)
  return h.steady && !p.droid ? Math.max(1, all - 1) : all
}
export const wrongMethod = (method: Method, droid: boolean) =>
  METHODS[method].droid === droid ? '' : droid ? "Medicine and stimpacks don't work on droids. Try Mechanics or a repair patch." : 'Mechanics and repair patches only work on droids. Try Medicine or a stimpack.'

// Everything a check could try to heal on this patient.
export function options(p: Patient, h: Healer, clock: Clock): Option[] {
  const wounds: Option = { id: 'wounds', label: 'Heal wounds', difficulty: difficulty(woundDifficulty(p.wounds, p.limit), p, h) }
  if (p.wounds <= 0) wounds.no = 'No wounds to heal'
  else if (p.care.scene === clock.scene) wounds.no = 'Already had a check for wounds this encounter'
  return [wounds, ...p.crits.flatMap((c, i): Option[] => {
    if (c.healed) return []
    const wait = c.tried === undefined ? 0 : c.tried + WEEK - clock.day
    const no = !c.severity ? 'No set difficulty, so the GM handles this one' : wait > 0 ? `Tried already. Again in ${wait} day${wait === 1 ? '' : 's'}` : ''
    return [{ id: `crit:${i}`, label: `Heal injury: ${c.name}`, difficulty: difficulty(c.severity ?? 0, p, h), ...(no && { no }) }]
  })]
}

// What a treatment changed, so exactly that can be taken back.
export interface CareChange {
  wounds: number; strain: number // healed
  injury?: { before: Injury; after: Injury | null }
  dose?: 'stims' | 'patches'
  scene?: number // the last scene with a wound check before this one; -1 for never
}
export type Body = Pick<Patient, 'wounds' | 'strain' | 'crits' | 'care'>
export interface Treated { body: Body; change: CareChange; text: string }
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function giveDose(p: Patient, h: Pick<Healer, 'stim'>, method: 'stimpack' | 'patch', clock: Clock): Treated | string {
  const wrong = wrongMethod(method, p.droid)
  if (wrong) return wrong
  if (p.wounds <= 0) return 'No wounds to heal, so nothing was used.'
  const kind = method === 'stimpack' ? 'stims' : 'patches', used = dosesToday(p.care, clock, kind)
  if (used >= DOSES) return `Already had ${DOSES} today, so another would do nothing. None was used.`
  const wounds = Math.min(p.wounds, method === 'patch' ? PATCH : DOSES - used + h.stim)
  const today: Care = p.care.day === clock.day ? p.care : { ...p.care, day: clock.day, stims: 0, patches: 0 }
  return {
    body: { ...p, wounds: p.wounds - wounds, care: { ...today, [kind]: used + 1 } },
    change: { wounds, strain: 0, dose: kind }, text: `heals ${plural(wounds, 'wound')} (${used + 1} of ${DOSES} today)`,
  }
}

// Healing with the Force: it counts as a stimpack, against the same daily limit.
export interface ForceHeal { wounds: number; strain: boolean } // strain: also heals as much strain
export function giveForce(p: Patient, f: ForceHeal, clock: Clock): Treated | string {
  if (p.droid) return "The Force can't heal a droid."
  if (p.wounds <= 0) return 'No wounds to heal.'
  const used = dosesToday(p.care, clock, 'stims')
  if (used >= DOSES) return `They have already had ${DOSES} stimpacks or uses of Heal today, so it does nothing.`
  const wounds = Math.min(p.wounds, f.wounds), strain = f.strain ? Math.min(p.strain, wounds) : 0
  const today: Care = p.care.day === clock.day ? p.care : { ...p.care, day: clock.day, stims: 0, patches: 0 }
  return {
    body: { ...p, wounds: p.wounds - wounds, strain: p.strain - strain, care: { ...today, stims: used + 1 } },
    change: { wounds, strain, dose: 'stims' }, text: `heals ${plural(wounds, 'wound')}${strain ? ` and ${strain} strain` : ''} (counts as a stimpack, ${used + 1} of ${DOSES} today)`,
  }
}

export interface CheckRoll { success: number; advantage: number; triumph: number; despair: number }
export function giveCheck(p: Patient, h: Healer, pick: string, r: CheckRoll, clock: Clock): Treated | string {
  const o = options(p, h, clock).find((x) => x.id === pick)
  if (!o) return 'That injury is no longer there.'
  if (o.no) return `${o.no}.`
  const ok = r.success > 0
  const strain = ok ? Math.min(p.strain, Math.max(0, r.advantage + (h.kit === 'full' && !p.droid ? 1 : 0)) + (pick === 'wounds' && !p.droid ? h.physician : 0)) : 0
  const extra = `${strain ? ` and ${strain} strain` : ''}${r.triumph ? '. Triumph: the GM may let it heal more' : ''}${r.despair ? '. Despair: something goes badly wrong' : ''}`
  if (pick === 'wounds') {
    const wounds = ok ? Math.min(p.wounds, r.success + (p.droid ? 0 : h.surgeon)) : 0
    return {
      body: { wounds: p.wounds - wounds, strain: p.strain - strain, crits: p.crits, care: { ...p.care, scene: clock.scene } },
      change: { wounds, strain, scene: p.care.scene ?? NEVER }, text: ok ? `heals ${plural(wounds, 'wound')}${extra}` : `heals nothing${extra}`,
    }
  }
  const at = +pick.slice(5), before = p.crits[at]
  const crits = ok ? healInjury(p.crits, at) : p.crits.map((c, i) => (i === at ? { ...c, tried: clock.day } : c))
  const after = ok && !before.lasting ? null : crits[at]
  return {
    body: { wounds: p.wounds, strain: p.strain - strain, crits, care: p.care },
    change: { wounds: 0, strain, injury: { before, after } }, text: ok ? `heals the injury ${before.name}${extra}` : `doesn't heal ${before.name}${extra}`,
  }
}

// Takes back one treatment and leaves anything that happened since.
export function takeBackCare(b: Body, c: CareChange): Body {
  let crits = b.crits
  if (c.injury) {
    const { before, after } = c.injury
    const at = after ? crits.findIndex((x) => x.name === after.name && x.roll === after.roll && !!x.healed === !!after.healed) : -1
    crits = at >= 0 ? crits.map((x, i) => (i === at ? before : x)) : after ? crits : [...crits, before]
  }
  const care = { ...b.care }
  if (c.dose) care[c.dose] = Math.max(0, (care[c.dose] ?? 0) - 1)
  if (c.scene !== undefined) care.scene = c.scene
  return { wounds: b.wounds + c.wounds, strain: b.strain + c.strain, crits, care }
}

// Ranks of a talent in a list of names, such as "Surgeon 2".
export const ranksIn = (list: { name: string; text?: string }[], talent: RegExp) => list.reduce((sum, t) => {
  if (!talent.test(t.name)) return sum
  return sum + +(/(\d+)\s*$/.exec(t.name)?.[1] ?? /\brank (\d+)/i.exec(t.text ?? '')?.[1] ?? 1)
}, 0)
export const TALENTS = { surgeon: /^surgeon(\s+\d+)?$/i, physician: /^physician(\s+\d+)?$/i, stim: /^stimpack speciali[sz]ation(\s+\d+)?$/i, steady: /^master doctor$/i }

// Uses up one of an item, dropping it when none are left.
export function useOne(gear: Gear[], item: RegExp): Gear[] | null {
  const at = gear.findIndex((g) => item.test(g.name) && g.quantity > 0)
  return at < 0 ? null : gear.flatMap((g, i) => (i !== at ? [g] : g.quantity > 1 ? [{ ...g, quantity: g.quantity - 1 }] : []))
}
export function putBack(gear: Gear[], one: Gear, n = 1): Gear[] {
  const at = gear.findIndex((g) => g.name === one.name)
  return at < 0 ? [...gear, { ...one, quantity: n }] : gear.map((g, i) => (i === at ? { ...g, quantity: g.quantity + n } : g))
}
