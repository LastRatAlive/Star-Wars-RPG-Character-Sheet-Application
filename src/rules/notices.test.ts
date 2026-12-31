import { describe, expect, it } from 'vitest'
import type { Craft, CrewMember, Ship } from '../model'
import { craftNews, crewNews, shipNews } from './notices'

const crew = (...status: string[]) => Object.fromEntries(status.map((dutyStatus, i) => [`c${i}`, { name: `N${i}`, role: 'Gunner', dutyStatus } as CrewMember]))
const ON = 'ACTIVE / ON DUTY'
const titles = (l: { title: string }[]) => l.map((n) => n.title)

describe('news of the crew', () => {
  it('is only of the newly wounded and killed', () => {
    expect(crewNews(crew(ON, ON, 'WOUNDED', 'KIA', 'WOUNDED', ON), crew('WOUNDED', 'KIA', 'WOUNDED', 'KIA', ON, 'SWAPPED'))).toEqual([{ title: 'N1 killed in action', text: 'Gunner' }, { title: 'N0 wounded', text: 'Gunner' }])
    expect(crewNews({}, crew('KIA'))).toEqual([]) // someone just added
  })
  it('comes together when many are hurt at once', () => {
    expect(crewNews(crew(ON, ON, ON, ON), crew('WOUNDED', 'WOUNDED', 'WOUNDED', 'WOUNDED'))).toEqual([{ title: '4 crew wounded', text: 'N0, N1, N2, N3' }])
  })
})

describe('news of the ship', () => {
  const sys = (name: string, online = true) => ({ name, online, offlineEffect: `${name} effect` })
  const ship = (integrity: number, a: boolean, b: boolean, more = {}) => ({ name: 'Ship', systemStrain: 0, strainThreshold: 10, crits: [], weapons: { w: { name: 'Gun', online: true } }, zones: { core: { name: 'Core', integrity, systems: { a: sys('A', a), b: sys('B', b) } } }, ...more }) as unknown as Ship
  it('names each system that goes down, and not those coming back', () => {
    expect(shipNews(ship(5, true, false), ship(5, false, true))).toEqual([{ title: 'A offline', text: 'A effect' }])
    expect(shipNews(ship(5, true, true), ship(3, true, true))).toEqual([])
  })
  it('puts a knocked out section and its systems together', () => {
    expect(shipNews(ship(2, true, true), ship(0, false, false))).toEqual([{ title: 'Core knocked out', text: 'Offline: A, B' }])
  })
  it('covers weapons and too much strain', () => {
    expect(titles(shipNews(ship(5, true, true), ship(5, true, true, { systemStrain: 11, weapons: { w: { name: 'Gun', online: false } } })))).toEqual(['Gun offline', 'Ship: systems down'])
  })
})

describe('news of ships in formation', () => {
  const craft = (more: Partial<Craft>) => ({ x: { name: 'Alpha', type: 'Fighter', hullTrauma: 0, hullThreshold: 5, systemStrain: 0, strainThreshold: 5, destroyed: false, place: 'formation', launched: true, crits: [], ...more } as Craft })
  it('comes each time one gets worse', () => {
    const down = craft({ systemStrain: 6 }), out = craft({ systemStrain: 6, hullTrauma: 6 }), gone = craft({ hullTrauma: 6, destroyed: true })
    expect([craftNews(craft({}), craft({ hullTrauma: 5 })), craftNews(craft({}), down), craftNews(down, out), craftNews(out, gone), craftNews(gone, craft({}))].map(titles)).toEqual([[], ['Alpha systems down'], ['Alpha disabled'], ['Alpha destroyed'], []])
  })
  it('leaves out ships that are elsewhere, or not worked out yet', () => {
    expect(craftNews(craft({ place: 'hangar' }), craft({ place: 'hangar', destroyed: true }))).toEqual([])
    expect(craftNews(craft({ hullThreshold: 0 }), craft({ hullThreshold: 0, hullTrauma: 3 }))).toEqual([])
  })
})
