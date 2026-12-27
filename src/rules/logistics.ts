// Cargo and fuel rules. Cargo without a number yet (TBD on the sheet) isn't counted.
export interface CargoItem {
  name: string
  category: string
  bay: string
  quantity: number | null
  encumbrance: number | null
  origin: string
  note: string
}

export function cargoUsed(items: CargoItem[]) {
  return items.reduce((sum, c) => sum + (typeof c.encumbrance === 'number' ? c.encumbrance : 0), 0)
}

export function uncounted(items: CargoItem[]) {
  return items.filter((c) => typeof c.encumbrance !== 'number').length
}

export function jumpsLeft(fuel: number, perJump: number) {
  return perJump > 0 ? Math.floor(fuel / perJump) : 0
}

// Downtime thread progress: boxes filled can't go below 0 or past the boxes needed.
// A thread with every box filled is ready for the GM to resolve.
export function fillBoxes(filled: number, needed: number, delta: number) {
  const next = Math.min(needed, Math.max(0, filled + delta))
  return { filled: next, complete: next >= needed }
}
