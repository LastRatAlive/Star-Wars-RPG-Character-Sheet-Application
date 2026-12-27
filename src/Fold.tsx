import type { ReactNode } from 'react'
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
