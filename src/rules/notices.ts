import type { Craft, CrewMember, Ship, ZoneId } from '../model'
import { hullLimit, strainLimit } from './crits'
import { placeOf } from './hangar'

// News for the whole table, worked out by comparing a record with how it was a moment ago. Only
// things going wrong are news. Everyone can already see these records, so nothing here is secret.
export interface News { title: string; text: string }

export function crewNews(was: Record<string, CrewMember>, now: Record<string, CrewMember>): News[] {
  const hit = (status: string, word: string) => {
    const list = Object.keys(now).filter((id) => was[id] && was[id].dutyStatus !== status && now[id].dutyStatus === status).map((id) => now[id])
    if (list.length < 4) return list.map((c) => ({ title: `${c.name} ${word}`, text: c.role }))
    return [{ title: `${list.length} crew ${word}`, text: list.map((c) => c.name).join(', ') }]
  }
  return [...hit('KIA', 'killed in action'), ...hit('WOUNDED', 'wounded')]
}

// A section knocked out takes its systems with it, so that's one piece of news and not several.
export function shipNews(was: Ship, now: Ship): News[] {
  const out: News[] = []
  for (const id of Object.keys(now.zones) as ZoneId[]) {
    const a = was.zones[id], b = now.zones[id]
    if (!a) continue
    const down = Object.keys(b.systems).filter((k) => a.systems[k]?.online && !b.systems[k].online).map((k) => b.systems[k])
    if (a.integrity > 0 && b.integrity <= 0) out.push({ title: `${b.name} knocked out`, text: down.length ? `Offline: ${down.map((s) => s.name).join(', ')}` : '' })
    else out.push(...down.map((s) => ({ title: `${s.name} offline`, text: s.offlineEffect })))
  }
  for (const [id, w] of Object.entries(now.weapons)) if (was.weapons[id]?.online && !w.online) out.push({ title: `${w.name} offline`, text: '' })
  if (was.systemStrain <= strainLimit(was) && now.systemStrain > strainLimit(now)) out.push({ title: `${now.name}: systems down`, text: 'Past its strain threshold' })
  return out
}

// How badly off a small craft or escort is: 0 is still going.
const STATES = ['', 'systems down', 'disabled', 'destroyed']
const state = (c: Craft) => (c.destroyed ? 3 : c.hullThreshold <= 0 ? 0 : c.hullTrauma > hullLimit(c) ? 2 : c.systemStrain > strainLimit(c) ? 1 : 0)
export function craftNews(was: Record<string, Craft>, now: Record<string, Craft>): News[] {
  return Object.keys(now).filter((id) => was[id] && placeOf(was[id]) === 'formation' && state(now[id]) > state(was[id]))
    .map((id) => ({ title: `${now[id].name} ${STATES[state(now[id])]}`, text: now[id].type }))
}
