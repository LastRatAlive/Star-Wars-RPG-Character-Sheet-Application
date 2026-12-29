import { useState } from 'react'
import { BottomSheet } from './BottomSheet'
import type { GameData, Request, Sheet } from './rules/character'
import { careerSignatures, careerTrees, type SignatureInfo, signaturePrice, upgradePrice } from './rules/signature'
import { type CellState, TalentTree } from './TalentTree'
import { RulesText } from './Symbols'

type Ask = (r: Omit<Extract<Request, { kind: 'signature' }>, 'id'> | Omit<Extract<Request, { kind: 'upgrade' }>, 'id'>) => void

// The ability itself across the top, with its eight upgrades hanging from it.
function SignatureTree({ info, owned, cell, onPick }: { info: SignatureInfo; owned?: boolean; cell?: (i: number) => CellState; onPick?: (i: number) => void }) {
  return <TalentTree cells={info.cells} cell={cell} onPick={onPick} top={{ joins: info.base, node: (
    <div className={`node read signature ${owned ? 'bought' : ''}`}><span className="node-head"><b>{info.name}</b><span>{info.cost}</span></span><span className="node-text"><RulesText text={info.short} /></span></div>
  ) }} />
}

// An ability the character has, shown under the tree it's attached to.
export function OwnedSignature({ sheet, after, spec, data, locked, onAsk }: { sheet: Sheet; after: Sheet; spec: string; data: GameData; locked: boolean; onAsk: Ask }) {
  const mine = sheet.signatures?.find((s) => s.spec === spec), info = mine && data.signatures?.[mine.key]
  if (!mine || !info) return null
  return <>
    <h3>{info.name} <small className="muted inline">signature ability</small></h3>
    <SignatureTree info={info} owned onPick={(cell) => onAsk({ kind: 'upgrade', ability: mine.key, cell })} cell={(i) => {
      if (mine.bought.includes(i)) return { look: 'bought', can: false, title: 'Bought' }
      if (sheet.requests.some((r) => r.kind === 'upgrade' && r.ability === mine.key && r.cell === i)) return { look: 'waiting', can: false, title: 'Waiting for the GM' }
      const p = upgradePrice(after, mine.key, i, data), can = p.ok && !locked && p.cost <= after.xpAvailable
      return { look: can ? 'open' : '', can, title: !p.ok ? p.why : locked ? 'Party obligation is over 100' : can ? 'Ask the GM for this upgrade' : 'Not enough XP' }
    }} />
  </>
}

// Both of the career's signature abilities, to read before working toward one.
export function SignatureBrowser({ sheet, after, data, locked, onAsk }: { sheet: Sheet; after: Sheet; data: GameData; locked: boolean; onAsk: Ask }) {
  const [open, setOpen] = useState('')
  const list = careerSignatures(sheet.career, data)
  if (list.length === 0) return null
  const waiting = (k: string) => sheet.requests.some((r) => r.kind === 'signature' && r.ability === k)
  const trees = careerTrees(after, data)
  const state = (k: string) => {
    if (sheet.signatures?.some((s) => s.key === k)) return 'You have this one'
    if (waiting(k)) return 'Waiting for the GM'
    return trees.some((t) => signaturePrice(after, k, t, data).ok) ? `Ready to attach · ${data.signatures![k].cost} XP` : `${data.signatures![k].cost} XP`
  }
  const info = data.signatures?.[open]
  const settled = !!open && (waiting(open) || !!sheet.signatures?.some((s) => s.key === open))
  const prices = settled || !open ? [] : trees.map((spec) => ({ spec, name: data.specs[spec]?.name ?? spec, price: signaturePrice(after, open, spec, data) }))
  const stop = locked ? 'Party obligation is over 100' : info && info.cost > after.xpAvailable ? `Costs ${info.cost} XP, ${after.xpAvailable} left` : ''
  return <>
    <h3>Signature abilities</h3>
    <p className="muted">Powerful abilities for your career. Each one attaches to the bottom of one of your {data.careers[sheet.career].name} trees.</p>
    <div className="catalog">{list.map(([k, s]) => <div key={k} className="catalog-item"><button className="catalog-row" onClick={() => setOpen(k)}><span>{s.name}</span><small className="muted">{state(k)}</small></button></div>)}</div>
    {info && <BottomSheet wide title={info.name} onClose={() => setOpen('')} footer={<><span className="muted">{state(open)}</span>
      {prices.some((p) => p.price.ok) && (stop ? <button className="primary" disabled>{stop}</button>
        : <span className="row wrap">{prices.filter((p) => p.price.ok).map((p) => <button key={p.spec} className="primary" onClick={() => onAsk({ kind: 'signature', ability: open, spec: p.spec })}>Ask to attach to {p.name}</button>)}</span>)}</>}>
      <p><RulesText text={info.text} /></p>
      {!settled && <p className="muted">Needs the {places(info.needs)} talents in the bottom row of one of your {data.careers[sheet.career].name} trees.{trees.length === 0 && " You don't have one yet."}</p>}
      {prices.map((p) => !p.price.ok && <p key={p.spec} className="warn-text">{p.price.why}.</p>)}
      <SignatureTree info={info} />
    </BottomSheet>}
  </>
}

const places = (cols: number[]) => cols.map((c) => ['first', 'second', 'third', 'fourth'][c]).join(' and ')
