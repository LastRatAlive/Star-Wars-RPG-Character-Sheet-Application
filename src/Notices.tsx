import { collection, doc, onSnapshot } from 'firebase/firestore'
import { useEffect, useRef, useState } from 'react'
import { at } from './campaign'
import { db } from './firebase'
import type { Craft, CrewMember, Ship } from './model'
import { craftNews, crewNews, type News, shipNews } from './rules/notices'

const SHOW_FOR = 10_000
const MOST = 4 // at once; the rest wait their turn

// Compares each update with the one before. The browser's saved copy may be from last session, so
// only what the server has sent counts, and opening the page is never news. These listen to the
// same records as the rest of the app, so they add no reads.
function useNews(onNews: (n: News[]) => void) {
  const tell = useRef(onNews)
  useEffect(() => { tell.current = onNews })
  useEffect(() => {
    const live = { includeMetadataChanges: true }, quiet = () => {}
    const people = <T,>(path: string, news: (was: Record<string, T>, now: Record<string, T>) => News[]) => {
      let was: Record<string, T> | null = null
      return onSnapshot(collection(db, at(path)), live, (s) => {
        if (s.metadata.fromCache) return
        const now = Object.fromEntries(s.docs.map((d) => [d.id, d.data() as T]))
        if (was) tell.current(news(was, now))
        was = now
      }, quiet)
    }
    let ship: Ship | null = null
    const stops = [people<CrewMember>('crew', crewNews), people<Craft>('craft', craftNews), onSnapshot(doc(db, at('ship/state')), live, (s) => {
      if (s.metadata.fromCache || !s.exists()) return
      const now = s.data() as Ship
      if (ship) tell.current(shipNews(ship, now))
      ship = now
    }, quiet)]
    return () => stops.forEach((stop) => stop())
  }, [])
}

// Crew hurt, systems lost and escorts going down, on everyone's screen for a few seconds.
export function Notices() {
  const [list, setList] = useState<(News & { id: number })[]>([])
  const id = useRef(0), box = useRef<HTMLDivElement>(null)
  useNews((news) => { if (news.length) setList((l) => [...l, ...news.map((n) => ({ ...n, id: id.current++ }))]) })
  const shown = list.slice(0, MOST), newest = shown.at(-1)?.id
  // Opened again for each new one, which puts it above any window opened since.
  useEffect(() => {
    const el = box.current
    if (newest === undefined || !el) return
    if (el.matches(':popover-open')) el.hidePopover()
    el.showPopover()
  }, [newest])
  return (
    <div ref={box} popover="manual" className="notices" role="status">
      {shown.map((n) => <Notice key={n.id} n={n} onGone={() => setList((l) => l.filter((x) => x.id !== n.id))} />)}
      {list.length > MOST && <small className="muted">{list.length - MOST} more</small>}
    </div>
  )
}

function Notice({ n, onGone }: { n: News; onGone: () => void }) {
  const gone = useRef(onGone)
  useEffect(() => { gone.current = onGone })
  // The time only runs while the page is being looked at.
  useEffect(() => {
    let timer = 0
    const start = () => { clearTimeout(timer); if (!document.hidden) timer = window.setTimeout(() => gone.current(), SHOW_FOR) }
    start()
    document.addEventListener('visibilitychange', start)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', start) }
  }, [])
  return <div className="notice"><span><b>{n.title}</b>{n.text && <small>{n.text}</small>}</span><button aria-label={`Dismiss: ${n.title}`} onClick={onGone}>✕</button></div>
}
