import type { SpecInfo } from './rules/character'

// A specialization's talents, five rows of four, joined by lines. Without `cell` it's only for reading.
export function TalentTree({ spec, cell, onPick }: { spec: SpecInfo; cell?: (i: number) => { look: 'bought' | 'waiting' | 'open' | ''; can: boolean; title: string }; onPick?: (i: number) => void }) {
  const linked = (i: number, side: 'right' | 'down') => side === 'right'
    ? i % 4 < 3 && (spec.cells[i].links.includes('right') || spec.cells[i + 1].links.includes('left'))
    : i < 16 && (spec.cells[i].links.includes('down') || spec.cells[i + 4].links.includes('up'))
  return (
    <div className="tree-wrap"><div className="tree">
      {spec.cells.map((c, i) => {
        const lines = `${linked(i, 'right') ? 'to-right' : ''} ${linked(i, 'down') ? 'to-down' : ''}`
        const inside = <>
          <span className="node-head"><b>{c.name}</b><span>{c.cost}</span></span>
          <em className="muted">{c.type}{c.ranked && ' · ranked'}</em><span className="node-text">{c.text}</span>
        </>
        if (!cell) return <div key={i} className={`node read ${lines}`}>{inside}</div>
        const { look, can, title } = cell(i)
        return <button key={i} disabled={!can} title={title} onClick={() => onPick?.(i)} className={`node ${look} ${lines}`}>{inside}</button>
      })}
    </div></div>
  )
}
