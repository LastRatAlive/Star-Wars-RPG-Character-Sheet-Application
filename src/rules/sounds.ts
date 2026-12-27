import type { Weapon } from './character'

// Names of the sounds the app asks for. Which recording each one plays is set in the sound
// player (BardBoard), so a campaign can use its own.
export const SOUNDS: Record<string, string> = {
  'blaster': 'A blaster or other ranged weapon',
  'heavy-weapon': 'A gunnery weapon fired by a character or NPC',
  'melee': 'A melee attack',
  'brawl': 'A brawl attack',
  'lightsaber': 'A lightsaber attack',
  'explosion': 'A grenade or detonator',
  'ship-guns': "A gunnery team firing the ship's weapons",
  'hyperspace': 'The jump to lightspeed',
  'red-alert': 'The klaxon when red alert goes on',
}

export function weaponSound(w: Pick<Weapon, 'name' | 'skill'>): string {
  if (/grenade|detonator|explosive|mine\b/i.test(w.name)) return 'explosion'
  // Skill codes as the character data spells them. Weapons set off with Mechanics are charges and mines.
  const bySkill: Record<string, string> = { RANGLT: 'blaster', RANGHVY: 'blaster', GUNN: 'heavy-weapon', BRAWL: 'brawl', LTSABER: 'lightsaber', MECH: 'explosion' }
  return bySkill[w.skill] ?? 'melee'
}

// Only gunnery teams make a sound when they act.
export const teamSound = (skill: string) => (skill === 'GUNN' ? 'ship-guns' : undefined)

// 128 random bits, so nobody can guess where a campaign's sounds are sent.
export const newFeedId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
