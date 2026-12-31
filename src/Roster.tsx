import { Portrait } from './Portrait'
import { useMemo, useState, type ReactNode } from 'react'
import * as act from './actions'
import { BottomSheet } from './BottomSheet'
import type { Bio, CrewMember, Department, DutyStatus, NpcCard } from './model'
import { AboutNote, TableNote } from './Notes'
import { aboutCrew, characterOf } from './rules/people'
import { useNotes, useTableNotes } from './useCharacters'
import type { Npc } from './rules/npc'
import { Fold } from './Fold'

const STATUSES: DutyStatus[] = ['ACTIVE / ON DUTY', 'WOUNDED', 'KIA', 'SWAPPED']

// Everyone aboard, grouped by team. Players read it; only the GM changes Duty Status.
// A name opens that person: the sheet or statblock for the GM, and a short card for players.
export function Roster({ crew, departments, isGM, who, email, npcs, bios, cards, mine, onStatblock, onSheet }: {
  crew: Record<string, CrewMember>; departments: Record<string, Department>; isGM: boolean; who: string; email: string
  npcs: Record<string, Npc>; bios: Record<string, Bio>; cards: Record<string, NpcCard>; mine: string[]
  onStatblock: (c: CrewMember) => void; onSheet: (id: string) => void
}) {
  const [filter, setFilter] = useState('')
  const [error, setError] = useState('')
  const [shown, setShown] = useState<CrewMember | null>(null)
  const notes = useNotes(false, email)
  const table = useTableNotes()
  const groups = useMemo(() => {
    const f = filter.toLowerCase()
    const out: Record<string, CrewMember[]> = {}
    for (const c of Object.values(crew)) {
      if (f && !`${c.name} ${c.role} ${c.serviceId} ${c.dutyStatus}`.toLowerCase().includes(f)) continue
      ;(out[c.team ? departments[c.team]?.name ?? c.team : 'Officers'] ??= []).push(c)
    }
    for (const list of Object.values(out)) list.sort((a, b) => a.serviceId.localeCompare(b.serviceId))
    return Object.entries(out).sort(([a], [b]) => (a === 'Officers' ? -1 : b === 'Officers' ? 1 : a.localeCompare(b)))
  }, [crew, departments, filter])

  const have = new Set(Object.values(npcs).map((n) => n.crewId))
  // Player characters are on the roster too, but they already have full sheets.
  const isPlayer = (c: CrewMember) => characterOf(c, bios) !== null
  const open = (c: CrewMember) => {
    const id = characterOf(c, bios)
    if (isGM && id) onSheet(id)
    else if (isGM && have.has(c.serviceId)) onStatblock(c)
    else setShown(c)
  }

  return (
    <div className="board">
      <section className="panel roster">
        <h2>Crew roster <input placeholder="Search name, role or status" value={filter} onChange={(e) => setFilter(e.target.value)} /></h2>
        {error && <p className="bad-text">{error}</p>}
        {groups.length === 0 && <p className="muted">Nobody matches that search.</p>}
        {groups.map(([name, list]) => (
          <Fold key={name} title={name} open={!!filter} note={`${list.filter((c) => c.dutyStatus === 'ACTIVE / ON DUTY').length} of ${list.length} on duty`}>
            <table className="crew">
              <tbody>
                {list.map((c) => (
                  <tr key={c.serviceId} className={c.dutyStatus === 'ACTIVE / ON DUTY' ? '' : 'offline'}>
                    <td className="muted">{c.serviceId}</td><td><button className="name-link" onClick={() => open(c)}>{c.name}</button></td><td className="muted">{c.role}{c.note && <small>{c.note}</small>}</td><td>{c.station}</td>
                    <td>{isGM
                      ? <select value={STATUSES.includes(c.dutyStatus) ? c.dutyStatus : 'ACTIVE / ON DUTY'} onChange={(e) => act.setDuty(who, c.serviceId, c.name, e.target.value).catch((x) => setError(x.message))}>
                          {STATUSES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      : <em className={c.dutyStatus === 'ACTIVE / ON DUTY' ? 'ok-text' : 'bad-text'}>{c.dutyStatus}</em>}</td>
                    {isGM && <td>{!isPlayer(c) && <button onClick={() => onStatblock(c)}>{have.has(c.serviceId) ? 'Open statblock' : 'Give a statblock'}</button>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Fold>
        ))}
      </section>
      {shown && <PersonCard c={shown} team={shown.team ? departments[shown.team]?.name ?? '' : ''} charId={characterOf(shown, bios)} bios={bios} mine={mine} note={<div key={shown.serviceId}>{!characterOf(shown, bios) && <TableNote about={aboutCrew(shown, bios)} name={shown.name} notes={table} who={who} />}<AboutNote about={aboutCrew(shown, bios)} name={shown.name} notes={notes} email={email} isGM={isGM} /></div>}
        card={Object.values(cards).find((x) => x.crewId === shown.serviceId)} onClose={() => setShown(null)} onSheet={onSheet} onStatblock={isGM ? () => onStatblock(shown) : undefined} />}
    </div>
  )
}

function PersonCard({ c, team, charId, bios, mine, card, note, onClose, onSheet, onStatblock }: {
  note: ReactNode
  c: CrewMember; team: string; charId: string | null; bios: Record<string, Bio>; mine: string[]; card: NpcCard | undefined
  onClose: () => void; onSheet: (id: string) => void; onStatblock?: () => void
}) {
  const b = charId ? bios[charId] : undefined
  const text = b ? [b.appearance, b.background].filter(Boolean) : card?.blurb ? [card.blurb] : []
  return (
    <BottomSheet title={c.name} onClose={onClose}>
      {(b?.art || card?.art) && <Portrait size="large" name={c.name} art={b?.art || card?.art} />}
      <p><b>{c.role}</b><br /><span className="muted">{[team, c.station, c.serviceId].filter(Boolean).join(' · ')}</span></p>
      {b && <p className="muted">{[b.species, b.career, b.specs.join(', ')].filter(Boolean).join(' · ')}</p>}
      <p className={c.dutyStatus === 'ACTIVE / ON DUTY' ? 'ok-text' : 'bad-text'}>{c.dutyStatus}</p>
      {text.map((t, i) => <p key={i} className="pre">{t}</p>)}
      {text.length === 0 && <p className="muted">No bio yet.</p>}
      {charId && mine.includes(charId) && <button className="primary" onClick={() => onSheet(charId)}>Open sheet</button>}
      {!(charId && mine.includes(charId)) && note}
      {onStatblock && <button className="primary" onClick={onStatblock}>Give a statblock</button>}
    </BottomSheet>
  )
}
