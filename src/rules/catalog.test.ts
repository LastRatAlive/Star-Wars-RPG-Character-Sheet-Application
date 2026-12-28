import { describe, expect, it } from 'vitest'
import { addGear, canBuy, countOf, isFree, limitOf, overLimit, type CatalogGear, type CatalogWeapon, priceText, search, toWeapon } from './catalog'
import { weaponSound } from './sounds'

const item = (p: Partial<CatalogGear>): CatalogGear => ({ name: 'Rope', kind: 'Tools', encumbrance: 1, soak: 0, defense: 0, link: '', price: 5, restricted: false, rarity: 0, ...p })
const pistol: CatalogWeapon = { name: 'Test Pistol', skill: 'RANGLT', damage: 5, addBrawn: false, crit: 4, range: 'Medium', qualities: '', encumbrance: 1, price: 300, restricted: false, rarity: 4 }

describe('catalog', () => {
  it('finds items by any words, best matches first', () => {
    const list = ['Heavy Test Pistol', 'Pistol Case', 'Rope'].map((name) => item({ name }))
    expect(search(list, 'pistol').map((x) => x.name)).toEqual(['Pistol Case', 'Heavy Test Pistol'])
    expect(search(list, 'pistol heavy').map((x) => x.name)).toEqual(['Heavy Test Pistol'])
    expect(search(list, '', (x) => x.name === 'Rope')).toHaveLength(1)
  })
  it('keeps only the weapon fields a sheet stores', () => {
    expect(Object.keys(toWeapon(pistol)).sort()).toEqual(['addBrawn', 'crit', 'damage', 'encumbrance', 'name', 'qualities', 'range', 'skill'])
  })
  it('stacks gear but not armor', () => {
    expect(addGear(addGear([], item({})), item({}))).toMatchObject([{ name: 'Rope', quantity: 2 }])
    const vest = item({ name: 'Vest', soak: 1 })
    expect(addGear(addGear([], vest), vest)).toMatchObject([{ worn: true, quantity: 1 }, { worn: false, quantity: 1 }])
  })
  it('leaves out an empty link, because the database refuses undefined values', () => {
    expect('link' in addGear([], item({}))[0]).toBe(false)
    expect(addGear([], item({ link: 'https://example.com' }))[0].link).toBe('https://example.com')
  })
  it('only sells what the character can afford', () => {
    expect(canBuy({ credits: 299 }, pistol)).toBe(false)
    expect(canBuy({ credits: 300 }, pistol)).toBe(true)
    expect(canBuy({ credits: 9999 }, item({ price: null }))).toBe(false)
    expect(priceText(item({ price: 1250, restricted: true }))).toBe('1,250 credits · restricted')
  })
  it('is free for the GM, from the armory, or when it costs nothing', () => {
    expect(isFree(pistol, [], false)).toBe(false)
    expect(isFree(pistol, ['Test Pistol'], false)).toBe(true)
    expect(isFree(pistol, [], true)).toBe(true)
    expect(isFree(item({ price: 0 }), [], false)).toBe(true)
    expect(isFree(item({ price: null }), [], false)).toBe(false)
  })
  it('limits how many of an item someone can carry', () => {
    const limits = { Rope: 2 }, has = (quantity: number) => [{ name: 'Rope', quantity }]
    expect([limitOf(limits, 'rope '), limitOf(limits, 'Tent'), limitOf(undefined, 'Rope')]).toEqual([2, undefined, undefined])
    expect(countOf([...has(2), { name: 'rope' }], 'Rope')).toBe(3)
    expect([overLimit(limits, 'Rope', has(1), has(2)), overLimit(limits, 'Rope', has(2), has(3)), overLimit(limits, 'Rope', [], has(3))]).toEqual([false, true, true])
    expect(overLimit(limits, 'Rope', has(5), has(4))).toBe(false)
  })
  it('gives planted explosives the explosion sound', () => {
    expect(weaponSound({ name: 'Shaped Charge', skill: 'MECH' })).toBe('explosion')
  })
})
