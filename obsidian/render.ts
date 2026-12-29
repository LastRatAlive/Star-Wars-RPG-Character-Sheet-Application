import { PLACES, placeOf } from '../src/rules/hangar'
import { type Arc, type Bio, type Captive, type Craft, type CrewMember, type Department, hasStats, type Logistics, type Ship, type Thread, type ZoneId } from '../src/model'
import { CHARACTERISTICS, type CharKey, carried, derive, type GameData, type Sheet, type SkillInfo, type CareerInfo, skillDice, type SpecInfo, talentRanks } from '../src/rules/character'
import { teamStatus, teamStrength } from '../src/rules/crew'
import { charsNow, hullLimit, speedNow, strainLimit } from '../src/rules/crits'
import { type CargoItem, cargoUsed, jumpsLeft, uncounted } from '../src/rules/logistics'
import { byName } from '../src/rules/order'
import { netDefense } from '../src/rules/zones'

// What the sections read from. The same rules code as the app works out the numbers, so a note
// always agrees with the screen.
export interface Source {
  one<T>(path: string): Promise<T | null>
  all<T>(path: string): Promise<Record<string, T>>
}

// Players write some of this text, so nothing in it may act as a link, code or a marker in the note.
export const plain = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().replace(/[\\`*_{}[\]<>|%$~#=^]/g, '\\$&')

const table = (head: string[], rows: unknown[][]) => rows.length
  ? [`| ${head.join(' | ')} |`, `|${head.map(() => ' --- ').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n') : ''
const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join('\n\n')
const titled = (title: string, body: string) => body && `**${title}**\n\n${body}`
const list = (items: string[]) => items.map((i) => `- ${i}`).join('\n')
const ZONES: ZoneId[] = ['bridge', 'fore', 'port', 'core', 'starboard', 'aft']
const ARCS: Arc[] = ['fore', 'port', 'starboard', 'aft']
const NO_SHIP = '*The console has no ship.*'

async function ship(c: Source) {
  const [s, departments, crew, craft, logistics] = await Promise.all([
    c.one<Ship>('ship/state'), c.all<Department>('departments'), c.all<CrewMember>('crew'), c.all<Craft>('craft'), c.one<Logistics>('logistics/state'),
  ])
  if (!s) return NO_SHIP
  const flying = byName(craft)
  return join(
    table(['Hull trauma', 'System strain', 'Armor', 'Speed', 'Fuel'], [[`${s.hullTrauma} / ${hullLimit(s)}`, `${s.systemStrain} / ${strainLimit(s)}`, s.armor, speedNow(s),
      logistics ? `${logistics.fuel}% (${jumpsLeft(logistics.fuel, logistics.fuelPerJump)} jumps)` : '']]),
    table(['Zone', 'Integrity', 'Defense', 'Systems offline'], ZONES.filter((z) => s.zones[z]).map((id) => {
      const z = s.zones[id]
      return [plain(z.name), `${z.integrity} / ${z.maxIntegrity}`, ARCS.includes(id as Arc) ? netDefense(s, id as Arc) : '',
        byName(z.systems).filter(([, x]) => !x.online).map(([, x]) => `${plain(x.name)}: ${plain(x.offlineEffect)}`).join('<br>') || 'None']
    })),
    titled('Weapons', table(['Weapon', 'Status', 'Ammo'], byName(s.weapons).map(([, w]) => [plain(w.name), w.online ? 'Online' : '**OFFLINE**', w.maxAmmo === null ? '' : `${w.ammo} / ${w.maxAmmo}`]))),
    titled('Critical damage', list(s.crits.map((x) => `**${plain(x.name)}** (${plain(x.zone)}): ${plain(x.effect)} Repair: ${plain(x.repair)}.`))),
    titled('Teams', table(['Team', 'On duty', 'Strength', 'Zone'], byName(departments).map(([id, d]) => {
      const t = teamStrength(Object.values(crew).filter((m) => m.team === id))
      return [plain(d.name), `${t.active} / ${t.max}`, teamStatus(t.active, t.efficiency).toLowerCase(), plain(s.zones[d.currentZone ?? d.zone]?.name)]
    }))),
    titled('Small craft and prize ships', table(['Craft', 'Type', 'Pilot', 'Hull', 'Status'], flying.map(([, x]) => [plain(x.name), plain(x.type), plain(x.pilot),
      hasStats(x) ? `${x.hullTrauma} / ${hullLimit(x)}` : '', x.destroyed ? '**Destroyed**' : PLACES[placeOf(x)]]))),
  )
}

async function crew(c: Source) {
  const all = Object.values(await c.all<CrewMember>('crew')).sort((a, b) => a.station.localeCompare(b.station) || a.name.localeCompare(b.name))
  const rows = (l: CrewMember[]) => l.map((m) => [plain(m.name), plain(m.role), plain(m.station), plain(m.dutyStatus), plain(m.note)])
  const off = all.filter((m) => m.dutyStatus !== 'ACTIVE / ON DUTY'), { active, max } = teamStrength(all)
  const head = ['Name', 'Role', 'Station', 'Duty status', 'Note']
  return join(`${active} of ${max} crew on duty.`, titled('Off duty, lost or transferred', table(head, rows(off))), titled('On duty', table(head, rows(all.filter((m) => !off.includes(m))))))
}

async function stores(c: Source) {
  const [l, items] = await Promise.all([c.one<Logistics>('logistics/state'), c.all<CargoItem>('cargo')])
  const cargo = Object.values(items), later = uncounted(cargo)
  return join(
    l && `Fuel: ${l.fuel}%, enough for ${jumpsLeft(l.fuel, l.fuelPerJump)} jumps. Cargo: ${cargoUsed(cargo)} of ${l.cargoCapacity} encumbrance${later ? `, not counting ${later} without a number` : ''}.`,
    l && titled('Supplies', table(['Supply', 'Stock', 'Note'], l.supplies.map((s) => [plain(s.name), `${s.stock} / ${s.capacity} ${plain(s.unit)}`, plain(s.note)]))),
    l && titled('Attachments', table(['Attachment', 'Hard points', 'Note'], l.hardpoints.installed.map((h) => [plain(h.name), h.hp, plain(h.note)]))),
    titled('Cargo', table(['Item', 'Quantity', 'Encumbrance', 'Bay', 'From', 'Note'], byName(items).map(([, i]) => [plain(i.name), i.quantity ?? '', i.encumbrance ?? '', plain(i.bay), plain(i.origin), plain(i.note)]))),
  ) || NO_SHIP
}

async function captives(c: Source) {
  const all = byName(await c.all<Captive>('captives')).map(([, x]) => x)
  return join(
    table(['Group', 'Aboard', 'Total', 'Status', 'Note'], all.filter((x) => x.kind === 'group').map((x) => [plain(x.name), x.aboard ?? '', x.total ?? '', plain(x.status), plain(x.note)])),
    table(['Name', 'Held by', 'Location', 'Status', 'Note'], all.filter((x) => x.kind === 'person').map((x) => [plain(x.name), plain(x.heldBy), plain(x.location), plain(x.status), plain(x.note)])),
  ) || '*Nobody is being held.*'
}

async function threads(c: Source) {
  const all = Object.values(await c.all<Thread>('threads')).sort((a, b) => a.order - b.order)
  return table(['Code', 'Thread', 'Status', 'Progress', 'What the crew knows'], all.map((t) => [plain(t.code), plain(t.title), t.status === 'HIDDEN' ? 'HIDDEN from players' : plain(t.status), `${t.filled} / ${t.needed}`, plain(t.known)]))
    || '*No threads yet.*'
}

async function people(c: Source) {
  const [bios, sheets, skills, careers] = await Promise.all([c.all<Bio>('characters'), c.all<Sheet>('sheets'),
    c.one<{ list: Record<string, SkillInfo> }>('gamedata/skills'), c.one<{ list: Record<string, CareerInfo> }>('gamedata/careers')])
  const load = async (sheet: Sheet): Promise<GameData> => {
    const trees = await Promise.all(sheet.specs.map(async (s) => [s.key, await c.one<SpecInfo>(`gamedata/spec-${s.key}`)] as const))
    return { skills: skills?.list ?? {}, careers: careers?.list ?? {}, specs: Object.fromEntries(trees.flatMap(([k, t]) => (t ? [[k, t]] : []))) }
  }
  return { bios, sheets, load }
}

async function party(c: Source) {
  const { bios, sheets, load } = await people(c)
  const rows = await Promise.all(Object.entries(bios).filter(([id]) => sheets[id]).sort(([, a], [, b]) => a.order - b.order).map(async ([id, b]) => {
    const s = sheets[id], d = derive(s, (await load(s)).specs)
    return [plain(b.name), plain(s.trueSpecies ?? b.species), plain(b.specs.join(', ')), `${s.wounds} / ${d.wounds.value}`, `${s.strain} / ${d.strain.value}`, d.soak.value,
      s.crits.filter((x) => !x.healed).map((x) => plain(x.name)).join(', ') || 'None', `${s.xpAvailable} / ${s.xpTotal}`]
  }))
  return table(['Character', 'Species', 'Specializations', 'Wounds', 'Strain', 'Soak', 'Critical injuries', 'XP available'], rows) || '*No characters yet.*'
}

const DICE: Record<string, string> = { y: 'yellow', g: 'green' }

async function character(c: Source, id: string) {
  const { bios, sheets, load } = await people(c)
  const s = sheets[id], b = bios[id]
  if (!s || !b) return undefined
  const data = await load(s), d = derive(s, data.specs), now = charsNow(s.chars, s.crits)
  const career = data.careers[s.career]?.name ?? b.career
  const pool = (skill: string) => {
    const dice = skillDice(s, skill, data)
    return ['y', 'g'].flatMap((k) => { const n = dice.filter((x) => x === k).length; return n ? [`${n} ${DICE[k]}`] : [] }).join(', ')
  }
  const known = Object.entries(s.skills).filter(([, n]) => n > 0).map(([k, n]) => ({ name: data.skills[k]?.name ?? k, k, n })).sort((x, y) => x.name.localeCompare(y.name))
  return join(
    `**${plain(b.name)}**: ${plain(s.trueSpecies ?? b.species)} ${plain(career)}, ${plain(s.specs.map((x) => data.specs[x.key]?.name ?? x.key).join(' and '))}`,
    table(Object.values(CHARACTERISTICS), [(Object.keys(CHARACTERISTICS) as CharKey[]).map((k) => now[k])]),
    table(['Wounds', 'Strain', 'Soak', 'Defense (melee / ranged)', 'Encumbrance', 'XP available', 'Credits'],
      [[`${s.wounds} / ${d.wounds.value}`, `${s.strain} / ${d.strain.value}`, d.soak.value, `${d.meleeDefense.value} / ${d.rangedDefense.value}`, `${carried(s)} / ${d.encumbrance.value}`, `${s.xpAvailable} of ${s.xpTotal}`, s.credits]]),
    titled('Critical injuries', list(s.crits.map((x) => `**${plain(x.name)}**${x.healed ? ' (healed)' : ''}: ${plain(x.effect)}`))),
    titled('Skills', table(['Skill', 'Rank', 'Dice'], known.map((k) => [plain(k.name), k.n, pool(k.k)]))),
    titled('Weapons', table(['Weapon', 'Damage', 'Crit', 'Range', 'Qualities', 'Dice'], s.weapons.map((w) => [plain(w.name), w.addBrawn ? (w.damage ?? 0) + now.BR : w.damage ?? '', w.crit ?? '', plain(w.range), plain(w.qualities), pool(w.skill)]))),
    titled('Gear', list(s.gear.map((g) => `${plain(g.name)}${g.quantity === 1 ? '' : ` ×${g.quantity}`}${g.worn ? ' (worn)' : ''}${g.note ? `: ${plain(g.note)}` : ''}`))),
    titled('Talents', list(talentRanks(s, data.specs).map(({ cell, ranks }) => `**${plain(cell.name)}**${ranks > 1 ? ` ×${ranks}` : ''}: ${plain(cell.text)}`))),
    titled('Obligation', list((s.obligations ?? []).map((o) => `**${plain(o.name)}** ${o.value}${s.obligationNotes?.[o.id] ? `: ${plain(s.obligationNotes[o.id])}` : ''}`))),
  )
}

const SECTIONS: Record<string, { title: string; write: (c: Source) => Promise<string> }> = {
  ship: { title: 'Ship status', write: ship }, crew: { title: 'Crew roster', write: crew }, stores: { title: 'Fuel, supplies and cargo', write: stores },
  captives: { title: 'Brig and passengers', write: captives }, threads: { title: 'Plot threads', write: threads }, party: { title: 'All characters at a glance', write: party },
}
export const SECTION_TITLES = Object.fromEntries(Object.entries(SECTIONS).map(([k, s]) => [k, s.title]))

// The text for one section, or undefined when there is no such section.
export async function write(c: Source, name: string): Promise<string | undefined> {
  if (name.startsWith('character:')) return character(c, name.slice('character:'.length))
  return Object.hasOwn(SECTIONS, name) ? SECTIONS[name].write(c) : undefined
}
