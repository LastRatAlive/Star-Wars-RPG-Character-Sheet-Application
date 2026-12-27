// The database doesn't keep the order of named entries inside a record, so a list made from them
// can come back shuffled after any change. Sorting by name keeps it steady on screen.
export const byName = <T extends { name: string }>(entries: Record<string, T>): [string, T][] =>
  Object.entries(entries).sort(([a, x], [b, y]) => x.name.localeCompare(y.name) || a.localeCompare(b))
