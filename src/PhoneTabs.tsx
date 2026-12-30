import { useState, type ReactNode } from 'react'
import { BottomSheet } from './BottomSheet'
import { useTray } from './Rolls'

const ICONS: Record<string, ReactNode> = {
  characters: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" /></>,
  station: <><circle cx="12" cy="12" r="8" /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" /></>,
  bridge: <path d="M12 2 20 20l-8-4-8 4z" />,
  squad: <><circle cx="8" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M2 20c0-4 2.5-6 6-6s6 2 6 6M16 14c3.5 0 6 1.8 6 5" /></>,
  npcs: <><circle cx="8" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M2 20c0-4 2.5-6 6-6s6 2 6 6M16 14c3.5 0 6 1.8 6 5" /></>,
  combat: <path d="M4 3l13 13M20 3L7 16M14 19l6-6M10 19l-6-6M17 16l4 4M7 16l-4 4" />,
  gm: <path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5" />,
  dice: <><path d="M12 2 21 7v10l-9 5-9-5V7z" /><path d="M3 7l9 5 9-5M12 12v10" /></>,
  more: <path d="M4 6h16M4 12h16M4 18h16" />,
}
const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>

// The phone's bottom tabs: the pages used most, the dice tray, and everything else under More.
export function PhoneTabs({ tabs, rest, current, go, who, onSignOut }: {
  tabs: { id: string; label: string }[]; rest: { id: string; label: string; count?: number }[]; current: string; go: (id: string) => void; who: string; onSignOut: () => void
}) {
  const tray = useTray()
  const [more, setMore] = useState(false)
  const count = rest.reduce((n, t) => n + (t.count ?? 0), 0)
  const pick = (id: string) => { setMore(false); go(id); window.scrollTo(0, 0) }
  return (
    <>
      <nav className="phone-tabs" aria-label="Pages">
        {tabs.map((t) => <button key={t.id} aria-current={current === t.id ? 'page' : undefined} onClick={() => pick(t.id)}><Icon name={t.id} />{t.label}</button>)}
        <button aria-haspopup="dialog" onClick={() => tray.setOpen(true)}><Icon name="dice" />Dice{tray.extra > 0 && <i className="badge" aria-label={`${tray.extra} dice set`}>{tray.extra}</i>}</button>
        <button aria-haspopup="dialog" aria-current={rest.some((t) => t.id === current) ? 'page' : undefined} onClick={() => setMore(true)}><Icon name="more" />More{count > 0 && <i className="badge" aria-label={`${count} new messages`}>{count}</i>}</button>
      </nav>
      {more && (
        <BottomSheet title="More" onClose={() => setMore(false)} footer={<><span className="muted">{who}</span><button onClick={onSignOut}>Sign out</button></>}>
          <div className="more-list">{rest.map((t) => <button key={t.id} aria-current={current === t.id ? 'page' : undefined} onClick={() => pick(t.id)}>{t.label}{!!t.count && <i className="chat-count" aria-label={`${t.count} new`}>{t.count}</i>}</button>)}</div>
        </BottomSheet>
      )}
    </>
  )
}
