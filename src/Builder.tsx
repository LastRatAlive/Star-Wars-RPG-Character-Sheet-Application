import { useEffect, useMemo, useRef, useState } from 'react'
import * as act from './actions'
import { PowerTree } from './ForcePowers'
import { StoryFields } from './Morality'
import { powerPrice } from './rules/forcePower'
import { NO_STORY, START } from './rules/morality'
import { GearCatalog, WeaponCatalog } from './Catalog'
import { DriveEditor } from './Drives'
import type { Bio, Member } from './model'
import { type CharKey, CHARACTERISTICS, DEDICATION, type Derived, derive, type GameData, type Sheet, skillPrice, specPrice, talentPrice } from './rules/character'
import {
  baseObligation, BONUSES, type BonusKey, build, type Built, chooseCareer, chooseSpec, chooseSpecies, chooseSub, type Draft, dropSpec, emptyDraft, maxRank,
  newCharacterId, obligationNeeded, type Rules, setPick, skillPicks, type SpeciesInfo, speciesChoices, STEPS, choosesStart, MORAL_STARTS, type MoralStart, stepName, usesForce, withoutPower, withoutTalent,
} from './rules/creation'
import { total } from './rules/drives'
import { TalentTree } from './TalentTree'
import { ReadTree, TreeBrowser } from './TreeBrowser'
import { type DraftRecord, type SpecIndex, useCreation, useGameData } from './useCharacters'
import { RulesText, SymbolKey } from './Symbols'
import { statblockFrom } from './rules/fullNpc'

type Change = (fn: (d: Draft) => Draft) => void
interface StepProps { d: Draft; change: Change; rules: Rules; built: Built; index: SpecIndex }
const CHARS = Object.keys(CHARACTERISTICS) as CharKey[]
const n = (x: number) => x.toLocaleString('en-US')

// Characters being made, and the button to start one.
export function DraftList({ drafts, isGM, email, who, party, onOpen }: {
  drafts: Record<string, DraftRecord>; isGM: boolean; email: string; who: string; party: number; onOpen: (id: string) => void
}) {
  const [error, setError] = useState('')
  const start = () => act.startDraft(email, who, emptyDraft(party + 1)).then(onOpen).catch((e) => setError(e.message))
  return (
    <section className="panel draft-list">
      <div className="row wrap"><button onClick={start}>Create a character</button>{error && <span className="bad-text">{error}</span>}</div>
      {Object.entries(drafts).map(([id, r]) => (
        <div key={id} className="row item"><span><b>{r.draft.name || 'Unnamed character'}</b>
          <small className={r.submitted ? 'warn-text' : 'muted'}>{r.submitted ? (isGM ? `${r.player} is ready for you to approve this` : 'Waiting for the GM') : isGM && r.owner !== email ? `${r.player} is still working on this` : 'In progress'}</small></span>
          <span className="row tight"><button onClick={() => onOpen(id)}>{r.submitted && isGM ? 'Review' : 'Open'}</button></span></div>
      ))}
    </section>
  )
}

