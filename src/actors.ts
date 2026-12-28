import { useEffect, useState } from 'react'
import type { Bio } from './model'
import { fromKey } from './rules/encounter'
import type { Npc } from './rules/npc'

// Everyone one player can bring to a fight: their characters, and NPCs lent to them.
export interface Actor { key: string; id: string; npc: boolean; name: string }
export const actorsOf = (sheets: Record<string, unknown>, bios: Record<string, Bio>, lent: Record<string, Npc>): Actor[] => [
  ...Object.keys(sheets).map((id) => ({ key: `character:${id}`, id, npc: false, name: bios[id]?.name ?? 'Character' })), ...Object.entries(lent).map(([id, n]) => ({ key: `npc:${id}`, id, npc: true, name: n.name }))]

// Those left out of this fight. Only this browser needs to know, to stop asking for their roll.
const BENCH = 'left-out', BENCHED = 'left-out-changed'
const readBench = (fight: string): string[] => { try { const b = JSON.parse(localStorage.getItem(BENCH) ?? '{}'); return b.fight === fight && Array.isArray(b.keys) ? b.keys : [] } catch { return [] } }
export function useBench(fight: string): [string[], (key: string, out: boolean) => void] {
  const [keys, setKeys] = useState(() => readBench(fight))
  useEffect(() => { const read = () => setKeys(readBench(fight)); read(); addEventListener(BENCHED, read); return () => removeEventListener(BENCHED, read) }, [fight])
  return [keys, (key, out) => {
    try { localStorage.setItem(BENCH, JSON.stringify({ fight, keys: [...readBench(fight).filter((k) => k !== key), ...(out ? [key] : [])] })) } catch { /* no storage: they stay listed */ }
    dispatchEvent(new Event(BENCHED))
  }]
}

// The NPC a turn belongs to, if it is one.
export const npcId = (key: string | undefined) => { const p = fromKey(key); return p?.kind === 'npc' ? p.id : undefined }
