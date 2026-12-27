import { describe, expect, it } from 'vitest'
import { applyRequest, type GameData, preview, type Sheet, type TalentCell } from './character'
import { careerSignatures, signaturePrice, upgradePrice } from './signature'

const cell = (i: number, links: TalentCell['links'] = []): TalentCell => ({ key: `K${i}`, name: `T${i}`, ranked: false, type: '', text: '', cost: i < 4 ? 10 : 15, effects: {}, links })
const tree = (name: string) => ({ name, universal: false, skills: [], cells: Array.from({ length: 20 }, (_, i) => cell(i)) })
const sig = (name: string, needs: number[]) => ({ name, careers: ['A'], cost: 30, text: '', short: '', needs, base: [1], cells: [cell(0, ['right']), cell(1, ['up', 'down']), ...[2, 3, 4, 5, 6, 7].map((i) => cell(i))] })
const data: GameData = {
  skills: {}, careers: { A: { name: 'A', skills: [], specs: ['S1', 'S2'] }, B: { name: 'B', skills: [], specs: ['S3'] } },
  specs: { S1: tree('One'), S2: tree('Two'), S3: tree('Three') }, signatures: { X: sig('Zed', [1, 2]), Y: sig('Why', [0, 3]) },
}
const sheet = { xpAvailable: 100, career: 'A', specs: [{ key: 'S1', bought: [17, 18] }, { key: 'S2', bought: [16, 17] }, { key: 'S3', bought: [16, 17, 18, 19] }], requests: [], chars: {}, skills: {} } as unknown as Sheet
const why = (p: { ok: boolean; why?: string }) => p.why

describe('signature abilities', () => {
  it('lists the ones for a career', () => {
    expect(careerSignatures('A', data).map(([k]) => k)).toEqual(['Y', 'X'])
    expect(careerSignatures('B', data)).toEqual([])
    expect(careerSignatures('A', { ...data, signatures: undefined })).toEqual([])
  })
  it('needs the matching bottom-row talents in a tree from the same career', () => {
    expect(signaturePrice(sheet, 'X', 'S1', data)).toEqual({ ok: true, cost: 30 })
    expect(why(signaturePrice(sheet, 'X', 'S2', data))).toBe('Buy T18 in the bottom row of Two first')
    expect(why(signaturePrice(sheet, 'Y', 'S1', data))).toBe('Buy T16 and T19 in the bottom row of One first')
    expect(why(signaturePrice(sheet, 'X', 'S3', data))).toMatch(/own career/)
    expect(why(signaturePrice({ ...sheet, career: 'B' }, 'X', 'S3', data))).toMatch(/another career/)
  })
  it('allows one per tree, and each ability once', () => {
    const full = { ...sheet, specs: [{ key: 'S1', bought: [16, 17, 18, 19] }, { key: 'S2', bought: [16, 17, 18, 19] }], signatures: [{ key: 'X', spec: 'S1', bought: [] }] }
    expect(why(signaturePrice(full, 'Y', 'S1', data))).toBe('One already has a signature ability')
    expect(why(signaturePrice(full, 'X', 'S2', data))).toBe('Already have this one')
    expect(signaturePrice(full, 'Y', 'S2', data).ok).toBe(true)
  })
  it('buys upgrades along the lines, starting from the ability', () => {
    expect(why(upgradePrice(sheet, 'X', 1, data))).toMatch(/ability first/)
    const one = applyRequest(sheet, { id: 'a', kind: 'signature', ability: 'X', spec: 'S1' }, data)
    expect([one.cost, one.sheet.xpAvailable, one.sheet.signatures]).toEqual([30, 70, [{ key: 'X', spec: 'S1', bought: [] }]])
    expect(why(upgradePrice(one.sheet, 'X', 0, data))).toMatch(/connected/)
    const two = applyRequest(one.sheet, { id: 'b', kind: 'upgrade', ability: 'X', cell: 1 }, data)
    expect(two.sheet.signatures?.[0].bought).toEqual([1])
    expect([0, 2, 5, 4].map((i) => upgradePrice(two.sheet, 'X', i, data).ok)).toEqual([true, false, true, false])
    expect(why(upgradePrice(two.sheet, 'X', 1, data))).toBe('Already bought')
  })
  it('previews an ability and its upgrade asked for together', () => {
    const { after, lines } = preview({ ...sheet, requests: [{ id: 'a', kind: 'signature', ability: 'X', spec: 'S1' }, { id: 'b', kind: 'upgrade', ability: 'X', cell: 1 }] }, data)
    expect([lines.map((l) => l.problem), after.xpAvailable]).toEqual([['', ''], 60])
  })
})
