import { useEffect, useState } from 'react'
import * as act from './actions'
import { Fold, WideOnly } from './Fold'
import type { Bio } from './model'
import type { Sheet } from './rules/character'
import { clean, DRIVE_KINDS, total, type Drive, type DriveKind } from './rules/drives'
import { loadDriveNames } from './useCharacters'

const KINDS = Object.keys(DRIVE_KINDS) as DriveKind[]

// Obligation, duty and motivation on the character sheet. Only the player and the GM can read them.
export function Drives({ id, sheet, run }: { id: string; sheet: Sheet; run: (p: Promise<unknown>) => void }) {
  return (
    <div>
      <p className="muted">Only the player and the GM can read these.</p>
      <DriveEditor drives={sheet.drives ?? []} kinds={KINDS} onSave={(drives) => run(act.updateSheet(id, { drives }))} />
    </div>
  )
}

export function DriveEditor({ drives, kinds, onSave: save }: { drives: Drive[]; kinds: DriveKind[]; onSave: (list: Drive[]) => void }) {
  const [edit, setEdit] = useState<{ at: number; d: Drive } | null>(null)
  const [names, setNames] = useState<Partial<Record<DriveKind, string[]>>>({})
  // Suggestions only help with typing, so the form still works without them.
  useEffect(() => { loadDriveNames().then(setNames).catch(() => {}) }, [])
  const form = edit && (
    <div className="form">
      <label className="full">Name <input value={edit.d.name} list="drive-names" placeholder="Pick a suggestion or type your own" onChange={(e) => setEdit({ ...edit, d: { ...edit.d, name: e.target.value } })} /></label>
      <datalist id="drive-names">{(names[edit.d.kind] ?? []).map((n) => <option key={n} value={n} />)}</datalist>
      {DRIVE_KINDS[edit.d.kind].valued && <label>Value <input type="number" min={0} value={Number.isNaN(edit.d.value) ? '' : edit.d.value} onChange={(e) => setEdit({ ...edit, d: { ...edit.d, value: e.target.valueAsNumber } })} /></label>}
      <label className="full">In your words <textarea rows={3} value={edit.d.note} onChange={(e) => setEdit({ ...edit, d: { ...edit.d, note: e.target.value } })} /></label>
      <span className="row">
        <button className="primary" disabled={!edit.d.name.trim()} onClick={() => { const d = clean(edit.d); save(edit.at < drives.length ? drives.map((x, i) => (i === edit.at ? d : x)) : [...drives, d]); setEdit(null) }}>Save {DRIVE_KINDS[edit.d.kind].label}</button>
        <button onClick={() => setEdit(null)}>Cancel</button>
      </span>
    </div>
  )
  return (
    <div className="drives">
      {kinds.map((kind) => (
        <div key={kind}>
          <h3>{DRIVE_KINDS[kind].plural}{DRIVE_KINDS[kind].valued && ` · ${total(drives, kind)}`}</h3>
          {drives.map((d, i) => d.kind === kind && (edit?.at === i ? <div key={i}>{form}</div> :
            <div key={i} className="row item"><span>{d.name}{DRIVE_KINDS[kind].valued && <b> {d.value}</b>}{d.note && <small className="muted">{d.note}</small>}</span>
              {!edit && <span className="row tight"><button onClick={() => setEdit({ at: i, d })}>Edit</button><button onClick={() => save(drives.filter((_, j) => j !== i))}>Remove</button></span>}</div>))}
          {edit && edit.at >= drives.length && edit.d.kind === kind && form}
          {!edit && <button onClick={() => setEdit({ at: drives.length, d: { kind, name: '', value: DRIVE_KINDS[kind].valued ? 5 : 0, note: '' } })}>Add {DRIVE_KINDS[kind].label}</button>}
        </div>
      ))}
    </div>
  )
}

// Everyone's at a glance, for the GM.
export function PartyDrives({ list, sheets }: { list: [string, Bio][]; sheets: Record<string, Sheet> }) {
  const party = (kind: DriveKind) => list.reduce((sum, [id]) => sum + total(sheets[id]?.drives, kind), 0)
  const totals = `Party obligation ${party('obligation')} · duty ${party('duty')}`
  return (
    <section className="panel party-drives">
      <Fold title="Obligation, duty and motivation" note={totals}>
        <WideOnly><p>{totals}</p></WideOnly>
        {list.map(([id, b]) => (
          <div key={id} className="row item"><span><b>{b.name}</b>
            {(sheets[id]?.drives ?? []).length === 0 && <small className="muted">Nothing filled in yet</small>}
            {KINDS.flatMap((kind) => (sheets[id]?.drives ?? []).filter((d) => d.kind === kind)).map((d, i) => (
              <small key={i}>{DRIVE_KINDS[d.kind].plural}: {d.name}{DRIVE_KINDS[d.kind].valued && ` ${d.value}`}{d.note && <span className="muted"> · {d.note}</span>}</small>
            ))}</span></div>
        ))}
        <small className="muted">Only you can see this list.</small>
      </Fold>
    </section>
  )
}