export function Builder({ id, record, obligation, morality, isGM, email, who, members, bios, npc, onClose, onAdded }: {
  id: string; record: DraftRecord; obligation: boolean; morality: boolean; isGM: boolean; email: string; who: string; members: Record<string, Member> | undefined; bios: Record<string, Bio>
  npc?: { hasStatblock: boolean } // the GM is building one of their NPCs
  onClose: () => void; onAdded: (characterId: string) => void
}) {
  const mine = record.owner === email
  // While someone else is working on it, or it's waiting for approval, it's only shown.
  const locked = record.submitted || !mine
  const [local, setLocal] = useState<Draft>(record.draft)
  const d = locked ? record.draft : local
  const [step, setStep] = useState(record.submitted ? STEPS.length - 1 : 0)
  const [state, setState] = useState<'saved' | 'saving' | 'failed'>('saved')
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const top = useRef<HTMLDivElement>(null)

  // Saves a moment after the last change, and at once when the page is closed or left.
  const unsaved = useRef<Draft | null>(null)
  const timer = useRef(0)
  const flush = useRef(async () => {})
  useEffect(() => {
    flush.current = async () => {
      window.clearTimeout(timer.current)
      const next = unsaved.current
      if (!next) return
      unsaved.current = null
      try { await (npc ? act.saveNpcBuild : act.saveDraft)(id, next); setState(unsaved.current ? 'saving' : 'saved') } catch (e) { unsaved.current ??= next; setState('failed'); setError((e as Error).message) }
    }
  })
  useEffect(() => {
    const now = () => { void flush.current() }
    window.addEventListener('pagehide', now)
    return () => { window.removeEventListener('pagehide', now); now() }
  }, [])
  const change: Change = (fn) => {
    const next = fn(unsaved.current ?? local)
    unsaved.current = next
    setLocal(next)
    setState('saving')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { void flush.current() }, 800)
  }

  const steps = useRef<HTMLElement>(null)
  useEffect(() => {
    const on = steps.current?.children[step] as HTMLElement | undefined
    if (on && steps.current) steps.current.scrollLeft = on.offsetLeft - steps.current.offsetLeft - 60
  }, [step])

  const { species, creation, careers, error: creationError } = useCreation()
  const keys = [d.spec, ...d.specs].filter(Boolean).join(' ')
  const forTrees = useMemo(() => ({ specs: keys.split(' ').filter(Boolean).map((key) => ({ key, bought: [] })), requests: [] }) as unknown as Sheet, [keys])
  const { data, index, error: dataError } = useGameData(forTrees)
  const rules = useMemo<Rules | null>(() => (species && creation && careers && data ? { species, creation, data: { ...data, careers }, obligation, morality } : null), [species, creation, careers, data, obligation, morality])
  const built = useMemo(() => rules && build(d, rules), [d, rules])

  const wrong = creationError || dataError
  if (wrong) return <p className="loading">Couldn't load the character creation rules: {wrong} <button onClick={onClose}>Back</button></p>
  if (!rules || !built || !index) return <p className="loading">Loading the character creation rules…</p>
  const treesReady = [d.spec, ...d.specs].every((k) => !k || rules.data.specs[k])

  const go = (i: number) => {
    setStep(i)
    if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView()
  }
  const run = (p: Promise<unknown>) => { setError(''); p.catch((e) => setError(e.message ?? String(e))) }
  const submit = async (on: boolean) => { await flush.current(); if (!unsaved.current) await act.submitDraft(id, on) }
  const accept = async () => {
    await flush.current()
    if (unsaved.current) return
    const player = members?.[record.owner]?.role === 'player' ? record.owner : ''
    const s = rules.species[d.species]
    const characterId = newCharacterId(d.name, Object.keys(bios))
    const kind = s.subs.find((x) => x.key === d.sub)?.name
    const bio: Bio = {
      name: d.name.trim(), rank: d.rank.trim(), species: kind ? `${s.name} (${kind})` : s.name, career: rules.data.careers[d.career].name,
      specs: built.sheet.specs.map((x) => rules.data.specs[x.key].name), appearance: d.appearance, background: d.background,
      order: Math.max(-1, ...Object.values(bios).map((b) => b.order)) + 1,
    }
    await act.addCharacter(who, id, characterId, bio, { ...built.sheet, owner: player })
    onAdded(characterId)
  }

  const finish = async () => {
    await flush.current()
    if (unsaved.current) return
    await act.applyNpcBuild(id, statblockFrom(d, built, rules))
    onAdded(id)
  }

  const beside = (by: 1 | -1) => (step + by === 1 && !obligation && !morality ? step + 2 * by : step + by)
  const props: StepProps = { d, change, rules, built, index }
  const left = (i: number) => built.problems.filter((p) => p.step === i)
  // Nothing to spend or work out until there's a species and a specialization.
  const ready = (i: number) => left(i).length === 0 && ((i !== 4 && i !== 5) || (!!d.species && !!d.spec))
  return (
    <div className="builder" ref={top}>
      <div className="builder-bar">
        <div className="row wrap builder-head">
          <button onClick={onClose}>Back</button>
          <b className="grow">{d.name || (npc ? 'New NPC' : 'New character')}</b>
          <small className={state === 'failed' ? 'bad-text' : 'muted'} role="status">{locked ? '' : state === 'saved' ? 'Saved' : state === 'saving' ? 'Saving…' : 'Not saved'}</small>
        </div>
        <div className="totals">
          <span>XP left <b className={built.xp.left < 0 ? 'bad-text' : ''}>{built.xp.left}</b> of {built.xp.total}</span>
          {!npc && <span>Credits left <b className={built.credits.left < 0 ? 'bad-text' : ''}>{n(built.credits.left)}</b></span>}
          {obligation && <span>Obligation <b className={total(d.drives, 'obligation') === obligationNeeded(d) ? '' : 'warn-text'}>{total(d.drives, 'obligation')}</b> of {obligationNeeded(d)}</span>}
        </div>
        <nav className="steps" aria-label="Steps" ref={steps}>{STEPS.map((s, i) => (i === 1 && !obligation && !morality) ? <i key={s} hidden /> : (
          <button key={s} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>{i < STEPS.length - 1 && <span className={ready(i) ? 'ok-text' : 'muted'}>{ready(i) ? '✓' : i + 1}</span>} {stepName(i, rules)}</button>
        ))}</nav>
      </div>
      {error && <div className="panel error-bar">{error} {state === 'failed' && <button onClick={() => { setError(''); void flush.current() }}>Try saving again</button>}</div>}
      {locked && <p className="muted">{record.submitted ? (isGM ? `${record.player} finished this character. Check it, then add it to the party or send it back.` : 'The GM is looking at this. Take it back if you want to change something.') : `${record.player} is still working on this. You can look, but not change it.`}</p>}
      <fieldset className="panel builder-step" disabled={locked && step < STEPS.length - 1}>
        <h2>{stepName(step, rules)}</h2>
        {step === 0 && (npc ? <NpcConcept {...props} /> : <Concept {...props} />)}
        {step === 1 && <>{obligation && <Obligation {...props} />}{morality && <MoralStep {...props} />}</>}
        {step === 2 && <SpeciesStep {...props} />}
        {step === 3 && <Career {...props} />}
        {step === 4 && (treesReady ? <SpendXp {...props} /> : <p className="muted">Loading the talent tree…</p>)}
        {step === 5 && <Attributes {...props} />}
        {step === 6 && <><p className="muted">What drives this character? Pick a suggestion or use your own words.</p><DriveEditor drives={d.drives} kinds={['motivation']} onSave={(drives) => change((x) => ({ ...x, drives }))} /></>}
        {step === 7 && npc && <NpcGear {...props} who={who} />}
        {step === 7 && !npc && <GearAndLooks {...props} isGM={isGM} who={who} />}
        {step === 8 && <>
          <Review {...props} go={go} />
          <div className="row wrap">
            {npc && <button className="primary" disabled={built.problems.length > 0 || !treesReady} onClick={() => run(finish())}>{npc.hasStatblock ? 'Update the statblock' : 'Make the statblock'}</button>}
            {(isGM && !npc && (mine || record.submitted)) && <button className="primary" disabled={built.problems.length > 0 || !treesReady} onClick={() => run(accept())}>Add to the party</button>}
            {!isGM && !record.submitted && <button className="primary" disabled={built.problems.length > 0 || !treesReady} onClick={() => run(submit(true))}>Send to the GM</button>}
            {record.submitted && <button onClick={() => { setLocal(record.draft); run(submit(false)) }}>{isGM ? 'Send back' : 'Take it back'}</button>}
            {npc?.hasStatblock ? null : confirm ? <><span>Delete this character for good?</span><button onClick={() => { unsaved.current = null; window.clearTimeout(timer.current); run((npc ? act.deleteNpcBuild : act.deleteDraft)(id).then(onClose)) }}>Yes, delete it</button><button onClick={() => setConfirm(false)}>Keep it</button></>
              : <button onClick={() => setConfirm(true)}>Delete</button>}
          </div>
        </>}
        {step < STEPS.length - 1 && left(step).length > 0 && <ul className="todo">{left(step).map((p) => <li key={p.text}>{p.text}</li>)}</ul>}
      </fieldset>
      <div className="row builder-nav">{step > 0 && <button onClick={() => go(beside(-1))}>Previous</button>}{step < STEPS.length - 1 && <button className="primary" onClick={() => go(beside(1))}>Next: {stepName(beside(1), rules)}</button>}</div>
    </div>
  )
}

