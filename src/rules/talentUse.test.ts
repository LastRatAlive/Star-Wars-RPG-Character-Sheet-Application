import { describe, expect, it } from 'vitest'
import { hitPc, lessStrain } from './encounter'
import { canPress, type Ranked, talentUses } from './talentUse'

// Made-up talents worded the way the campaign's data words them.
const skills = Object.fromEntries([['LEAD', 'Leadership', 'PR'], ['PILOTPL', 'Piloting (Planetary)', 'AG'], ['PILOTSP', 'Piloting (Space)', 'AG'], ['LTSABER', 'Lightsaber', 'BR'], ['CHARM', 'Charm', 'PR'], ['NEG', 'Negotiation', 'PR']].map(([k, name, char]) => [k, { name, char, group: 'General' }])) as Parameters<typeof talentUses>[2]
const who = { chars: { BR: 2, AG: 3, INT: 2, CUN: 4, WIL: 2, PR: 3 }, skills: { LEAD: 3 } }
const T = (key: string, type: string, text: string, ranks = 1): Ranked => ({ cell: { key, name: key, type, text }, ranks })
const use = (...list: Ranked[]) => talentUses(list, who, skills)
const D = '[Difficulty]'

describe('talents a player chooses to use', () => {
  it('reads the check', () => {
    expect(use(T('A', 'Action', `Make an Average (${D} ${D}) Leadership check. Each [Success] helps.`))[0]).toMatchObject({ when: 'action', check: { skills: ['LEAD'], difficulty: 2, force: false } })
    expect(use(T('A', 'Action', `Make a Hard (${D} ${D} ${D}) Charm or Negotiation check.`))[0].check?.skills).toEqual(['CHARM', 'NEG'])
    expect(use(T('A', 'Action', `Make a Hard (${D} ${D} ${D}) Piloting check.`))[0].check?.skills).toEqual(['PILOTPL', 'PILOTSP'])
    expect(use(T('A', 'Action', `Make an Average (${D} ${D}) Lightsaber (Presence) check, adding [Force].`))[0].check).toMatchObject({ char: 'PR', force: true })
    expect(use(T('A', 'Incidental', `Change it to any Easy (${D}) Critical Injury result.`))[0].check).toBeUndefined()
  })
  it('reads the strain, but not strain others suffer', () => {
    const strain = (text: string, ranks = 1) => use(T('A', 'Incidental', text, ranks))[0].strain
    expect(strain('May suffer 2 strain to do it.')).toEqual({ least: 2, most: 2 })
    expect(strain('May suffer one strain to do it.')).toEqual({ least: 1, most: 1 })
    expect(strain('Suffer a number of strain no greater than ranks of A.', 3)).toEqual({ least: 1, most: 3 })
    expect(strain('Suffer strain no greater than ranks in Cunning.')).toEqual({ least: 1, most: 4 })
    expect(strain('May suffer a number of strain up to their ranks in Leadership.')).toEqual({ least: 1, most: 3 })
    expect(strain('Each [Success] causes one enemy to suffer 1 strain.')).toBeUndefined()
    expect(strain('The target suffers 4 strain.')).toBeUndefined()
    expect(strain('Suffer 1 strain every round it lasts.')).toBeUndefined()
  })
  it('applies improved versions', () => {
    const base = T('A', 'Action', `Make a Hard (${D} ${D} ${D}) Leadership check.`)
    expect(use(base, T('AIMP', 'Maneuver', `The difficulty of A is reduced to Average (${D} ${D}).`))[0].check?.difficulty).toBe(2)
    const [first, better] = use(base, T('AIMP', 'Action', `Suffer 1 strain to attempt A as a maneuver and decrease its difficulty to Average (${D} ${D}).`))
    expect(first.check?.difficulty).toBe(3)
    expect(better).toMatchObject({ when: 'maneuver', check: { skills: ['LEAD'], difficulty: 2 }, strain: { least: 1 } })
  })
  it('only offers a button when there is something to do', () => {
    const [quick, move, passive] = use(T('Q', 'Incidental', 'Once per round, draw as an incidental.'), T('M', 'Maneuver', 'Guard an ally.'), T('P', 'Passive', 'Always on.'))
    expect([canPress(quick, true), canPress(move, true), canPress(move, false), passive]).toEqual([false, true, false, undefined])
    expect(quick.limit).toBe('once per round')
  })
  it('lets Resolve stop forced strain, but not the last point', () => {
    expect([lessStrain(5, 2), lessStrain(2, 2), lessStrain(1, 3), lessStrain(0, 2), lessStrain(4, 0)]).toEqual([3, 1, 1, 0, 4])
    const stun = { encounter: '', by: '', player: '', attacker: '', weapon: '', kind: 'pc' as const, target: '', damage: 8, pierce: 0, stun: true, crit: null }
    const o = hitPc({ wounds: 0, strain: 1, crits: [] }, stun, 3, 0, null, 2)
    expect([o.body.strain, o.change.strain]).toEqual([4, 3])
    expect(hitPc({ wounds: 0, strain: 1, crits: [] }, { ...stun, stun: false }, 3, 0, null, 2).body).toMatchObject({ wounds: 5, strain: 1 })
  })
})
