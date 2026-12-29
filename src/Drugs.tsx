import { useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { RulesLink } from './Catalog'
import * as drugs from './drugActions'
import { useGuest } from './guest'
import { CHARACTERISTICS, type GameData, type Gear, type Sheet } from './rules/character'
import { type Drug, type DrugEffect, drugFor, type Under } from './rules/drugs'
import { DICE } from './rules/symbolText'
import { SAMPLE } from './sample'
import { RulesText } from './Symbols'
import { useDrugs } from './useCharacters'

type Run = (p: Promise<unknown>) => void
type Skills = GameData['skills']
const LASTS: Record<DrugEffect['when'], string> = { scene: 'This scene', after: 'Once that wears off, for the rest of the session', session: 'The rest of the session', day: 'Until the next day' }
const WORDS = Object.fromEntries(Object.entries(DICE).map(([word, die]) => [die, word]))
const list = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x.at(-1)}`)

// What the app changes by itself, in words.
function done(e: DrugEffect, skills: Skills) {
  const which = e.chars || e.skills ? `${list([...(e.chars ?? []).map((c) => CHARACTERISTICS[c]), ...(e.skills ?? []).map((k) => skills[k]?.name ?? k)])} checks` : 'all checks'
  return [
    e.upgrade && `Upgrades ${which}${e.upgrade > 1 ? ` ${e.upgrade} times` : ' once'}.`,
    e.dice && `Adds ${[...e.dice].map((d) => `[${WORDS[d]}]`).join('')} to ${which}.`,
    ...Object.entries(e.raise ?? {}).map(([c, n]) => `+${n} ${CHARACTERISTICS[c as keyof typeof CHARACTERISTICS]}.`),
    e.noRecover && "Can't recover strain when a scene or fight ends.",
  ].filter(Boolean).join(' ')
}
const Effect = ({ e, skills }: { e: DrugEffect; skills: Skills }) => <>{done(e, skills) && <span><RulesText text={done(e, skills)} /> </span>}{e.note && <span className="warn-text"><RulesText text={e.note} /></span>}</>

// The button beside a drug in someone's gear.
export function UseDrug({ id, item, skills, run }: { id: string; item: Gear; skills: Skills; run: Run }) {
  const all = useDrugs(), guest = useGuest(), [open, setOpen] = useState(false)
  const found = drugFor(all, item.name)
  if (!found || guest || id === SAMPLE) return null
  const [key, drug] = found
  return <><button onClick={() => setOpen(true)}>Use</button>{open && <UseSheet drug={drug} skills={skills} onClose={() => setOpen(false)} onTake={() => { run(drugs.take(id, key, drug, item.name)); setOpen(false) }} />}</>
}
function UseSheet({ drug, skills, onTake, onClose }: { drug: Drug; skills: Skills; onTake: () => void; onClose: () => void }) {
  return <BottomSheet title={drug.name} onClose={onClose} footer={<><span className="muted">{drug.keeps ? 'Takes one dose' : 'Uses one up'}{drug.strain ? ` · costs ${drug.strain} strain` : ''}</span><button className="primary" onClick={onTake}>Take it</button></>}>
    <p>{drug.text}<RulesLink href={drug.link} /></p>
    {drug.effects.map((e, i) => <p key={i}><b>{LASTS[e.when]}:</b> <Effect e={e} skills={skills} /></p>)}
    <p className="muted small">Dice and characteristics change by themselves. Anything in yellow is for you to remember.</p>
  </BottomSheet>
}

// What a character is on, and what it's doing right now.
export function OnDrugs({ id, sheet, skills, isGM, run }: { id: string; sheet: Sheet; skills: Skills; isGM: boolean; run: Run }) {
  const now = new Map<string, Under[]>()
  for (const u of sheet.under ?? []) now.set(u.key, [...(now.get(u.key) ?? []), u])
  if (now.size === 0) return null
  return <div className="on-drugs"><h3>Under the influence</h3>
    {[...now].map(([key, effects]) => {
      const doses = (sheet.doses ?? []).filter((d) => d.key === key), last = doses.at(-1)!
      return <div key={key} className="row item"><span><b>{last.name}{doses.length > 1 && ` ×${doses.length}`}</b><RulesLink href={last.link} />
        {effects.map((e, i) => <small key={i}><Effect e={e} skills={skills} /> <em className="muted">{e.when === 'after' ? 'Rest of the session' : LASTS[e.when]}</em></small>)}</span>
        {isGM && <button title="Takes back the last dose" onClick={() => run(drugs.undoDose(id, last.id))}>Undo</button>}</div>
    })}</div>
}