const Text = ({ label, hint, value, rows, onChange }: { label: string; hint?: string; value: string; rows?: number; onChange: (v: string) => void }) => (
  <label className="column">{label} {hint && <small className="muted">{hint}</small>}
    {rows ? <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} /> : <input value={value} onChange={(e) => onChange(e.target.value)} />}</label>
)

// The GM can give an NPC as much XP as they like, and come back to give more.
function XpBox({ d, change }: Pick<StepProps, 'd' | 'change'>) {
  return <label>Extra XP <input type="number" min={0} step={10} value={d.npc!.xp} onChange={(e) => change((x) => ({ ...x, npc: { ...x.npc!, xp: Math.max(0, Math.floor(+e.target.value)) } }))} /></label>
}

function NpcConcept({ d, change }: StepProps) {
  const set = (more: Partial<NonNullable<Draft['npc']>>) => change((x) => ({ ...x, npc: { ...x.npc!, ...more } }))
  return (
    <>
      <p className="muted">Only you can see this. It works like making a player character, without the limits on new ones, and the app makes the statblock from it.</p>
      <Text label="Name" value={d.name} onChange={(name) => change((x) => ({ ...x, name }))} />
      <Text label="Rank or title" hint="Leave it empty if they don't have one" value={d.rank} onChange={(rank) => change((x) => ({ ...x, rank }))} />
      <div className="row wrap"><XpBox d={d} change={change} />
        <label>Adversary <input type="number" min={0} max={5} value={d.npc!.adversary} onChange={(e) => set({ adversary: Math.min(5, Math.max(0, Math.floor(+e.target.value))) })} /></label>
        <label><input type="checkbox" checked={d.npc!.dark} onChange={(e) => set({ dark: e.target.checked })} /> Uses the dark side, if they use the Force</label></div>
      <p className="muted small">The extra XP is on top of what their species starts with. Each rank of Adversary makes them harder to hit.</p>
      <Text label="Background" hint="Only you can read this" rows={7} value={d.story} onChange={(story) => change((x) => ({ ...x, story }))} />
    </>
  )
}

