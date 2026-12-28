import { useEffect, useState } from 'react'
import * as act from './actions'
import * as moral from './moralityActions'
import type { Bio } from './model'
import type { Sheet } from './rules/character'
import { closest, DARK, LIGHT, type MoralityStory, NO_STORY, summary } from './rules/morality'
import { loadMorality, type MoralityInfo } from './useCharacters'

type Run = (p: Promise<unknown>) => void
const die = (sides: number) => 1 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * sides)
// Suggestions and common deeds only help, so everything still works without them.
const useInfo = () => {
  const [info, setInfo] = useState<MoralityInfo | null>(null)
  useEffect(() => { loadMorality().then(setInfo).catch(() => {}) }, [])
  return info
}
const standing = (s: Sheet) => (s.darkSide ? 'Dark side' : s.morality!.value > LIGHT ? 'Light side paragon' : 'Light side')

function Scale({ value }: { value: number }) {
  return <div className="morality-scale" role="img" aria-label={`Morality ${value} of 100`}><i style={{ left: `${DARK}%` }} /><i style={{ left: `${LIGHT}%` }} /><b style={{ left: `${value}%` }} /></div>
}

// A strength, a weakness and a few words about both. The book pairs them, so picking a strength
// suggests its weakness.
export function StoryFields({ story, explain, onChange }: { story: MoralityStory; explain?: boolean; onChange: (s: MoralityStory) => void }) {
  const info = useInfo()
  const text = (list: { name: string; text: string }[] | undefined, name: string) => explain && list?.find((x) => x.name === name)?.text
  const strength = (name: string) => onChange({ ...story, strength: name, weakness: story.weakness || (info?.strengths.find((x) => x.name === name)?.weakness ?? '') })
  return <>
    <label>Strength <input value={story.strength} list="morality-strengths" onChange={(e) => strength(e.target.value)} /></label>
    {text(info?.strengths, story.strength) && <p className="muted small full">{text(info?.strengths, story.strength)}</p>}
    <label>Weakness <input value={story.weakness} list="morality-weaknesses" onChange={(e) => onChange({ ...story, weakness: e.target.value })} /></label>
    {text(info?.weaknesses, story.weakness) && <p className="muted small full">{text(info?.weaknesses, story.weakness)}</p>}
    <datalist id="morality-strengths">{info?.strengths.map((x) => <option key={x.name} value={x.name} />)}</datalist>
    <datalist id="morality-weaknesses">{info?.weaknesses.map((x) => <option key={x.name} value={x.name} />)}</datalist>
    <label className="full">In your words <textarea rows={3} value={story.note} onChange={(e) => onChange({ ...story, note: e.target.value })} /></label>
  </>
}

