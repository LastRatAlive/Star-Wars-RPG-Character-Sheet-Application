import type { Weapon } from './character'

// Names of the sounds the app asks for. Which recording each one plays is set in the sound
// player (BardBoard), so a campaign can use its own.
export const SOUNDS: Record<string, string> = {
  'blaster': 'A blaster or other ranged weapon',
  'heavy-weapon': 'A gunnery weapon fired by a character or NPC',
  'melee': 'A melee attack',
  'brawl': 'A brawl attack',
  'lightsaber': 'A lightsaber attack',
  'grenade-primed': 'A grenade or detonator in hand, until it is thrown',
  'explosion': 'A grenade or detonator',
  'ship-targeting': "The crew's gunners or pilots choosing a target, until they fire",
  'ship-guns': "A gunnery team firing the ship's weapons",
  'scan': 'A sensors team at work, or an order that scans',
  'hyperspace': 'The jump to lightspeed',
  'red-alert': 'The klaxon when red alert goes on',
}

export function weaponSound(w: Pick<Weapon, 'name' | 'skill'>): string {
  if (/grenade|detonator|explosive|mine\b/i.test(w.name)) return 'explosion'
  // Skill codes as the character data spells them. Weapons set off with Mechanics are charges and mines.
  const bySkill: Record<string, string> = { RANGLT: 'blaster', RANGHVY: 'blaster', GUNN: 'heavy-weapon', BRAWL: 'brawl', LTSABER: 'lightsaber', MECH: 'explosion' }
  return bySkill[w.skill] ?? 'melee'
}

// What a weapon sounds like while its target is being chosen. A launcher's grenades aren't armed by hand.
export const readySound = (w: Pick<Weapon, 'name'>) => (/grenade|detonator/i.test(w.name) && !/launch/i.test(w.name) ? 'grenade-primed' : undefined)

// Gunnery and sensor teams make a sound when they act. Takes a skill's code or its name.
export const teamSound = (skill: string) => (/^gunn(ery)?$/i.test(skill) ? 'ship-guns' : /^comp(uters)?$/i.test(skill) ? 'scan' : undefined)

// A special action that scans something, going by its own description.
export const actionSound = (a: { name: string; effect: string }) => (/\bscan(s|ning)?\b|\bsensor (sweep|scan)/i.test(`${a.name} ${a.effect}`) ? 'scan' : undefined)

// 128 random bits, so nobody can guess where a campaign's sounds are sent.
export const newFeedId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
