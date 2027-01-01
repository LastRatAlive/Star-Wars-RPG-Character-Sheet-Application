import { useState } from 'react'
import type { StationInfo } from './model'

// Folded or open is remembered on this device. Without storage (private windows) it starts open.
const KEY = 'station-help'
const wasFolded = () => { try { return localStorage.getItem(KEY) === 'folded' } catch { return false } }
const remember = (open: boolean) => { try { localStorage.setItem(KEY, open ? 'open' : 'folded') } catch { /* only a preference */ } }

// How a station is played, in a few lines. What the station is for is campaign data; the steps are the app's.
export function StationHelp({ title, help, folded }: { title: string; help: StationInfo['help']; folded?: boolean }) { // folded: start closed, whatever was chosen
  const [open, setOpen] = useState(() => !folded && !wasFolded())
  if (!help) return null
  return (
    <details className={`station-help ${folded ? '' : 'panel'}`} open={open} onToggle={(e) => { const now = e.currentTarget.open; if (now !== open) { setOpen(now); if (!folded) remember(now) } }}>
      <summary><b>How to play {title}</b></summary>
      <p>{help.job}</p>
      <h3>Good to know</h3>
      <ul>{help.tips.map((t) => <li key={t}>{t}</li>)}</ul>
      <h3>Your turn in a ship battle</h3>
      <ol>
        <li>Open <b>Scenes</b> and tap <b>I'll go</b> when your side is up.</li>
        <li>Give two orders: one special action and one team, or two teams. Flying the ship or moving a team also uses an order.</li>
        <li>Spend any advantage left on an order. The buttons are under its result.</li>
        <li>Tap <b>End turn</b>.</li>
      </ol>
    </details>
  )
}