function NpcGear({ d, change, rules, who }: StepProps & { who: string }) {
  const [picking, setPicking] = useState<'weapon' | 'gear' | null>(null)
  const shared = { isGM: true, who, held: d.items.map((x) => ({ name: x.item.name })), onClose: () => setPicking(null) }
  return (
    <>
      <p className="muted">NPCs don't pay for anything. The first suit of armor you add is the one they wear.</p>
      {d.items.map((x, i) => <div key={i} className="row item"><span>{x.item.name}</span><button onClick={() => change((y) => ({ ...y, items: y.items.filter((_, j) => j !== i) }))}>Take away</button></div>)}
      {picking === 'weapon' ? <WeaponCatalog {...shared} skills={rules.data.skills} onAdd={(item) => change((x) => ({ ...x, items: [...x.items, { kind: 'weapon', item, paid: 0 }] }))} />
        : picking === 'gear' ? <GearCatalog {...shared} onAdd={(item) => change((x) => ({ ...x, items: [...x.items, { kind: 'gear', item, paid: 0 }] }))} />
        : <div className="row wrap"><button onClick={() => setPicking('weapon')}>Add a weapon</button><button onClick={() => setPicking('gear')}>Add armor or gear</button></div>}
    </>
  )
}

function Concept({ d, change }: StepProps) {
  return (
    <>
      <p className="muted">What sort of character do you want to play? Think about how they grew up, and what pushed them into this life.</p>
      <Text label="Name" value={d.name} onChange={(name) => change((x) => ({ ...x, name }))} />
      <Text label="Rank or title" hint="Leave it empty if they don't have one" value={d.rank} onChange={(rank) => change((x) => ({ ...x, rank }))} />
      <Text label="Private background" hint="Only you and the GM can read this" rows={7} value={d.story} onChange={(story) => change((x) => ({ ...x, story }))} />
      <Text label="Public background" hint="Everyone in the campaign can read this once the character joins" rows={4} value={d.background} onChange={(background) => change((x) => ({ ...x, background }))} />
    </>
  )
}

function Obligation({ d, change }: StepProps) {
  const flip = (b: BonusKey) => change((x) => ({ ...x, bonuses: x.bonuses.includes(b) ? x.bonuses.filter((y) => y !== b) : [...x.bonuses, b] }))
  return (
    <>
      <label>Player characters in the party <select value={Math.min(6, d.party)} onChange={(e) => change((x) => ({ ...x, party: +e.target.value }))}>
        {[2, 3, 4, 5, 6].map((p) => <option key={p} value={p}>{p === 6 ? '6 or more' : p}: start at {baseObligation(p)}</option>)}</select></label>
      <h3>Take more obligation for a bonus</h3>
      <div className="chips">{(Object.keys(BONUSES) as BonusKey[]).map((b) => <button key={b} aria-pressed={d.bonuses.includes(b)} onClick={() => flip(b)}>{BONUSES[b].label}<small>+{BONUSES[b].cost} obligation</small></button>)}</div>
      <p>Your obligations should add up to <b>{obligationNeeded(d)}</b>. Use one, or split it across several.</p>
      <DriveEditor drives={d.drives} kinds={['obligation']} onSave={(drives) => change((x) => ({ ...x, drives }))} />
    </>
  )
}

// Morality comes before the career, as in the book, but only counts for a Force user.
function MoralStep({ d, change, rules, built }: StepProps) {
  const moral = d.moral ?? { start: null, story: NO_STORY }, picks = choosesStart(rules)
  const set = (more: Partial<typeof moral>) => change((x) => ({ ...x, moral: { ...(x.moral ?? { start: null, story: NO_STORY }), ...more } }))
  return (
    <>
      {rules.obligation !== false && <h3>Morality</h3>}
      <p className="muted">Only Force users have a Morality. {built.sheet.morality ? '' : d.spec ? "This character isn't one, so you can skip this." : "Skip this if the character won't be one."}</p>
      {picks ? <><p>They start at {START}. Choose one extra:</p>
        <div className="chips">{(Object.keys(MORAL_STARTS) as MoralStart[]).map((k) => <button key={k} aria-pressed={moral.start === k} onClick={() => set({ start: k })}>{MORAL_STARTS[k].label}</button>)}</div></>
        : <p>They start at {START}. For more XP or credits, take extra obligation above.</p>}
      <h3>Emotional strength and weakness</h3>
      <p className="muted small">Two sides of who they are. Pick suggestions or use your own words.</p>
      <div className="form"><StoryFields explain story={moral.story} onChange={(story) => set({ story })} /></div>
    </>
  )
}

const statLine = (s: SpeciesInfo) => CHARS.map((k) => `${CHARACTERISTICS[k].slice(0, 3)} ${s.chars[k]}`).join(' · ')

