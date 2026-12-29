import { describe, expect, it } from 'vitest'
import type { Injury } from './crits'
import { type CheckRoll, CLOCK, giveCheck, giveDose, giveForce, type Healer, isDroid, kitFrom, npcIsDroid, options, type Patient, putBack, ranksIn, takeBackCare, TALENTS, type Treated, useOne, canRecover, slept } from './medicine'

const clock = { day: 10, scene: 4 }
const patient = (over: Partial<Patient> = {}): Patient => ({ droid: false, wounds: 6, limit: 12, strain: 5, crits: [], care: {}, ...over })
const healer = (over: Partial<Healer> = {}): Healer => ({ self: false, kit: 'basic', steady: false, surgeon: 0, physician: 0, stim: 0, ...over })
const roll = (success: number, advantage = 0): CheckRoll => ({ success, advantage, triumph: 0, despair: 0 })
const cut: Injury = { name: 'Cut', effect: '', severity: 2, roll: 50 }
const hard = (p: Partial<Patient>, h: Partial<Healer> = {}) => options(patient(p), healer(h), clock)[0].difficulty
const did = (x: Treated | string) => { if (typeof x === 'string') throw new Error(x); return x }

describe('check difficulty', () => {
  it('follows how hurt the patient is', () => {
    expect([hard({ wounds: 6 }), hard({ wounds: 7 }), hard({ wounds: 12 }), hard({ wounds: 13 })]).toEqual([1, 2, 2, 3])
  })
  it('is harder without equipment and on yourself, less so for droids', () => {
    expect([hard({}, { kit: 'none' }), hard({}, { self: true }), hard({ droid: true }, { self: true })]).toEqual([2, 3, 2])
  })
  it('drops by one for Master Doctor, never below Easy', () => {
    expect([hard({ wounds: 13 }, { steady: true }), hard({}, { steady: true })]).toEqual([2, 1])
  })
  it('uses the severity of an injury, and leaves out healed ones', () => {
    const list = options(patient({ crits: [{ ...cut, healed: true }, cut, { name: 'Odd', effect: '' }] }), healer(), clock)
    expect(list.map((o) => [o.id, o.difficulty, !!o.no])).toEqual([['wounds', 1, false], ['crit:1', 2, false], ['crit:2', 0, true]])
  })
})

describe('checks', () => {
  it('heal a wound for each success and a strain for each advantage, with talents and kit', () => {
    expect(did(giveCheck(patient(), healer({ surgeon: 1, physician: 1, kit: 'full' }), 'wounds', roll(2, 1), clock)).body).toMatchObject({ wounds: 3, strain: 2, care: { scene: 4 } })
  })
  it('never heal more than there is, and heal nothing on a failure', () => {
    expect(did(giveCheck(patient({ wounds: 1, strain: 0 }), healer(), 'wounds', roll(4, 4), clock)).change).toMatchObject({ wounds: 1, strain: 0 })
    expect(did(giveCheck(patient(), healer({ surgeon: 2, kit: 'full' }), 'wounds', roll(0, 3), clock)).change).toMatchObject({ wounds: 0, strain: 0 })
  })
  it('for wounds come once per encounter, even after a failure', () => {
    const after = did(giveCheck(patient(), healer(), 'wounds', roll(-1), clock)).body
    expect(giveCheck(patient(after), healer(), 'wounds', roll(3), clock)).toContain('this encounter')
    expect(typeof giveCheck(patient(after), healer(), 'wounds', roll(3), { ...clock, scene: 5 })).toBe('object')
  })
  it('can be repeated after an undo, even before the calendar first moves', () => {
    const t = did(giveCheck(patient(), healer(), 'wounds', roll(1), CLOCK))
    expect(options(patient(t.body), healer(), CLOCK)[0].no).toBeTruthy()
    expect(options(patient(takeBackCare(t.body, t.change)), healer(), CLOCK)[0].no).toBeUndefined()
  })
  it('for an injury come once a week', () => {
    const after = did(giveCheck(patient({ crits: [cut] }), healer(), 'crit:0', roll(0), clock)).body
    expect(options(patient(after), healer(), { ...clock, day: 16 })[1].no).toContain('1 day')
    expect(options(patient(after), healer(), { ...clock, day: 17 })[1].no).toBeUndefined()
    expect(did(giveCheck(patient(after), healer(), 'crit:0', roll(1), { ...clock, day: 17 })).body.crits).toEqual([])
  })
})

