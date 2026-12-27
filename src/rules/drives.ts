// What pushes a character along: obligation and duty have a value, motivation doesn't.
export type DriveKind = 'obligation' | 'duty' | 'motivation'
export interface Drive { kind: DriveKind; name: string; value: number; note: string }

export const DRIVE_KINDS: Record<DriveKind, { label: string; plural: string; valued: boolean }> = {
  obligation: { label: 'obligation', plural: 'Obligation', valued: true },
  duty: { label: 'duty', plural: 'Duty', valued: true },
  motivation: { label: 'motivation', plural: 'Motivation', valued: false },
}

export const total = (drives: Drive[] | undefined, kind: DriveKind) =>
  (drives ?? []).reduce((sum, d) => sum + (d.kind === kind ? d.value : 0), 0)

// Tidies what was typed: whole values from 0 up, and none at all on a motivation.
export function clean(d: Drive): Drive {
  const value = DRIVE_KINDS[d.kind].valued && Number.isFinite(d.value) ? Math.max(0, Math.round(d.value)) : 0
  return { kind: d.kind, name: d.name.trim(), value, note: d.note.trim() }
}