function SpeciesStep({ d, change, rules }: StepProps) {
  const [q, setQ] = useState('')
  const [picking, setPicking] = useState(!d.species)
  const s = rules.species[d.species]
  if (picking || !s) {
    const list = Object.entries(rules.species).filter(([, x]) => x.name.toLowerCase().includes(q.trim().toLowerCase())).sort(([, a], [, b]) => a.name.localeCompare(b.name))
    return (
      <>
        <div className="catalog-top"><input aria-label="Search species" placeholder={`Search ${Object.keys(rules.species).length} species`} value={q} onChange={(e) => setQ(e.target.value)} />{s && <button onClick={() => setPicking(false)}>Keep {s.name}</button>}</div>
        {list.length === 0 && <p className="muted">No species matches that.</p>}
        <div className="species-list">{list.map(([k, x]) => (
          <button key={k} className={k === d.species ? 'chosen' : ''} onClick={() => { change((y) => chooseSpecies(y, k)); setPicking(false) }}>
            <b>{x.name}</b><small>{statLine(x)}</small><small className="muted">Wounds {x.wounds} · strain {x.strain} · {x.xp} XP</small></button>
        ))}</div>
      </>
    )
  }
  const names = (skills: Record<string, number>) => Object.entries(skills).map(([k, r]) => `${rules.data.skills[k]?.name ?? k} ${r}`).join(', ')
  return (
    <>
      <div className="row wrap"><b className="grow">{s.name}</b><button onClick={() => setPicking(true)}>Change species</button></div>
      <div className="chars">{CHARS.map((k) => <div key={k} className="char"><b>{s.chars[k]}</b><span>{CHARACTERISTICS[k]}</span></div>)}</div>
      <p>Wounds {s.wounds} + Brawn · strain {s.strain} + Willpower · {s.xp} starting XP</p>
      {Object.keys(s.skills).length > 0 && <p>Free ranks: {names(s.skills)}</p>}
      {s.talents.map((t) => <p key={t.key} className="talent-line"><b>{t.name}</b> <RulesText text={t.text} /></p>)}
      {s.subs.length > 0 && <><h3>Which kind?</h3><Options list={s.subs.map((x) => ({ key: x.key, name: x.name, text: [x.text, names(x.skills), ...x.talents.map((t) => t.name)].filter(Boolean).join(' · ') }))} value={d.sub} onPick={(sub) => change((x) => chooseSub(x, sub))} /></>}
      {speciesChoices(d, s).map((c) => c.options.length === 1
        ? <p key={c.key} className="talent-line"><b>{c.options[0].name}</b> <RulesText text={c.options[0].text} /></p>
        : <div key={c.key}><h3>{c.name}: choose one</h3><Options list={c.options.map((o) => ({ key: o.key, name: o.name, text: [o.text, o.xp && `${o.xp > 0 ? '+' : ''}${o.xp} XP`].filter(Boolean).join(' · ') }))} value={d.options[c.key]} onPick={(o) => change((x) => ({ ...x, options: { ...x.options, [c.key]: o }, training: {} }))} /></div>)}
    </>
  )
}

const Options = ({ list, value, onPick }: { list: { key: string; name: string; text: string }[]; value: string | undefined; onPick: (key: string) => void }) => (
  <div className="species-list">{list.map((o) => <button key={o.key} className={o.key === value ? 'chosen' : ''} aria-pressed={o.key === value} onClick={() => onPick(o.key)}><b>{o.name}</b>{o.text && <small><RulesText text={o.text} /></small>}</button>)}</div>
)

