// A scene is a name and who's in it. The GM's record holds every scene, including those still to
// come and anyone hiding. Players get a second record made from it, with only what they may see.
export interface Place { name: string; hidden?: true } // `name` is what players call an NPC, and empty for a character
export interface Scene { name: string; order: number; live: boolean; cast: Record<string, Place>; ships?: Record<string, Ready> } // by `character:<id>` or `npc:<id>`
// An enemy ship waiting for a battle here: its entry in the GM's list, and what players will call it.
export interface Ready { ship: string; name: string }
export interface Scenes { on: string; list: Record<string, Scene> } // `on` has the table's attention
export const NO_SCENES: Scenes = { on: '', list: {} }

export interface LiveScene { name: string; order: number; cast: Record<string, string> }
// `seen` is every NPC in view anywhere, with the name players know them by.
export interface Live { on: string; list: Record<string, LiveScene>; seen: Record<string, string> }
export const NOT_LIVE: Live = { on: '', list: {}, seen: {} }

const npcOf = (key: string) => (key.startsWith('npc:') ? key.slice(4) : '')
const without = <T>(from: Record<string, T>, ...keys: string[]) => Object.fromEntries(Object.entries(from).filter(([k]) => !keys.includes(k)))
const change = (s: Scenes, id: string, to: Partial<Scene>): Scenes => ({ ...s, list: { ...s.list, [id]: { ...s.list[id], ...to } } })

// The only way anything reaches players. Scenes not in play and hidden people never get through.
export function publicView(s: Scenes): Live {
  const out: Live = { on: s.list[s.on]?.live ? s.on : '', list: {}, seen: {} }
  for (const [id, x] of Object.entries(s.list)) {
    if (!x.live) continue
    const cast = Object.entries(x.cast).filter(([, p]) => !p.hidden)
    out.list[id] = { name: x.name, order: x.order, cast: Object.fromEntries(cast.map(([k, p]) => [k, p.name])) }
    for (const [k, p] of cast) if (npcOf(k)) out.seen[npcOf(k)] = p.name
  }
  return out
}
// NPCs hiding in a scene that's in play.
export const lurking = (s: Scenes) => Object.values(s.list).filter((x) => x.live).flatMap((x) => Object.entries(x.cast).filter(([, p]) => p.hidden).map(([k]) => npcOf(k)))

export const inOrder = <T extends { order: number; name: string }>(list: Record<string, T>) => Object.entries(list).sort(([, a], [, b]) => a.order - b.order || a.name.localeCompare(b.name))
// Which scene in play someone is in. The GM's record also finds those hiding.
export const sceneOf = (list: Record<string, { cast: Record<string, unknown>; live?: boolean }>, key: string) => Object.keys(list).find((id) => list[id].live !== false && key in list[id].cast)

// Nobody can be in two scenes in play at once, so joining one leaves the other.
export function put(s: Scenes, id: string, key: string, place: Place | null): Scenes {
  const list = Object.fromEntries(Object.entries(s.list).map(([x, scene]) => [x, x === id ? { ...scene, cast: place ? { ...scene.cast, [key]: place } : without(scene.cast, key) }
    : place && scene.live && s.list[id].live ? { ...scene, cast: without(scene.cast, key) } : scene]))
  return { ...s, list }
}
// Gives a scene the table's attention. The first time, its people leave whatever scene they were
// in, except those busy in a fight there.
export function goLive(s: Scenes, id: string, busy: string[] = []): Scenes {
  if (s.list[id].live) return { ...s, on: id }
  const stay = Object.keys(s.list[id].cast).filter((k) => busy.includes(k))
  let next = change(s, id, { live: true, cast: without(s.list[id].cast, ...stay) })
  for (const [k, p] of Object.entries(next.list[id].cast)) next = put(next, id, k, p)
  return { ...next, on: id }
}
export const finish = (s: Scenes, id: string): Scenes => ({ ...change(s, id, { live: false }), on: s.on === id ? '' : s.on })
export const rename = (s: Scenes, id: string, name: string) => change(s, id, { name })
export const add = (s: Scenes, id: string, name: string, characters: string[]): Scenes => ({ ...s, list: { ...s.list, [id]: {
  name, live: false, order: Math.max(0, ...Object.values(s.list).map((x) => x.order)) + 1, cast: Object.fromEntries(characters.map((c) => [`character:${c}`, { name: '' }])),
} } })
export const drop = (s: Scenes, id: string): Scenes => ({ on: s.on === id ? '' : s.on, list: without(s.list, id) })
export const readyShip = (s: Scenes, id: string, key: string, r: Ready | null): Scenes => change(s, id, { ships: r ? { ...s.list[id].ships, [key]: r } : without(s.list[id].ships ?? {}, key) })
// Swaps a scene with the one before it.
export function earlier(s: Scenes, id: string): Scenes {
  const ids = inOrder(s.list).map(([x]) => x), i = ids.indexOf(id)
  if (i < 1) return s
  ids.splice(i - 1, 2, id, ids[i - 1])
  return { ...s, list: Object.fromEntries(ids.map((x, n) => [x, { ...s.list[x], order: n + 1 }])) }
}
// Takes out anyone whose character or statblock is gone. Null when there's nobody to take out.
export function prune(s: Scenes, exists: (key: string) => boolean): Scenes | null {
  const gone = Object.values(s.list).some((x) => Object.keys(x.cast).some((k) => !exists(k)))
  return gone ? { ...s, list: Object.fromEntries(Object.entries(s.list).map(([id, x]) => [id, { ...x, cast: Object.fromEntries(Object.entries(x.cast).filter(([k]) => exists(k))) }])) } : null
}

// A fight's ID starts with its scene's, so anything that names the fight also finds the scene.
export const fightId = (scene: string, n: string) => `${scene}.${n}`
export const sceneIn = (fight: string) => fight.split('.')[0]
