import type { Bio } from '../model'
import type { Sheet } from './character'
import type { SecretObligation } from './obligation'

// A character taken out of the party: all it needs to come back just as it was.
export interface Removed { id: string; at: number; bio: Bio; sheet: Sheet; secrets: SecretObligation[] }

export const archived = (id: string, bio: Bio, sheet: Sheet, secret: SecretObligation[], at: number): { record: Removed; secret: SecretObligation[] } => ({
  record: { id, at, bio, sheet, secrets: secret.filter((o) => o.character === id) },
  secret: secret.filter((o) => o.character !== id),
})

// This session's obligation roll and any poison waiting on a roll belong to the moment they left.
export const restored = (r: Removed, id: string) => ({
  bio: r.bio, sheet: { ...r.sheet, obligationNow: null, toxins: [] } as Sheet, secrets: r.secrets.map((o) => ({ ...o, character: id })),
})
