import type { CareerInfo } from './character'

export const OWN = 'own', UNIVERSAL = 'universal'
type Careers = Record<string, CareerInfo>

export const careersWith = (careers: Careers, spec: string) =>
  Object.values(careers).filter((c) => c.specs.includes(spec)).map((c) => c.name).sort()

// Specializations matching a search, by name. The group is the character's own career, universal
// ones, one career's key, or '' for all of them.
export function findSpecs(index: Record<string, { name: string; universal: boolean }>, careers: Careers, career: string, q: string, group: string) {
  const words = q.trim().toLowerCase()
  const inGroup = (k: string) => !group || (group === UNIVERSAL ? index[k].universal : !!careers[group === OWN ? career : group]?.specs.includes(k))
  return Object.keys(index).filter((k) => inGroup(k) && index[k].name.toLowerCase().includes(words))
    .sort((a, b) => index[a].name.localeCompare(index[b].name) || a.localeCompare(b))
}
