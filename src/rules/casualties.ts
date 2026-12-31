import type { CrewMember, ZoneId } from '../model'

// Casualties come only from on-duty crew in the zone hit (decision 3). The console suggests,
// the GM confirms. `currentZone` lets mobile teams be hit where they are, not where they live.
export function suggestCasualties(
  crew: CrewMember[],
  zone: ZoneId,
  count: number,
  currentZone: (c: CrewMember) => ZoneId = (c) => c.zone,
  random: () => number = Math.random,
): CrewMember[] {
  const pool = crew.filter((c) => c.dutyStatus === 'ACTIVE / ON DUTY' && currentZone(c) === zone)
  const shuffled = [...pool]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled.slice(0, Math.max(0, count))
}

// What the roll list says when someone's status changes, or nothing if it isn't news.
export function casualtyNews(c: Pick<CrewMember, 'role'>, status: string): string {
  const what = status === 'WOUNDED' ? 'wounded' : status === 'KIA' ? 'killed in action' : ''
  return what && c.role ? `${what} · ${c.role}`.slice(0, 200) : what
}