function Career({ d, change, rules, built, index }: StepProps) {
  const { careers, skills } = rules.data
  const names = (list: string[]) => list.map((k) => skills[k]?.name ?? k).sort().join(', ')
  const noForce = rules.species[d.species]?.noForce
  const open = Object.entries(careers).filter(([k]) => !(noForce && rules.creation.careers[k]?.force)).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const career = careers[d.career]
  return (
    <>
      <label>Career <select value={d.career} onChange={(e) => change((x) => chooseCareer(x, e.target.value))}><option value="">Choose one</option>
        <optgroup label="Careers">{open.filter(([k]) => !rules.creation.careers[k]?.force).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</optgroup>
        {!noForce && <optgroup label="Force users">{open.filter(([k]) => rules.creation.careers[k]?.force).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</optgroup>}</select></label>
      {career && <>
        <p className="muted">Career skills: {names(career.skills)}{rules.creation.careers[d.career]?.force > 0 && '. Starts with Force rating 1.'}</p>
        <h3>Specialization</h3>
        <Options list={career.specs.filter((k) => (rules.creation.specs[k]?.minForce ?? 0) <= rules.creation.careers[d.career].force).map((k) => ({ key: k, name: index[k]?.name ?? k, text: names(rules.creation.specs[k]?.skills ?? []) }))} value={d.spec} onPick={(k) => change((x) => chooseSpec(x, k))} />
        {rules.data.specs[d.spec] && <><h3>{index[d.spec]?.name} talents</h3><ReadTree spec={rules.data.specs[d.spec]} data={rules.data} /></>}
      </>}
      {skillPicks(d, rules).map((p) => (
        <div key={p.id}><h3>{p.label}: a free rank in {p.count} <span className={p.picked.length === p.count ? 'ok-text' : 'warn-text'}>({p.picked.length} of {p.count})</span></h3>
          <div className="chips">{[...p.from].sort((a, b) => (skills[a]?.name ?? a).localeCompare(skills[b]?.name ?? b)).map((k) => {
            const on = p.picked.includes(k)
            return <button key={k} aria-pressed={on} disabled={!on && p.picked.length >= p.count} onClick={() => change((x) => setPick(x, p.id, on ? p.picked.filter((y) => y !== k) : [...p.picked, k]))}>{skills[k]?.name ?? k}{built.free[k] > 0 && <small>rank {built.free[k]}</small>}</button>
          })}</div></div>
      ))}
    </>
  )
}

function SpendXp({ d, change, rules, built, index }: StepProps) {
  const { data } = rules
  const left = built.xp.left
  const [raise, setRaise] = useState<{ spec: string; cell: number } | null>(null)
  const base = rules.species[d.species]?.chars
  if (!base || !d.spec) return <p>Choose a species, career and specialization first.</p>
  const step = (list: Record<string, number>, k: string, by: number) => ({ ...list, [k]: Math.max(0, (list[k] ?? 0) + by) })
  const has = [d.spec, ...d.specs]
  const more = Object.fromEntries(Object.entries(index).filter(([k]) => !has.includes(k) && !(rules.species[d.species].noForce && rules.creation.specs[k]?.force) && (rules.creation.specs[k]?.minForce ?? 0) <= built.sheet.forceRating))
  const price = (k: string) => { const p = specPrice(built.sheet, k, !!index[k]?.universal, data); return p.ok ? p.cost : null }
  return (
    <>
      {d.npc ? <XpBox d={d} change={change} /> : <p className="muted">Characteristics are hard to raise after creation, so most players spend the bulk of their XP there. Anything left over is kept.</p>}
      <h3>Characteristics</h3>
      <div className="buy-grid">{CHARS.map((k) => {
        const now = built.sheet.chars[k], cost = (now + 1) * 10
        return <div key={k} className="buy-row"><span>{CHARACTERISTICS[k]}</span><b>{now}</b>
          <button aria-label={`Lower ${CHARACTERISTICS[k]}`} disabled={!d.raised[k]} onClick={() => change((x) => ({ ...x, raised: step(x.raised as Record<string, number>, k, -1) }))}>−</button>
          <button aria-label={`Raise ${CHARACTERISTICS[k]} for ${cost} XP`} disabled={now >= 5 || cost > left} onClick={() => change((x) => ({ ...x, raised: step(x.raised as Record<string, number>, k, 1) }))}>{now >= 5 ? 'Max' : `+ ${cost} XP`}</button></div>
      })}</div>
      <h3>Skills</h3>
      <SkillShop d={d} rules={rules} built={built} data={data} left={left} onStep={(k, by) => change((x) => ({ ...x, ranks: step(x.ranks, k, by) }))} />
      <SymbolKey />
      {has.map((key) => {
        const spec = data.specs[key]
        const bought = built.sheet.specs.find((s) => s.key === key)?.bought ?? []
        return <div key={key}><h3>{spec.name} talents{key !== d.spec && <> <button onClick={() => change((x) => dropSpec(x, key))}>Remove specialization</button></>}</h3>
          <TalentTree cells={spec.cells} cell={(i) => {
            if (bought.includes(i)) return { look: 'bought', can: !!withoutTalent(d, key, i, rules), title: 'Bought. Pick it again to take it back, unless another talent depends on it' }
            const p = talentPrice(built.sheet, key, i, data)
            const later = spec.cells[i].key === DEDICATION && !d.npc
            const can = p.ok && p.cost <= left && !later
            return { look: can ? 'open' : '', can, title: later ? 'Ask for this one after creation' : !p.ok ? p.why : can ? `Buy for ${p.cost} XP` : 'Not enough XP' }
          }} onPick={(i) => {
            if (!bought.includes(i) && spec.cells[i].key === DEDICATION) { setRaise({ spec: key, cell: i }); return }
            change((x) => (bought.includes(i) ? withoutTalent(x, key, i, rules) ?? x : { ...x, talents: [...x.talents, { spec: key, cell: i }] }))
          }} />
          {raise?.spec === key && <div className="row wrap">Dedication raises: {CHARS.map((k) => <button key={k} disabled={built.sheet.chars[k] >= 6} onClick={() => { change((x) => ({ ...x, talents: [...x.talents, { ...raise, char: k }] })); setRaise(null) }}>{CHARACTERISTICS[k]}</button>)}<button onClick={() => setRaise(null)}>Never mind</button></div>}</div>
      })}
      <PowerShop d={d} change={change} rules={rules} built={built} />
      <h3>Browse other specializations</h3>
      <TreeBrowser key={has.join()} index={more} data={data} career={d.career} summary={(k) => `${price(k)} XP`}
        action={(k) => { const cost = price(k); return cost !== null && <button className="primary" disabled={cost > left} onClick={() => change((x) => ({ ...x, specs: [...x.specs, k] }))}>{cost > left ? `Costs ${cost} XP, ${left} left` : `Add for ${cost} XP`}</button> }} />
    </>
  )
}

// Force powers, for characters who can use them.
function PowerShop({ d, change, rules, built }: Omit<StepProps, 'index'>) {
  const [look, setLook] = useState('')
  const { data } = rules, all = data.powers ?? {}, left = built.xp.left
  const mine = [...new Set((d.powers ?? []).map((p) => p.power))].filter((k) => all[k])
  if (!Object.keys(all).length || (!usesForce(built, rules) && !mine.length)) return null
  const buy = (power: string, cell: number) => change((x) => ({ ...x, powers: [...(x.powers ?? []), { power, cell }] }))
  const others = Object.entries(all).filter(([k]) => !mine.includes(k)).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const price = all[look] && !mine.includes(look) ? powerPrice(built.sheet, look, 0, data) : null
  return <>
    <h3>Force powers</h3>
    {mine.map((key) => { const bought = (d.powers ?? []).filter((p) => p.power === key).map((p) => p.cell); return <div key={key}>
      <h4>{all[key].name} <button onClick={() => change((x) => withoutPower(x, key, 0, rules) ?? x)}>Give back {all[key].name}</button></h4>
      <PowerTree info={all[key]} onPick={(i) => { if (bought.includes(i)) change((x) => withoutPower(x, key, i, rules) ?? x); else buy(key, i) }} cell={(i) => {
        if (bought.includes(i)) return { look: 'bought', can: !!withoutPower(d, key, i, rules), title: 'Bought. Pick it again to take it back, unless another upgrade depends on it' }
        const p = powerPrice(built.sheet, key, i, data), can = p.ok && p.cost <= left
        return { look: can ? 'open' : '', can, title: !p.ok ? p.why : can ? `Buy for ${p.cost} XP` : 'Not enough XP' }
      }} /></div> })}
    <label>{mine.length ? 'Look at another power' : 'Look at a power'} <select value={mine.includes(look) ? '' : look} onChange={(e) => setLook(e.target.value)}><option value="">Choose one</option>{others.map(([k, p]) => <option key={k} value={k}>{p.name} ({p.cells[0].cost} XP{p.rating > 1 ? `, Force rating ${p.rating}` : ''})</option>)}</select></label>
    {price && <><p><RulesText text={all[look].text} /></p>
      <button className="primary" disabled={!price.ok || price.cost > left} onClick={() => { buy(look, 0); setLook('') }}>{!price.ok ? price.why : price.cost > left ? `Costs ${price.cost} XP, ${left} left` : `Buy ${all[look].name} for ${price.cost} XP`}</button>
      <PowerTree info={all[look]} /></>}
  </>
}

function SkillShop({ d, rules, built, data, left, onStep }: { d: Draft; rules: Rules; built: Built; data: GameData; left: number; onStep: (k: string, by: number) => void }) {
  const career = new Set([...(data.careers[d.career]?.skills ?? []), ...built.sheet.specs.flatMap((s) => data.specs[s.key]?.skills ?? []), ...built.sheet.extraCareerSkills])
  return <>{(['General', 'Combat', 'Knowledge'] as const).map((g) => (
    <div key={g}><h4>{g}</h4><div className="buy-grid">{Object.entries(data.skills).filter(([, s]) => s.group === g).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, s]) => {
      const now = built.sheet.skills[k] ?? 0, top = maxRank(d, rules, k), price = skillPrice(built.sheet, k, data), cost = price.ok ? price.cost : 0
      return <div key={k} className="buy-row"><span><i className={career.has(k) ? 'career yes' : 'career'} title={career.has(k) ? 'Career skill' : 'Costs 5 more a rank'} /> {s.name}</span><b>{now}</b>
        <button aria-label={`Lower ${s.name}`} disabled={!d.ranks[k]} onClick={() => onStep(k, -1)}>−</button>
        <button aria-label={`Raise ${s.name} for ${cost} XP`} disabled={now >= top || cost > left} onClick={() => onStep(k, 1)}>{now >= top ? 'Max' : `+ ${cost} XP`}</button></div>
    })}</div></div>
  ))}</>
}

