import type { Clock } from './medicine'

// Talents that work once a session or once an encounter. Each is saved with the session or scene
// it was used in, so ending that clears it without anyone having to.
export type Often = 'session' | 'encounter'
const mark = (often: Often, c: Clock) => (often === 'session' ? `s${c.session ?? 0}` : `e${c.scene + (c.over ?? 0)}`) // starting or ending a scene moves this on
const current = (m: string, c: Clock) => m === mark('session', c) || m === mark('encounter', c)

export const usedNow = (saved: Record<string, string> | undefined, c: Clock) => Object.keys(saved ?? {}).filter((k) => current(saved![k], c))
// Checks one off or clears it, dropping any that have already come back.
export const setUsed = (saved: Record<string, string> | undefined, c: Clock, key: string, often: Often, on: boolean): Record<string, string> => ({
  ...Object.fromEntries(Object.entries(saved ?? {}).filter(([k, m]) => k !== key && current(m, c))), ...(on && { [key]: mark(often, c) }),
})
