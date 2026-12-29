import { useState } from 'react'
import { at } from './campaign'
import { useCollection } from './data'
import type { Member } from './model'
import * as party from './partyActions'
import type { Removed } from './rules/party'

type Run = (p: Promise<unknown>) => void

export function RemoveCharacter({ id, name, who, run, onGone }: { id: string; name: string; who: string; run: Run; onGone: () => void }) {
  const [sure, setSure] = useState(false)
  if (!sure) return <button onClick={() => setSure(true)}>Remove from party…</button>
  return (
    <div className="row wrap full">
      <span>Remove {name}? Their player loses the sheet, but you can bring them back from the Characters page.</span>
      <button className="danger" onClick={() => { setSure(false); run(party.removeCharacter(who, id).then(onGone)) }}>Yes, remove them</button>
      <button onClick={() => setSure(false)}>Keep them</button>
    </div>
  )
}

// The GM's list of characters taken out of the party.
export function RemovedCharacters({ who, members }: { who: string; members: Record<string, Member> | undefined }) {
  const gone = useCollection<Removed>(at('gm/removed/list'))
  const [error, setError] = useState('')
  const list = Object.entries(gone ?? {}).sort(([, a], [, b]) => b.at - a.at)
  if (!list.length) return null
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  return (
    <section className="panel removed">
      <h2>Removed characters <span>Only you can see this</span></h2>
      {error && <p className="bad-text">{error}</p>}
      {list.map(([key, r]) => (
        <div key={key} className="row wrap item">
          <span className="grow"><b>{r.bio.name}</b> <small className="muted">{[members?.[r.sheet.owner]?.name, `removed ${new Date(r.at).toLocaleDateString()}`].filter(Boolean).join(' · ')}</small></span>
          <button onClick={() => run(party.restoreCharacter(who, key))}>Bring back</button>
        </div>
      ))}
    </section>
  )
}
