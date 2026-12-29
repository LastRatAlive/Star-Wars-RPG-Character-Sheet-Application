import { Fragment, useEffect, useState } from 'react'
import { canSpend, type Hint, hintsFor, netSymbols, type Setting } from './rules/hints'
import { describe, type Die, type RollResult, usesDice } from './rules/roller'
import { DICE, pieces, RESULTS, wordFor } from './rules/symbolText'
import { loadSymbols } from './useCharacters'

// The dice symbols and the spending hints both come from the campaign's data. Without them,
// rolls read in words.
export interface SymbolData { paths: Record<string, string>; hints: Hint[] }
let ready: SymbolData | null = null // so text drawn later doesn't start out as words
function useSymbols() {
  const [data, setData] = useState(ready)
  useEffect(() => { let live = true; loadSymbols().then((d) => { ready = d; if (live) setData(d) }, () => {}); return () => { live = false } }, [])
  return data
}
const Glyph = ({ d }: { d: string }) => <svg className="sym" viewBox="0 0 110 115" aria-hidden="true"><path d={d} fillRule="evenodd" /></svg>

// The dice as they landed, each showing its face.
export function Faces({ faces, big }: { faces: { die: Die; face: string }[]; big?: boolean }) {
  const data = useSymbols()
  return <span className={`faces ${big ? 'big' : ''}`}>{faces.map((f, i) => <i key={i} className={`die die-${f.die} ${data ? 'face' : ''}`} title={f.face ? describeFace(f) : 'blank'}>{data && [...f.face].map((c, n) => data.paths[c] && <Glyph key={n} d={data.paths[c]} />)}</i>)}</span>
}
const WORD: Record<string, string> = { S: 'success', F: 'failure', A: 'advantage', T: 'threat', R: 'triumph', D: 'despair', L: 'light', N: 'dark' }
const describeFace = (f: { face: string }) => [...f.face].map((c) => WORD[c]).join(' and ')

// The net result: symbol, number and word, or only symbols and numbers where space is short.
export function Net({ r, short }: { r: RollResult; short?: boolean }) {
  const data = useSymbols(), list = netSymbols(r)
  if (!data) return <>{describe(r)}</>
  return <span className={`net ${short ? 'short' : ''}`} aria-label={describe(r)}>
    {usesDice(r.faces, 'gyprbs') && r.success === 0 && !short && <span>no net successes</span>}
    {list.map((x) => <span key={x.sym} className={x.sym === 'L' || x.sym === 'N' ? 'force' : ''}>{data.paths[x.sym] && <Glyph d={data.paths[x.sym]} />}{x.n}{!short && ` ${x.word}`}</span>)}{short && !list.length && 'even'}</span>
}

// Reminders for what this roll left over. An attack window has its own crit buttons, so it
// leaves out the hint about crits.
export function Hints({ r, where, noCrit }: { r: RollResult; where: Setting[]; noCrit?: boolean }) {
  const data = useSymbols()
  if (!data || !canSpend(r)) return null
  const groups = hintsFor(noCrit ? data.hints.filter((h) => h.cost > 0) : data.hints, r, where)
  if (!groups.length) return null
  return <details className="hints"><summary>Spend {groups.map((g, i) => <Fragment key={g.on}>{i > 0 && ', '}{g.have} {WORD[g.on]}</Fragment>)}</summary>
    {groups.map((g) => <div key={g.on} className={g.on === 'T' || g.on === 'D' ? 'against' : ''}>
      {(g.on === 'T' || g.on === 'D') && <small className="muted">{WORD[g.on][0].toUpperCase() + WORD[g.on].slice(1)} works against whoever rolled. The other side picks.</small>}
      <ul>{g.hints.map((h) => <li key={h.text}><span className="cost" aria-label={h.cost ? `${h.cost} ${WORD[g.on]}` : `${WORD[g.on]}, cost varies`}>{data.paths[g.on] && Array.from({ length: h.cost || 1 }, (_, i) => <Glyph key={i} d={data.paths[g.on]} />)}{!h.cost && '×'}</span><span>{h.text}</span></li>)}</ul></div>)}
  </details>
}

const Mark = ({ word, syms, paths }: { word: string; syms: string; paths: Record<string, string> }) => (
  <span className={`mark ${/[LN]/.test(syms) ? 'force' : ''}`} role="img" aria-label={word} title={word}>{[...syms].map((c) => <Glyph key={c} d={paths[c]} />)}</span>
)
const TextDie = ({ word, die }: { word: string; die: Die }) => <i className={`text-die die-${die}`} role="img" aria-label={word} title={word} />

// Rules text with its bracketed dice and results drawn as symbols. Pointing at one names it.
export function RulesText({ text }: { text: string | undefined }) {
  const data = useSymbols()
  return <>{pieces(text ?? '').map((p, i) => 'text' in p ? <Fragment key={i}>{p.text}</Fragment>
    : 'die' in p ? <TextDie key={i} {...p} />
      : data && [...p.syms].every((c) => data.paths[c]) ? <Mark key={i} {...p} paths={data.paths} /> : <Fragment key={i}>[{p.word}]</Fragment>)}</>
}

// Phones can't point at a symbol, so this lists them all.
export function SymbolKey() {
  const data = useSymbols()
  return <details className="symbol-key"><summary>What the symbols mean</summary>
    <div>{Object.keys(RESULTS).map((k) => data?.paths && <span key={k}><RulesText text={`[${k}]`} /> {wordFor(k)}</span>)}</div>
    <div>{Object.keys(DICE).map((k) => <span key={k}><RulesText text={`[${k}]`} /> {wordFor(k)}</span>)}</div>
  </details>
}