const STATS = { wounds: 'Wound threshold', strain: 'Strain threshold', soak: 'Soak', meleeDefense: 'Melee defense', rangedDefense: 'Ranged defense', encumbrance: 'Encumbrance limit', forceRating: 'Force rating' } as const

function Attributes({ built, rules }: StepProps) {
  const stats = derive(built.sheet, rules.data.specs)
  const sum = (x: Derived) => x.parts.map((p) => `${p.label} ${p.amount}`).join(' + ') || 'Nothing yet'
  return (
    <>
      <p className="muted">These are worked out for you. Gear you wear can add to them later.</p>
      {(Object.keys(STATS) as (keyof typeof STATS)[]).filter((k) => k !== 'forceRating' || stats[k].value > 0).map((k) => <div key={k} className="row item"><span>{STATS[k]}<small className="muted">{sum(stats[k])}</small></span><b>{stats[k].value}</b></div>)}
    </>
  )
}

function GearAndLooks({ d, change, rules, built, isGM, who }: StepProps & { isGM: boolean; who: string }) {
  const [picking, setPicking] = useState<'weapon' | 'gear' | null>(null)
  const shared = { isGM, who, credits: built.credits.left, held: d.items.map((x) => x.item).map(({ name }) => ({ name })), onClose: () => setPicking(null) }
  const roll = () => { const pocket = 1 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 100); change((x) => (x.pocket === null ? { ...x, pocket } : x)) }
  return (
    <>
      <p>You have <b>{n(built.credits.budget)}</b> credits to spend on gear{built.credits.spent > 0 && <>, and <b>{n(built.credits.left)}</b> left</>}. What you don't spend is yours to keep.</p>
      {d.items.map((x, i) => <div key={i} className="row item"><span>{x.item.name}<small className="muted">{x.paid ? `${n(x.paid)} credits` : 'Free'}</small></span><button onClick={() => change((y) => ({ ...y, items: y.items.filter((_, j) => j !== i) }))}>Put back</button></div>)}
      {picking === 'weapon' ? <WeaponCatalog {...shared} skills={rules.data.skills} onAdd={(item) => change((x) => ({ ...x, items: [...x.items, { kind: 'weapon', item, paid: 0 }] }))} onBuy={(item) => change((x) => ({ ...x, items: [...x.items, { kind: 'weapon', item, paid: item.price ?? 0 }] }))} />
        : picking === 'gear' ? <GearCatalog {...shared} onAdd={(item) => change((x) => ({ ...x, items: [...x.items, { kind: 'gear', item, paid: 0 }] }))} onBuy={(item) => change((x) => ({ ...x, items: [...x.items, { kind: 'gear', item, paid: item.price ?? 0 }] }))} />
        : <div className="row wrap"><button onClick={() => setPicking('weapon')}>Get a weapon</button><button onClick={() => setPicking('gear')}>Get armor or gear</button></div>}
      <h3>Pocket money</h3>
      {d.pocket === null ? <div className="row wrap"><button onClick={roll}>Roll d100</button><span className="muted">Added to whatever you have left. One roll only.</span></div> : <p>You rolled <b>{d.pocket}</b> credits.</p>}
      <h3>Looks</h3>
      <Text label="Appearance" hint="Height, build, hair, eyes, scars or marks. Everyone in the campaign can read this once the character joins" rows={4} value={d.appearance} onChange={(appearance) => change((x) => ({ ...x, appearance }))} />
    </>
  )
}

