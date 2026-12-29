import { type ReactNode, useEffect, useState } from 'react'
import { BottomSheet } from './BottomSheet'
import type { GameData, SpecInfo } from './rules/character'
import { careersWith, findSpecs, OWN, UNIVERSAL } from './rules/trees'
import { SymbolKey } from './Symbols'
import { TalentTree } from './TalentTree'
import { loadSpec, type SpecIndex } from './useCharacters'

// Every specialization, to look through before asking for one. Opening one reads its whole tree.
export function TreeBrowser({ index, data, career, summary, action }: {
  index: SpecIndex; data: GameData; career: string; summary: (key: string) => ReactNode; action: (key: string) => ReactNode
}) {
  const [q, setQ] = useState('')
  const [group, setGroup] = useState(data.careers[career] ? OWN : '')
  const [open, setOpen] = useState('')
  const found = findSpecs(index, data.careers, career, q, group)
  return (
    <div className="catalog tree-browser">
      <div className="catalog-top">
        <input aria-label="Search specializations" placeholder="Search specializations" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Career" value={group} onChange={(e) => setGroup(e.target.value)}>
          {data.careers[career] && <option value={OWN}>Your career</option>}<option value="">Every career</option><option value={UNIVERSAL}>Universal</option>
          {Object.entries(data.careers).filter(([k]) => k !== career).sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}
        </select>
      </div>
      <p className="muted" role="status">{found.length === 0 ? 'Nothing matches.' : `${found.length} found. Open one to see its talents.`}</p>
      {found.length === 0 && group && <button onClick={() => setGroup('')}>Search every career</button>}
      <div className="catalog-list">{found.map((k) => <div key={k} className="catalog-item"><button className="catalog-row" onClick={() => setOpen(k)}><span>{index[k].name}</span><small className="muted">{summary(k)}</small></button></div>)}</div>
      {open && <BottomSheet wide title={index[open]?.name ?? open} onClose={() => setOpen('')} footer={<><span className="muted">{summary(open)}</span>{action(open)}</>}>
        <p className="muted">{[index[open]?.universal && 'Universal', ...careersWith(data.careers, open)].filter(Boolean).join(', ')}</p>
        <Tree key={open} id={open} data={data} />
      </BottomSheet>}
    </div>
  )
}

function Tree({ id, data }: { id: string; data: GameData }) {
  const [spec, setSpec] = useState<SpecInfo | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    loadSpec(id).then((s) => live && setSpec(s)).catch((e) => live && setError(e.message))
    return () => { live = false }
  }, [id])
  if (error) return <p className="bad-text">Couldn't load this tree: {error}</p>
  return spec ? <ReadTree spec={spec} data={data} /> : <p className="muted">Loading…</p>
}

export function ReadTree({ spec, data }: { spec: SpecInfo; data: GameData }) {
  return <>
    {spec.skills.length > 0 && <p>Career skills it adds: {spec.skills.map((k) => data.skills[k]?.name ?? k).sort().join(', ')}</p>}
    <SymbolKey />
    <TalentTree cells={spec.cells} />
  </>
}
