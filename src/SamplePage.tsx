import type { ReactNode } from 'react'
import { CharacterSheet } from './CharacterSheet'
import { EncounterContext } from './Encounter'
import { AnnounceContext, RollContext, useAnnounce, useRoll } from './Rolls'
import { Portrait } from './Portrait'
import { SAMPLE, type Sample } from './sample'

export function SampleCard({ sample: { bio }, note, onOpen }: { sample: Sample; note?: string; onOpen: () => void }) {
  return (
    <section className="panel bio-card sample-card"><Portrait name={bio.name} art={bio.art} /><div className="bio-main">
      <b>{bio.name}</b> <span className="muted">sample character</span>
      <div className="muted">{bio.species} · {bio.career} · {bio.specs.join(', ')}</div>
      <p>A made-up character to try the full sheet with. Roll, take damage, buy gear, or browse talents: nothing you do here is saved. {note}</p>
      <button className="primary" onClick={onOpen}>Open sheet</button>
    </div></section>
  )
}

// The sample's rolls stay out of the table's list, and its attacks never join a real fight.
function Practice({ children }: { children: ReactNode }) {
  const roll = useRoll(), announce = useAnnounce()
  const quiet: typeof roll = (who, what, dice, damage, _sound, _hidden, onResult) => roll(who, what, dice, damage, undefined, true, onResult)
  return <RollContext.Provider value={quiet}><AnnounceContext.Provider value={(who, what) => announce(who, what, true)}>
    <EncounterContext.Provider value={{ enc: null, targetsOf: () => [], attack: (a) => quiet(a.who, a.weapon.name, a.dice, a.damage) }}>{children}</EncounterContext.Provider>
  </AnnounceContext.Provider></RollContext.Provider>
}

export function SamplePage({ sample, who, onBack }: { sample: Sample; who: string; onBack: () => void }) {
  return <Practice>
    <div className="gm-message" role="note"><span><b>Sample character.</b> Try anything. It all goes back to how it was when you reload the page.</span></div>
    <CharacterSheet id={SAMPLE} bio={sample.bio} sheet={sample.sheet} members={undefined} isGM={false} who={who} obligation={{ on: true, locked: false }} onBack={onBack} />
  </Practice>
}
