import { useEffect, useState } from 'react'
import * as act from './actions'
import { InScene } from './Encounter'
import { CharacterSheet } from './CharacterSheet'
import { PartyDrives } from './Drives'
import type { Bio, Member, NpcCard } from './model'
import { Builder, DraftList } from './Builder'
import { MoralityPanel } from './Morality'
import { AboutNote, TableNote } from './Notes'
import { aboutCharacter, aboutNpc } from './rules/people'
import { Portrait } from './Portrait'
import { RemovedCharacters } from './Removed'
import { SAMPLE, type Sample } from './sample'
import { SampleCard, SamplePage } from './SamplePage'
import { CarePanel } from './Treat'
import { PoisonPanel } from './Poison'
import { useDrafts, useNotes, useSheets, useTableNotes } from './useCharacters'

// The party: a public card for each character. A player can open only their own full sheet.
// `start` opens one sheet straight away, when someone arrives from the crew roster.
export function Characters({ bios, npcCards, members, email, isGM, who, obligation, morality, start, onStarted, guest, sample }: {
  guest: boolean; sample: Sample | null
  start: string | null; onStarted: () => void
  bios: Record<string, Bio> | undefined; npcCards: Record<string, NpcCard>; members: Record<string, Member> | undefined; email: string; isGM: boolean; who: string; obligation: { on: boolean; locked: boolean }; morality: boolean
}) {
  const sheets = useSheets(isGM, email)
  const drafts = useDrafts(isGM, email)
  const notes = useNotes(false, email)
  const table = useTableNotes()
  const [open, setOpen] = useState<string | null | undefined>(start ?? undefined)
  useEffect(onStarted, [onStarted])
  const [making, setMaking] = useState<string | null>(null)
  if (!bios || !sheets) return <p className="loading">Loading characters…</p>
  const mine = Object.keys(sheets)
  if (open === SAMPLE && sample) return <SamplePage sample={sample} who={who} onBack={() => setOpen(null)} />
  // A player with one character lands on it; everyone else starts at the party.
  const current = open === undefined ? (!isGM && mine.length === 1 ? mine[0] : null) : open

  if (making && drafts?.[making]) return (
    <Builder key={making} id={making} record={drafts[making]} obligation={obligation.on} morality={morality} isGM={isGM} email={email} who={who} members={members} bios={bios} onClose={() => setMaking(null)} onAdded={(id) => { setMaking(null); setOpen(id) }} />
  )
  if (current && sheets[current] && bios[current]) return (
    <InScene key={current} of={`character:${current}`}><CharacterSheet id={current} bio={bios[current]} sheet={sheets[current]} members={members} isGM={isGM} who={who} obligation={obligation} onBack={() => setOpen(null)} /></InScene>
  )
  const list = Object.entries(bios).sort(([, a], [, b]) => a.order - b.order)
  return (
    <div className="party">
      {list.length === 0 && <p className="loading">No characters yet.</p>}
      {guest && sample && <SampleCard sample={sample} onOpen={() => setOpen(SAMPLE)} />}
      {list.map(([id, b]) => (
        <section key={id} className="panel bio-card">
          <Portrait name={b.name} art={b.art} />
          <div className="bio-main">
            <b>{b.name}</b> <span className="muted">{b.rank}</span>
            <div className="muted">{b.species} · {b.career} · {b.specs.join(', ')}</div>
            {b.appearance && <p>{b.appearance}</p>}
            {b.background && <p>{b.background}</p>}
            <div className="row wrap">
              {sheets[id] && <button className="primary" onClick={() => setOpen(id)}>Open sheet</button>}
              {isGM && sheets[id] && sheets[id].requests.length > 0 && <em className="warn-text">{sheets[id].requests.length} XP request{sheets[id].requests.length > 1 ? 's' : ''}</em>}
              {isGM && obligation.on && (sheets[id]?.obligationRequests ?? []).length > 0 && <em className="warn-text">Obligation request</em>}
              {isGM && sheets[id] && !sheets[id].owner && <em className="muted">No player assigned</em>}
            </div>
            {(isGM || !sheets[id]) && <AboutNote about={aboutCharacter(id)} name={b.name} notes={notes} email={email} isGM={isGM} />}
          </div>
        </section>
      ))}
      {!guest && <DraftList drafts={drafts ?? {}} isGM={isGM} email={email} who={who} party={list.length} onOpen={setMaking} />}
      {isGM && sample && <SampleCard sample={sample} onOpen={() => setOpen(SAMPLE)} note="Only you and guests can see this one." />}
      {isGM && <CarePanel />}
      {isGM && <PoisonPanel />}
      {isGM && <MoralityPanel bios={list} sheets={sheets} />}
      {isGM && list.length > 0 && <PartyDrives list={list} sheets={sheets} />}
      {isGM && <RemovedCharacters who={who} members={members} />}
      {Object.keys(npcCards).length > 0 && <h2 className="party-heading">People you know</h2>}
      {Object.entries(npcCards).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([id, c]) => (
        <section key={id} className="panel bio-card"><Portrait name={c.name} art={c.art} /><div className="bio-main"><b>{c.name}</b> <span className="muted">{c.role}</span>{c.blurb && <p>{c.blurb}</p>}<TableNote about={aboutNpc(id, c)} name={c.name} notes={table} who={who} /><AboutNote about={aboutNpc(id, c)} name={c.name} notes={notes} email={email} isGM={isGM} /></div></section>
      ))}
    </div>
  )
}

export function OwnerSelect({ id, owner, members, who, run }: { id: string; owner: string; members: Record<string, Member> | undefined; who: string; run: (p: Promise<unknown>) => void }) {
  const players = Object.entries(members ?? {}).filter(([, m]) => m.role === 'player')
  return (
    <label>Player <select value={owner} onChange={(e) => run(act.assignPlayer(who, id, e.target.value))}>
      <option value="">Nobody yet</option>
      {players.map(([e, m]) => <option key={e} value={e}>{m.name}</option>)}
      {owner && !players.some(([e]) => e === owner) && <option value={owner}>{owner}</option>}
    </select></label>
  )
}
