import type { Bio } from './model'
import { fromKey } from './rules/encounter'
import type { Npc } from './rules/npc'

// Everyone one player can bring to a fight: their characters, and NPCs lent to them.
export interface Actor { key: string; id: string; npc: boolean; name: string }
export const actorsOf = (sheets: Record<string, unknown>, bios: Record<string, Bio>, lent: Record<string, Npc>): Actor[] => [
  ...Object.keys(sheets).map((id) => ({ key: `character:${id}`, id, npc: false, name: bios[id]?.name ?? 'Character' })), ...Object.entries(lent).map(([id, n]) => ({ key: `npc:${id}`, id, npc: true, name: n.name }))]

// The NPC a turn belongs to, if it is one.
export const npcId = (key: string | undefined) => { const p = fromKey(key); return p?.kind === 'npc' ? p.id : undefined }