function Review({ d, rules, built, go }: StepProps & { go: (i: number) => void }) {
  const { sheet, xp, problems } = built
  const stats = derive(sheet, rules.data.specs)
  const s = rules.species[d.species]
  const skill = (k: string) => rules.data.skills[k]?.name ?? k
  const line = (label: string, text: React.ReactNode) => <div className="row item"><span>{label}</span><span className="review-value">{text || '—'}</span></div>
  return (
    <>
      {problems.length > 0 ? <><p>Still to do:</p>{problems.map((p) => <div key={p.step + p.text} className="row item"><span>{p.text}</span><button onClick={() => go(p.step)}>{stepName(p.step, rules)}</button></div>)}<h3>So far</h3></> : <p className="ok-text">Everything checks out.</p>}
      {line('Name', [d.rank, d.name].filter(Boolean).join(' '))}
      {line('Species', s && [s.name, s.subs.find((x) => x.key === d.sub)?.name].filter(Boolean).join(', '))}
      {line('Career', [rules.data.careers[d.career]?.name, ...sheet.specs.map((x) => rules.data.specs[x.key]?.name)].filter(Boolean).join(' · '))}
      {line('Characteristics', s && CHARS.map((k) => `${CHARACTERISTICS[k]} ${sheet.chars[k]}`).join(' · '))}
      {line('Wounds, strain, soak', s && `${stats.wounds.value}, ${stats.strain.value}, ${stats.soak.value}`)}
      {line('Skills', Object.entries(sheet.skills).filter(([, r]) => r > 0).map(([k, r]) => `${skill(k)} ${r}`).sort().join(', '))}
      {line('Talents', sheet.specs.flatMap((x) => x.bought.map((i) => rules.data.specs[x.key]?.cells[i].name)).join(', '))}
      {rules.obligation !== false && line('Obligation', d.drives.filter((x) => x.kind === 'obligation').map((x) => `${x.name} ${x.value}`).join(', '))}
      {line('Motivation', d.drives.filter((x) => x.kind === 'motivation').map((x) => x.name).join(', '))}
      {rules.obligation !== false && line('Bonuses taken', d.bonuses.map((b) => BONUSES[b].label).join(', '))}
      {sheet.morality && line('Morality', `${sheet.morality.value}${sheet.darkSide ? ', dark side' : ''}: ${[sheet.moralityStory?.strength, sheet.moralityStory?.weakness].filter(Boolean).join(' / ') || 'no strength or weakness yet'}${choosesStart(rules) && d.moral?.start ? `. ${MORAL_STARTS[d.moral.start].label}` : ''}`)}
      {(sheet.powers ?? []).length > 0 && line('Force powers', sheet.powers!.map((p) => `${rules.data.powers?.[p.key]?.name}${p.bought.length > 1 ? ` (${p.bought.length - 1} ${p.bought.length === 2 ? 'upgrade' : 'upgrades'})` : ''}`).join(', '))}
      {line('XP spent', `${xp.chars} characteristics, ${xp.skills} skills, ${xp.talents} talents, ${xp.powers ? `${xp.powers} Force powers, ` : ''}${xp.specs} specializations. ${xp.left} left of ${xp.total}`)}
      {line('Gear', d.items.map((x) => `${x.item.name}${x.paid ? '' : ' (free)'}`).join(', '))}
      {!d.npc && line('Credits', n(sheet.credits))}
    </>
  )
}