// On the character sheet, for the player and the GM.
export function SheetMorality({ id, sheet, run }: { id: string; sheet: Sheet; run: Run }) {
  const info = useInfo()
  const story = sheet.moralityStory ?? NO_STORY
  const [edit, setEdit] = useState<typeof story | null>(null)
  if (!sheet.morality) return null
  const { value, triggered, log } = sheet.morality, conflict = sheet.conflict ?? 0
  const about = (list: MoralityInfo['weaknesses'] | undefined, name: string) => list?.find((x) => x.name === name)?.text
  return (
    <div className="morality">
      <h3>Morality · {value}</h3>
      <Scale value={value} />
      <p className="row wrap"><span className={sheet.darkSide ? 'bad-text' : ''}>{standing(sheet)}</span><span>Conflict <b>{conflict}</b></span>{triggered && <em className="warn-text">Triggered this session</em>}</p>
      <small className="muted">{sheet.darkSide ? `Rises above ${LIGHT} to return to the light.` : `Falls to the dark side below ${DARK}.`} After each session, a d10 above your Conflict raises Morality by the difference, and one below lowers it.</small>
      {triggered && <small className="warn-text">Make a choice that matters out of your strength or weakness, and this session's change is doubled.</small>}
      {edit ? (
        <div className="form">
          <StoryFields story={edit} onChange={setEdit} />
          <span className="row"><button className="primary" onClick={() => { run(act.updateSheet(id, { moralityStory: { strength: edit.strength.trim(), weakness: edit.weakness.trim(), note: edit.note.trim() } })); setEdit(null) }}>Save</button><button onClick={() => setEdit(null)}>Cancel</button></span>
        </div>
      ) : <>
        {story.strength && <p><b>{story.strength}</b> <small className="muted">{about(info?.strengths, story.strength)}</small></p>}
        {story.weakness && <p><b>{story.weakness}</b> <small className="muted">{about(info?.weaknesses, story.weakness)}</small></p>}
        {story.note && <p>{story.note}</p>}
        <button onClick={() => setEdit(story)}>{story.strength || story.weakness ? 'Change' : 'Choose'} strength and weakness</button>
      </>}
      {log.length > 0 && <details><summary>Past sessions</summary>{log.toReversed().map((c) => <p key={c.at} className="small">{new Date(c.at).toLocaleDateString()}: {summary(c)}</p>)}</details>}
    </div>
  )
}

// The GM's panel for everyone who uses Morality.
export function MoralityPanel({ bios, sheets }: { bios: [string, Bio][]; sheets: Record<string, Sheet> }) {
  const info = useInfo()
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [ending, setEnding] = useState<Record<string, { played: boolean; roll: string; engaged: boolean }> | null>(null)
  const run: Run = (p) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const people = bios.filter(([id]) => sheets[id]?.morality)
  if (!people.length) return null
  const name = (id: string) => bios.find(([x]) => x === id)?.[1].name ?? id
  const trigger = () => {
    const roll = die(100), tied = closest(people.map(([id]) => [id, sheets[id]]), roll), pick = tied[die(tied.length) - 1]
    setNote(`Rolled ${roll}: ${name(pick)}'s Morality is closest${tied.length > 1 ? ' (tied, picked at random)' : ''}.`)
    run(Promise.all(people.map(([id]) => moral.setTriggered(id, id === pick))))
  }
  const entry = (id: string) => ending?.[id] ?? { played: true, roll: '', engaged: false }
  const set = (id: string, more: Partial<ReturnType<typeof entry>>) => setEnding({ ...ending, [id]: { ...entry(id), ...more } })
  const playing = people.filter(([id]) => entry(id).played)
  const valid = (r: string) => /^([1-9]|10)$/.test(r)
  const finish = () => {
    setError('')
    moral.endSession(playing.map(([id]) => ({ id, roll: Number(entry(id).roll), engaged: entry(id).engaged })))
      .then(() => { setEnding(null); setNote('') }, (e) => setError(e.message ?? String(e)))
  }
  return (
    <section className="panel morality-panel">
      <h2>Morality</h2>
      {error && <p className="bad-text">{error}</p>}
      {people.map(([id, b]) => {
        const s = sheets[id], m = s.morality!, conflict = s.conflict ?? 0, last = m.log.at(-1)
        return (
          <div key={id} className="morality-row">
            <div className="row wrap"><b>{b.name}</b><Value key={m.value} value={m.value} onSave={(v) => run(moral.setMorality(id, v))} /><span className={s.darkSide ? 'bad-text' : 'muted'}>{standing(s)}</span>
              {m.triggered && <em className="warn-text">Triggered <button onClick={() => run(moral.setTriggered(id, false))}>Clear</button></em>}</div>
            <div className="row wrap"><span className="row tight">Conflict <button aria-label={`Less Conflict for ${b.name}`} disabled={!conflict} onClick={() => run(moral.addConflict(id, -1))}>−</button><b>{conflict}</b><button aria-label={`More Conflict for ${b.name}`} onClick={() => run(moral.addConflict(id, 1))}>+</button></span>
              {info && <select aria-label={`Add Conflict for something ${b.name} did`} value="" onChange={(e) => run(moral.addConflict(id, Number(info.deeds[Number(e.target.value)].conflict)))}>
                <option value="" disabled>Add for a deed…</option>{info.deeds.map((d, i) => <option key={d.name} value={i}>{d.name} (+{d.conflict})</option>)}</select>}</div>
            {s.moralityStory && (s.moralityStory.strength || s.moralityStory.weakness) && <small className="muted">{[s.moralityStory.strength, s.moralityStory.weakness].filter(Boolean).join(' / ')}</small>}
            {last && <small className="row wrap"><span>Last session: {summary(last)}</span><button onClick={() => run(moral.undoSession(id))}>Undo</button></small>}
          </div>
        )
      })}
      {note && <p>{note}</p>}
      <div className="row wrap"><button onClick={trigger}>Roll for whose Morality triggers</button><button aria-expanded={!!ending} onClick={() => setEnding(ending ? null : {})}>End of session…</button></div>
      {ending && <div className="morality-end">
        <p className="muted small">Untick anyone who wasn't there or couldn't act. Type each player's d10, or roll for them.</p>
        {people.map(([id, b]) => { const e = entry(id); return (
          <div key={id} className="row wrap"><label><input type="checkbox" checked={e.played} onChange={(x) => set(id, { played: x.target.checked })} /> {b.name}</label>
            {e.played && <><label>d10 <input type="number" min={1} max={10} value={e.roll} onChange={(x) => set(id, { roll: x.target.value })} /></label><span className="muted">against {sheets[id].conflict ?? 0} Conflict</span>
              {sheets[id].morality!.triggered && <label><input type="checkbox" checked={e.engaged} onChange={(x) => set(id, { engaged: x.target.checked })} /> Acted on strength or weakness (doubles it)</label>}</>}</div>) })}
        <div className="row wrap"><button disabled={!playing.some(([id]) => !entry(id).roll)} onClick={() => setEnding({ ...ending, ...Object.fromEntries(playing.map(([id]) => [id, { ...entry(id), roll: entry(id).roll || String(die(10)) }])) })}>Roll the rest</button>
          <button className="primary" disabled={!playing.length || !playing.every(([id]) => valid(entry(id).roll))} onClick={finish}>Finish the session</button></div>
      </div>}
      <p className="muted small">Only you see this panel. Each player sees their own Morality and Conflict on their Bio tab.</p>
    </section>
  )
}

function Value({ value, onSave }: { value: number; onSave: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  const n = Number(text), ok = Number.isInteger(n) && n >= 1 && n <= 100
  return <span className="row tight"><input type="number" aria-label="Morality" min={1} max={100} value={text} onChange={(e) => setText(e.target.value)} />{ok && n !== value && <button onClick={() => onSave(n)}>Save</button>}</span>
}