describe('stimpacks and patches', () => {
  it('heal 5, 4, 3, 2, 1, then nothing until the next day', () => {
    let p = patient({ wounds: 30, limit: 40 })
    const healed = [1, 2, 3, 4, 5].map(() => { const t = did(giveDose(p, { stim: 0 }, 'stimpack', clock)); p = { ...p, ...t.body }; return t.change.wounds })
    expect(healed).toEqual([5, 4, 3, 2, 1])
    expect(giveDose(p, { stim: 2 }, 'stimpack', clock)).toContain('Already had 5')
    expect(did(giveDose(p, { stim: 1 }, 'stimpack', { ...clock, day: 11 })).change.wounds).toBe(6)
  })
  it('patches always heal 3, up to five a day', () => {
    const p = patient({ droid: true, wounds: 9, care: { day: 10, patches: 4 } })
    expect(did(giveDose(p, { stim: 3 }, 'patch', clock)).change.wounds).toBe(3)
    expect(typeof giveDose({ ...p, care: { day: 10, patches: 5 } }, { stim: 0 }, 'patch', clock)).toBe('string')
  })
  it('only work on the right kind of patient', () => {
    expect(giveDose(patient({ droid: true }), { stim: 0 }, 'stimpack', clock)).toContain('droids')
    expect(giveDose(patient(), { stim: 0 }, 'patch', clock)).toContain('only work on droids')
  })
})

describe('taking a treatment back', () => {
  const undone = (t: Treated) => takeBackCare(t.body, t.change)
  it('puts back wounds, strain, doses and the used-up check', () => {
    const p = patient({ care: { day: 10, stims: 1, scene: 2 } })
    expect(undone(did(giveCheck(p, healer(), 'wounds', roll(2, 1), clock)))).toMatchObject({ wounds: 6, strain: 5, care: { scene: 2 } })
    expect(undone(did(giveDose(p, { stim: 0 }, 'stimpack', clock)))).toMatchObject({ wounds: 6, care: { stims: 1 } })
  })
  it('puts back an injury, healed, permanent or only tried', () => {
    for (const [c, s] of [[cut, 1], [cut, -1], [{ ...cut, lasting: true }, 1]] as const) {
      const p = patient({ crits: [c] })
      expect(undone(did(giveCheck(p, healer(), 'crit:0', roll(s), clock))).crits).toEqual([c])
    }
  })
})

describe('who and what', () => {
  it('knows droids and medical kits', () => {
    expect([isDroid('Droid'), isDroid('Human')]).toEqual([true, false])
    expect(npcIsDroid({ name: 'Unit 5', talents: [{ name: 'Droid', text: '' }] })).toBe(true)
    expect([kitFrom([{ name: 'Medpac' }]), kitFrom([{ name: 'Emergency Medpac' }]), kitFrom([])]).toEqual(['full', 'basic', 'none'])
  })
  it('reads talent ranks from a statblock', () => {
    expect([ranksIn([{ name: 'Surgeon 2' }], TALENTS.surgeon), ranksIn([{ name: 'Surgeon', text: 'Rank 1. Heals more.' }], TALENTS.surgeon), ranksIn([{ name: 'Surgeon’s Aid' }], TALENTS.surgeon)]).toEqual([2, 1, 0])
  })
  it('uses up one item and can put it back', () => {
    const g = { name: 'Stimpack', quantity: 1, encumbrance: 0, note: '', worn: false, soak: 0, defense: 0 }
    expect(useOne([g], /^stimpack/i)).toEqual([])
    expect(useOne([], /^stimpack/i)).toBeNull()
    expect(putBack([], g)).toEqual([g])
    expect(putBack([g], g)[0].quantity).toBe(2)
    expect(putBack([g], g, 2)[0].quantity).toBe(3)
    expect(putBack([], g, 2)[0].quantity).toBe(2)
  })
})

describe('resting', () => {
  it('lets each character recover once after an encounter, until the next scene', () => {
    const clock = { day: 1, scene: 4, rest: 4 }
    expect([canRecover(clock, undefined), canRecover(clock, 3), canRecover(clock, 4), canRecover({ ...clock, scene: 5 }, 3), canRecover({ day: 1, scene: 0 }, undefined)]).toEqual([true, true, false, false, false])
  })
  it('heals a wound a night and clears strain', () => expect([slept({ wounds: 5 }, 1), slept({ wounds: 5 }, 7)]).toEqual([{ wounds: 4, strain: 0 }, { wounds: 0, strain: 0 }]))
})

describe('healing with the Force', () => {
  it('shares the daily limit with stimpacks', () => {
    const t = did(giveForce(patient({ care: { day: 10, stims: 3 } }), { wounds: 4, strain: true }, clock))
    expect([t.body.wounds, t.body.strain, t.body.care.stims]).toEqual([2, 1, 4])
    expect(takeBackCare(t.body, t.change)).toMatchObject({ wounds: 6, strain: 5, care: { stims: 3 } })
    expect(did(giveForce(patient(), { wounds: 9, strain: false }, clock)).change).toEqual({ wounds: 6, strain: 0, dose: 'stims' })
    expect(giveForce(patient({ care: { day: 10, stims: 5 } }), { wounds: 4, strain: true }, clock)).toContain('already had 5')
    expect(giveForce(patient({ droid: true }), { wounds: 4, strain: true }, clock)).toContain('droid')
  })
})
