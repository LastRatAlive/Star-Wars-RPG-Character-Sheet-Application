import type { ReactNode } from 'react'
import type { TalentCell } from './rules/character'
import { RulesText } from './Symbols'

export interface CellState { look: 'bought' | 'waiting' | 'open' | ''; can: boolean; title: string }

// A specialization's talents, rows of four, joined by lines. Without `cell` it's only for reading.
export function TalentTree({ cells, cell, onPick, top }: {
  cells: TalentCell[]; cell?: (i: number) => CellState; onPick?: (i: number) => void
  top?: { node: ReactNode; joins: number[] } // a full-width box above, and the columns joined to it
}) {
  const linked = (i: number, side: 'right' | 'down') => side === 'right'
    ? i % 4 < 3 && (cells[i].links.includes('right') || cells[i + 1].links.includes('left'))
    : i + 4 < cells.length && (cells[i].links.includes('down') || cells[i + 4].links.includes('up'))
  return (
    <div className="tree-wrap"><div className="tree">
      {top?.node}
      {cells.map((c, i) => {
        const lines = `${linked(i, 'right') ? 'to-right' : ''} ${linked(i, 'down') ? 'to-down' : ''}`
        const up = i < 4 && top?.joins.includes(i) && <i className="to-top" />
        const inside = <>
          {up}
          <span className="node-head"><b>{c.name}</b><span>{c.cost}</span></span>
          <em className="muted">{c.type}{c.ranked && ' · ranked'}</em><span className="node-text"><RulesText text={c.text} /></span>
        </>
        if (!cell) return <div key={i} className={`node read ${lines}`}>{inside}</div>
        const { look, can, title } = cell(i)
        return <button key={i} disabled={!can} title={title} onClick={() => onPick?.(i)} className={`node ${look} ${lines}`}>{inside}</button>
      })}
    </div></div>
  )
}
