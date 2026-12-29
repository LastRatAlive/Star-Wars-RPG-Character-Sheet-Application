import { useEffect, useState, type ReactNode } from 'react'
import { usePhone } from './usePhone'

// Extras that a phone has no room for.
export function WideOnly({ children }: { children: ReactNode }) {
  return usePhone() ? null : children
}

// A titled group: always open on a wide screen, folded on a phone until tapped (or while searching).
export function Fold({ title, note, open = false, children }: { title: string; note?: ReactNode; open?: boolean; children: ReactNode }) {
  return usePhone()
    ? <details className="fold" key={String(open)} open={open}><summary><b>{title}</b><span className="muted">{note}</span></summary>{children}</details>
    : <div><h3>{title}</h3>{children}</div>
}

// Long GM pages: `children` in full on a wide screen, one part at a time on a phone.
// The first part opens again whenever `home` changes.
export function Parts({ label, parts, home, children }: { home?: unknown; label: string; parts: [name: string, content: ReactNode][]; children?: ReactNode }) {
  const phone = usePhone()
  const shown = parts.filter(([, c]) => c)
  const [picked, setPicked] = useState('')
  useEffect(() => setPicked(''), [home])
  if (!phone) return <>{children}</>
  const open = shown.find(([n]) => n === picked) ?? shown[0]
  return (
    <>
      <nav className="sections parts" aria-label={label}>{shown.map(([n]) => <button key={n} aria-current={n === open[0] ? 'true' : undefined} onClick={() => setPicked(n)}>{n}</button>)}</nav>
      {open[1]}
    </>
  )
}
