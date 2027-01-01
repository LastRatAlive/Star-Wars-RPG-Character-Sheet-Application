import { createContext, useContext, useMemo } from 'react'
import { at } from './campaign'
import { useCollection, useDoc } from './data'
import type { Bio } from './model'
import { type Encounter, fromKey } from './rules/encounter'
import type { Npc } from './rules/npc'
import { type Live, lurking, NO_SCENES, NOT_LIVE, type Scenes, sceneOf } from './rules/scenes'

export interface SceneInfo {
  live: Live
  all: Scenes | null // the GM's record, for the GM only
  fights: Record<string, Encounter> // by scene
  lurking: string[] // NPCs hiding in a scene in play, for the GM only
  sceneOf: (key: string) => string | undefined // the scene in play that someone is in
  named: (who: string) => string | undefined // the same, for a name used in rolls
}
export const ScenesContext = createContext<SceneInfo>({ live: NOT_LIVE, all: null, fights: {}, lurking: [], sceneOf: () => undefined, named: () => undefined })
export const useScenes = () => useContext(ScenesContext)

// `ready` is false until everything has loaded, so nothing is told that a fight has ended.
export function useSceneInfo(isGM: boolean, ok: boolean, bios: Record<string, Bio> | undefined, npcs: Record<string, Npc> | undefined): SceneInfo & { ready: boolean } {
  const saved = useDoc<Live>(at('scenes/live'), ok), mine = useDoc<Scenes>(at('gm/scenes'), ok && isGM), combat = useCollection<Encounter>(at('combat'), ok)
  return useMemo(() => {
    const live = saved ?? NOT_LIVE, all = isGM ? mine ?? NO_SCENES : null, cast = all?.list ?? live.list
    // A fight counts only while its scene is in play. The ship's own fight is kept beside these.
    const fights = Object.fromEntries(Object.entries(combat ?? {}).filter(([id]) => id in live.list))
    const find = (key: string) => sceneOf(cast, key)
    const named = (who: string) => {
      for (const id of Object.keys(live.list)) for (const key of Object.keys(cast[id]?.cast ?? {})) {
        const p = fromKey(key)
        if (p && (p.kind === 'character' ? bios?.[p.id]?.name === who : live.seen[p.id] === who || npcs?.[p.id]?.name === who)) return id
      }
    }
    return { live, all, fights, lurking: all ? lurking(all) : [], sceneOf: find, named, ready: saved !== undefined && combat !== undefined && (!isGM || mine !== undefined) }
  }, [saved, mine, combat, isGM, bios, npcs])
}
