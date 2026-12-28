import { type CSSProperties, useState } from 'react'
import { BottomSheet } from './BottomSheet'
import type { GameData, Request, Sheet } from './rules/character'
import { forceRating, lines, type PowerInfo, powerPrice, upgrades } from './rules/forcePower'
import type { CellState } from './TalentTree'

type Ask = (r: Omit<Extract<Request, { kind: 'power' }>, 'id'>) => void

// The basic power across the top, then rows of upgrades. Without `cell` it's only for reading.
function PowerTree({ info, cell, onPick }: { info: PowerInfo; cell?: (i: number) => CellState; onPick?: (i: number) => void }) {
  return (
    <div className="tree-wrap"><div className="tree">
      {info.cells.map((c, i) => {
        const { down, right } = lines(info.cells, i), state = cell?.(i)
        const look = `${i === 0 ? 'signature' : ''} ${right ? 'to-right' : ''} ${state?.look ?? ''}`
        const style: CSSProperties = { gridRow: c.row + 1, gridColumn: `${c.col + 1} / span ${c.span}` }
        // The gaps between columns are 18px, so a line's place shifts with how far along it is.
        const inside = <>
          {down.map((at) => <i key={at} className="to-below" style={{ left: `calc(${at * 100}% + ${at * 18 - 9}px)` }} />)}
          <span className="node-head"><b>{c.name}</b><span>{c.cost}</span></span><span className="node-text">{c.text}</span>
        </>
        return state && i > 0 ? <button key={i} style={style} className={`node ${look}`} disabled={!state.can} title={state.title} onClick={() => onPick?.(i)}>{inside}</button>
          : <div key={i} style={style} className={`node read ${look}`}>{inside}</div>
      })}
    </div></div>
  )
}

// The powers a character has, and the rest to look through. Hidden for anyone without the Force.
export function ForcePowers({ sheet, after, data, locked, onAsk }: { sheet: Sheet; after: Sheet; data: GameData; locked: boolean; onAsk: Ask }) {
  const [open, setOpen] = useState('')
  const all = data.powers ?? {}, mine = (sheet.powers ?? []).filter((p) => all[p.key])
  const rating = forceRating(after, data)
  if (Object.keys(all).length === 0 || (rating < 1 && mine.length === 0)) return null
  const waiting = (power: string, cell: number) => sheet.requests.some((r) => r.kind === 'power' && r.power === power && r.cell === cell)
  const others = Object.entries(all).filter(([k]) => !mine.some((p) => p.key === k)).sort(([, a], [, b]) => a.name.localeCompare(b.name))
  const state = (k: string) => {
    if (mine.some((p) => p.key === k)) return 'You have this one'
    if (waiting(k, 0)) return 'Waiting for the GM'
    const p = powerPrice(after, k, 0, data)
    return p.ok ? `${p.cost} XP` : `${all[k].cells[0].cost} XP · ${p.why.toLowerCase().replace('force', 'Force')}`
  }
  const info = all[open], price = info && powerPrice(after, open, 0, data)
  const stop = price?.ok ? (locked ? 'Party obligation is over 100' : price.cost > after.xpAvailable ? `Costs ${price.cost} XP, ${after.xpAvailable} left` : '') : ''
  return <>
    <h2>Force powers <small className="muted inline">Force rating {forceRating(sheet, data)}</small></h2>
    {mine.map(({ key, bought }) => <div key={key}>
      <h3>{all[key].name}</h3>
      <PowerTree info={all[key]} onPick={(cell) => onAsk({ kind: 'power', power: key, cell })} cell={(i) => {
        if (bought.includes(i)) return { look: 'bought', can: false, title: 'Bought' }
        if (waiting(key, i)) return { look: 'waiting', can: false, title: 'Waiting for the GM' }
        const p = powerPrice(after, key, i, data), can = p.ok && !locked && p.cost <= after.xpAvailable
        return { look: can ? 'open' : '', can, title: !p.ok ? p.why : locked ? 'Party obligation is over 100' : can ? 'Ask the GM for this upgrade' : 'Not enough XP' }
      }} />
    </div>)}
    {others.length > 0 && <>
      <h3>{mine.length ? 'More Force powers' : 'Browse Force powers'}</h3>
      <div className="catalog">{others.map(([k, p]) => <div key={k} className="catalog-item"><button className="catalog-row" onClick={() => setOpen(k)}><span>{p.name}</span><small className="muted">{state(k)}</small></button></div>)}</div>
    </>}
    {info && <BottomSheet wide title={info.name} onClose={() => setOpen('')} footer={<><span className="muted">{state(open)}</span>
      {price?.ok && !waiting(open, 0) && <button className="primary" disabled={!!stop} onClick={() => onAsk({ kind: 'power', power: open, cell: 0 })}>{stop || 'Ask the GM for it'}</button>}</>}>
      <p>{info.text}</p>
      <p className="muted">Needs Force rating {Math.max(1, info.rating)}. From {info.books.join(', ')}.</p>
      <PowerTree info={info} />
    </BottomSheet>}
  </>
}

// The bought parts of each power, as a reminder during play.
export function PowerNotes({ sheet, data }: { sheet: Sheet; data: GameData }) {
  const mine = (sheet.powers ?? []).flatMap((p) => { const info = data.powers?.[p.key]; return info ? [{ ...p, info }] : [] })
  if (mine.length === 0) return null
  return <>
    <h3>Force powers</h3>
    {mine.map(({ key, bought, info }) => { const more = upgrades(info, bought); return <div key={key} className="talent-line"><p><b>{info.name}</b> {info.cells[0].text}</p>
      {more.length > 0 && <ul>{more.map(({ cell, ranks }) => <li key={cell.key}><b>{cell.name}{ranks > 1 && ` ×${ranks}`}</b> {cell.text}</li>)}</ul>}</div> })}
  </>
}
