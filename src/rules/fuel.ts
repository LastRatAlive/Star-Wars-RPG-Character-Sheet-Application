// Each hyperspace jump uses 5% hypermatter fuel.
export const FUEL_PER_JUMP = 5

export function jump(fuelPercent: number) {
  if (fuelPercent < FUEL_PER_JUMP) return { fuel: fuelPercent, ok: false }
  return { fuel: fuelPercent - FUEL_PER_JUMP, ok: true }
}
