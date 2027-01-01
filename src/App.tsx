import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signOut, type User } from 'firebase/auth'
import { CareEngine, RecoverStrips } from './Treat'
import { PoisonEngine, ToxinStrips } from './Poison'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BridgeBoard } from './BridgeBoard'
import { Characters } from './Characters'
import { ConnectObsidian } from './ConnectObsidian'
import { type Focus, ScenesPage } from './ScenesPage'
import { ScenesContext, useSceneInfo } from './scenesContext'
import { inOrder } from './rules/scenes'
import { CombatStrip, EncounterProvider } from './Encounter'
import { RepairEngine, ShipPage, ShipStrip } from './ShipCombat'
import { startShip } from './shipRoundActions'
import type { ShipRound } from './rules/shipRound'
import { withWings } from './rules/wings'
import { keyOf, type Person, turnKey } from './rules/encounter'
import { GMPanel } from './GMPanel'
import { OpposedEngine } from './useOpponents'
import { useSendTable } from './table'
import { Logistics } from './Logistics'
import { Npcs, Squad } from './Npcs'
import { ChatStrips, MessagesPage, PeopleEngine } from './Messages'
import { useChats } from './useChats'
import { chatId, GM, type People, waiting } from './rules/chat'
import { NotesPage } from './Notes'
import { Notices } from './Notices'
import { ObligationPage } from './Obligation'
import type { PublicObligation } from './actions'
import { useNpcs, useSheets } from './useCharacters'
import { useRedAlert } from './RedAlert'
import { DestinyCall, RollTable } from './Rolls'
import { momentOf, rollsIn, sidesFrom } from './rules/passed'
import { Threads } from './Threads'
import { Roster } from './Roster'
import { Ships } from './Ships'
import { SignIn } from './SignIn'
import { PhoneTabs } from './PhoneTabs'
import { usePhone } from './usePhone'
import { Station, STATIONS } from './Station'
import { useCollection, useDoc, useSyncing } from './data'
import { at, campaignPath } from './campaign'
import { auth, db, useEmulators } from './firebase'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import type { Bio, Campaign, Captive, Craft, CrewMember, Department, Logistics as LogisticsData, Member, NpcCard, Pick, Ship, StationId, Thread } from './model'
import type { CargoItem } from './rules/logistics'
import { GuestContext } from './guest'
import { useSample } from './sample'
import './App.css'

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  useEffect(() => onAuthStateChanged(auth, setUser), [])

  if (user === undefined) return <Splash>Connecting…</Splash>
  if (!user) return (
    <Splash>
      <SignIn />
      {useEmulators && <TestLogins />}
    </Splash>
  )
  // A fresh console for each person who signs in, so nothing carries over from the last one.
  return <Console key={user.uid} user={user} />
}

function Console({ user }: { user: User }) {
  const email = user?.email?.toLowerCase() ?? ''
  const member = useDoc<Member>(at(`members/${email || '_'}`), !!email)
  const ok = !!member
  const sample = useSample(member?.role === 'gm' || member?.role === 'guest')
  const campaign = useDoc<Campaign>(campaignPath, ok)
  const shipOn = ok && !!campaign?.modules?.ship
  const ship = useDoc<Ship>(at('ship/state'), shipOn)
  const departments = useCollection<Department>(at('departments'), shipOn)
  const crew = useCollection<CrewMember>(at('crew'), shipOn)
  const craft = useCollection<Craft>(at('craft'), shipOn)
  const logistics = useDoc<LogisticsData>(at('logistics/state'), shipOn)
  const cargo = useCollection<CargoItem>(at('cargo'), shipOn)
  const captives = useCollection<Captive>(at('captives'), shipOn)
  const isGM = member?.role === 'gm', guest = member?.role === 'guest'
  const threads = useThreads(isGM, ok)
  const picks = useCollection<Pick>(at('picks'), ok && !guest)
  const bios = useCollection<Bio>(at('characters'), ok)
  const npcs = useNpcs(isGM, email, ok)
  const npcCards = useCollection<NpcCard>(at('npcBios'), ok)
  const members = useCollection<Member>(at('members'), ok && isGM), mySheets = useSheets(false, email)
  const obligationOn = campaign?.modules?.obligation !== false
  const obligation = useDoc<PublicObligation>(at('settings/obligation'), ok)
  const syncing = useSyncing(campaignPath, ok)
  // The GM goes by one name in messages; everyone else by the name they're listed under.
  const chatName = isGM ? GM : member?.name ?? ''
  const chats = useChats(isGM, chatName, ok && !guest), people = useDoc<People>(at('settings/people'), ok && !guest)
  const [chatOpen, setChatOpen] = useState<string | null>(null)
  const drill = useDoc<{ active: boolean }>(at('gm/drill'), ok && member?.role === 'gm')
  const scenes = useSceneInfo(isGM, ok, bios, npcs), { live, fights, named, sceneOf } = scenes, fighting = Object.keys(fights).length > 0
  const loadedRound = useDoc<ShipRound>(at('combat/ship'), shipOn), savedRound = loadedRound ?? null
  const round = useMemo(() => savedRound && craft ? withWings(savedRound, craft) : savedRound, [savedRound, craft])
  // Undefined until it's known, so the panel isn't told a fight has ended while the page loads.
  const shipNow = !campaign ? undefined : !shipOn ? null : loadedRound && !craft ? undefined : loadedRound && round
  // A room's panel follows the scene on the table.
  useSendTable(isGM, campaign?.name, scenes.ready ? fights[live.on] ?? null : undefined, shipNow, craft, live.list[live.on]?.name, Object.entries(live.list[live.on]?.cast ?? {}).flatMap(([k, name]) => name || bios?.[k.replace('character:', '')]?.name || []))
  // Who can be given dice, and whose turn it is, depend on the scene the person rolling is in.
  const placeOf = useCallback((who: string) => { const id = named(who) ?? ''; return rollsIn(who, id, !!fights[id], round) }, [named, fights, round])
  const sidesOf = useCallback((who: string) => {
    const at = placeOf(who), ship = at === 'ship', cast = ship ? null : live.list[at]?.cast
    return sidesFrom(Object.values(bios ?? {}).map((b) => b.name), Object.values(npcCards ?? {}).map((c) => c.name),
      cast ? { characters: Object.entries(bios ?? {}).filter(([x]) => `character:${x}` in cast).map(([, b]) => b.name), npcs: Object.entries(cast).filter(([k]) => k.startsWith('npc:')).map(([, n]) => n) } : null,
      fights[at] ?? null, ship ? round : null, Object.values(departments ?? {}).map((d) => d.name))
  }, [placeOf, live, fights, bios, npcCards, round, departments])
  const momentFor = useCallback((who: string) => { const at = placeOf(who); return momentOf(fights[at] ?? null, at === 'ship' ? round : null) }, [fights, placeOf, round])
  const [view, setView] = useHashView()
  // What the Scenes page shows, when there's a choice.
  const [scale, setScale] = useState<'people' | 'ship' | null>(null)
  const shipFight = scale ? scale === 'ship' && (isGM || !!round) : !!round && !Object.keys(live.list).length
  const [sceneOpen, setSceneOpen] = useState<string | null>(null)
  const openFight = (s: 'people' | 'ship', scene?: string) => { setScale(s); if (scene) setSceneOpen(scene); setView('scenes') }
  useRedAlert(!!ship?.redAlert)
  const [gmStation, setGmStation] = useState<StationId>('gunnery')

  const [npcStart, setNpcStart] = useState<CrewMember | null>(null)
  const npcStarted = useCallback(() => setNpcStart(null), [])
  const [npcOpen, setNpcOpen] = useState<string | null>(null)
  // Counts up so that following a link opens that person even when their page is already showing.
  const [visit, setVisit] = useState(0)
  const [sheetStart, setSheetStart] = useState<string | null>(null)
  const sheetStarted = useCallback(() => setSheetStart(null), [])

  // In a fight, a name shows that person on the Scenes page; "Full" opens their own page.
  const [focus, setFocus] = useState<Focus | null>(null)
  const show = (person: Person) => { const at = sceneOf(keyOf(person)), e = at && fights[at]; if (e) { setFocus({ person, turn: turnKey(e) }); openFight('people', at) } else full(person) }
  const full = (p: Person) => {
    setVisit((n) => n + 1)
    if (p.kind === 'character') { setSheetStart(p.id); setView('characters') } else if (isGM) { setNpcOpen(p.id); setView('npcs') } else setView('squad')
  }

  const lent = isGM ? [] : Object.values(npcs ?? {})
  const views: View[] = [...(shipOn ? (guest ? ['bridge', 'roster', 'logistics'] : ['bridge', 'station', 'roster', 'logistics']) as View[] : []), 'characters', ...(isGM || round || Object.keys(live.list).length ? ['scenes'] as View[] : []), ...(isGM ? ['obligation', 'npcs', ...(shipOn ? ['ships'] : [])] as View[] : lent.length ? ['squad'] as View[] : []), 'notes', ...(guest ? [] : ['messages'] as View[]), 'threads', ...(isGM ? ['gm'] as View[] : [])]
  const news = waiting(chats ?? {}, chatName)
  // The scene picked, or else one they're in, or the one on the table.
  const sceneList = scenes.all?.list ?? live.list, runs = [...Object.keys(mySheets ?? {}).map((x) => `character:${x}`), ...(isGM ? [] : Object.keys(npcs ?? {})).map((x) => `npc:${x}`)]
  const mineIn = inOrder(live.list).filter(([, x]) => runs.some((k) => k in x.cast)).map(([x]) => x)
  const sceneShown = sceneOpen && sceneOpen in sceneList ? sceneOpen : mineIn.includes(live.on) || !mineIn.length ? live.on || inOrder<{ name: string; order: number }>(sceneList)[0]?.[0] || '' : mineIn[0]
  const phone = usePhone()
  // The pages each person uses most get a tab on phones; the rest go under More.
  const main = (isGM ? GM_TABS : guest ? GUEST_TABS : fighting || round ? FIGHT_TABS : PLAYER_TABS).filter((v) => views.includes(v)).slice(0, 4)
  const current: View = view && views.includes(view) ? view : phone ? main[0] ?? views[0] : views[0]

  if (member === undefined) return <Splash>Checking clearance…</Splash>
  if (!member) return <Splash><p>{user.email} isn't on this campaign's list. Ask the GM to add you.</p><button onClick={() => signOut(auth)}>Sign out</button></Splash>

  const me = { isGM, name: member.name, email, station: member.station ?? '' as const }
  return (
    <GuestContext.Provider value={guest}>
    <ScenesContext.Provider value={scenes}>
    <RollTable sidesOf={sidesOf} momentFor={momentFor} sceneFor={placeOf} guest={guest} fights={[...(fighting ? ['fight' as const] : []), ...(round ? ['ship' as const] : [])]} player={member.name} isGM={isGM} players={Object.values(members ?? {}).filter((m) => m.role === 'player').length}>
    <EncounterProvider isGM={isGM} player={member.name} email={email} npcs={npcs} bios={bios} cards={npcCards ?? {}}
      go={show}>
    <div className={`app ${phone ? 'phone' : ''}`}>
      <header className="topbar">
        <div className="brand">{phone && shipOn && ship ? ship.name : <>{campaign?.name ?? 'Campaign'} {shipOn && ship && <span>// {ship.name}</span>}</>}</div>
        <div className="who">
          {drill && <span className="sim" title="Only the GM sees this">SIMULATION</span>}
          {syncing && <span className="syncing" title="Showing the saved copy until the server answers">SYNCING…</span>}
          {ship?.redAlert && <span className="alert-badge" role="status">RED ALERT</span>}
          {ship?.combat.active && <span className="round">COMBAT · ROUND {ship.combat.round}</span>}
          {!phone && <><span>{[member.name, member.role === 'gm' ? 'GM' : guest ? 'Guest' : shipOn && member.station].filter(Boolean).join(' · ')}</span>
          <button onClick={() => signOut(auth)}>Sign out</button></>}
        </div>
      </header>
      <nav className="tabs">
        {!phone && views.map((v) => (
          <button key={v} className={current === v ? 'active' : ''} onClick={() => setView(v)}>{VIEW_LABEL[v]}{v === 'messages' && news > 0 && <i className="chat-count" aria-label={`${news} new`}>{news}</i>}</button>
        ))}
        {current === 'station' && isGM && (
          <select value={gmStation} onChange={(e) => setGmStation(e.target.value as StationId)}>
            {(Object.keys(STATIONS) as StationId[]).map((s) => <option key={s} value={s}>{STATIONS[s]}</option>)}
          </select>
        )}
      </nav>
      {guest && <div className="gm-message" role="note"><span>You're visiting as a guest. Look at anything you like: you can't change the campaign, and dice you roll are seen only by you.</span></div>}
      {current !== 'messages' && <ChatStrips chats={chats ?? {}} me={chatName} people={people} onOpen={(id) => { setChatOpen(id); setView('messages') }} />}
      {isGM && <PeopleEngine members={members} bios={bios} />}
      {isGM && <ConnectObsidian />}
      <DestinyCall />
      {shipOn && <Notices />}
      {inOrder(live.list).filter(([id]) => fights[id]).map(([id, s]) => <CombatStrip key={id} enc={fights[id]} scene={s.name} isGM={isGM} email={email} bios={bios ?? {}} lent={isGM ? {} : npcs ?? {}} onOpen={current === 'scenes' && !shipFight && id === sceneShown ? null : () => openFight('people', id)} />)}
      {round && <ShipStrip round={round} me={me} bios={bios ?? {}} onOpen={current === 'scenes' && shipFight ? null : () => openFight('ship')} />}
      {isGM && <><CareEngine /><PoisonEngine /><OpposedEngine /></>}
      {!isGM && !guest && <ToxinStrips email={email} names={bios ?? {}} />}
      {!isGM && !guest && !round && <RecoverStrips email={email} names={bios ?? {}} />}
      {round && isGM && <RepairEngine round={round} />}
      {current === 'scenes' && shipOn && (isGM || (round && Object.keys(live.list).length > 0)) && <nav className="tabs scale" aria-label="Scenes or ships"><button className={shipFight ? '' : 'active'} onClick={() => setScale('people')}>Scenes</button><button className={shipFight ? 'active' : ''} onClick={() => setScale('ship')}>Ships</button></nav>}
      {obligationOn && obligation?.session && <div className="gm-message" role="status"><b>Obligation:</b> {obligation.session}</div>}
      {lent.length > 0 && current !== 'squad' && !(fighting && current === 'scenes') && <div className="gm-message lent"><span>The GM has put you in charge of <b>{lent.map((n) => n.name).join(', ')}</b>.</span> <button onClick={() => setView('squad')}>Open</button></div>}
      {campaign === undefined ? <p className="loading">Loading campaign…</p>
        : current === 'threads' ? <Threads threads={threads ?? {}} picks={picks ?? {}} members={members} email={email} isGM={isGM} who={member.name} />
        : current === 'characters' ? <Characters guest={guest} sample={sample} key={visit} start={sheetStart} onStarted={sheetStarted} bios={bios} npcCards={npcCards ?? {}} members={members} email={email} isGM={isGM} who={member.name} morality={!!campaign?.modules?.morality} obligation={{ on: obligationOn, locked: obligationOn && !!obligation?.locked }} />
        : current === 'scenes' && shipFight ? (!round ? <div className="sheet"><section className="panel"><h2>Ship combat</h2><p className="muted">Officers take turns giving two orders each, and the teams carry them out. This starts the ship's round counter and clears the power tokens spent.</p><button className="primary" onClick={() => { startShip(member.name).catch((e) => alert(e.message)) }}>Start ship combat</button></section></div>
          : ship && departments && crew ? <ShipPage round={round} ship={ship} craft={craft ?? {}} departments={departments} crew={crew} bios={bios ?? {}} members={members ?? {}} me={me} /> : <p className="loading">Loading ship status…</p>)
        : current === 'scenes' ? <ScenesPage open={sceneShown} setOpen={setSceneOpen} isGM={isGM} who={member.name} email={email} npcs={npcs ?? {}} bios={bios ?? {}} members={members ?? {}} focus={focus} onShow={show} onFull={full} />
        : current === 'messages' ? <MessagesPage chats={chats ?? {}} me={chatName} people={people} open={chatOpen ?? (isGM || phone ? null : chatId(chatName, GM))} setOpen={setChatOpen} />
        : current === 'notes' ? <NotesPage email={email} isGM={isGM} who={member.name} members={members} />
        : current === 'obligation' && isGM ? (bios ? <ObligationPage bios={bios} on={obligationOn} morality={!!campaign?.modules?.morality} email={email} who={member.name} /> : <p className="loading">Loading characters…</p>)
        : current === 'npcs' && isGM ? (npcs ? <Npcs key={`${npcOpen} ${visit}`} first={npcOpen} npcs={npcs} members={members ?? {}} start={npcStart} onStarted={npcStarted} /> : <p className="loading">Loading NPCs…</p>)
        : current === 'ships' && isGM ? <Ships round={round} members={members ?? {}} onFight={() => openFight('ship')} />
        : current === 'squad' ? <Squad npcs={npcs ?? {}} />
        : current === 'gm' && isGM && (!shipOn || ship === null || (ship && departments && crew && craft))
          ? <GMPanel shipData={ship && departments && crew && craft ? { ship, departments, crew, craft } : null} hasShip={shipOn} campaignName={campaign?.name ?? 'Campaign'} members={members} who={member.name} />
        : !shipOn ? <p className="loading">This campaign has no ship module switched on.</p>
        : current === 'logistics' ? <Logistics logistics={logistics} cargo={cargo ?? {}} captives={captives ?? {}} isGM={isGM} who={member.name} />
        : !(ship && departments && crew && craft) ? <p className="loading">{ship === null ? 'No ship data yet.' : 'Loading ship status…'}</p>
        : current === 'roster' ? <RosterPage email={email} crew={crew} departments={departments} isGM={isGM} who={member.name}
            npcs={npcs ?? {}} bios={bios ?? {}} cards={npcCards ?? {}} onSheet={(id) => { setSheetStart(id); setView('characters') }} onStatblock={(c) => { setNpcStart(c); setView('npcs') }} />
        : current === 'station' ? (member.role === 'gm' || member.station
            ? <Station station={member.role === 'gm' ? gmStation : member.station!} ship={ship} departments={departments} crew={crew} canAct onOrders={round ? () => openFight('ship') : undefined}
                isGM={isGM} email={email} members={members ?? {}} bios={bios ?? {}} />
            : <p className="loading">You don't have a station yet. Ask the GM to assign one.</p>)
        : <BridgeBoard isGM={isGM} who={member.name} ship={ship} departments={departments} crew={crew} craft={craft} round={round} />}
    </div>
    </EncounterProvider>
    {phone && <PhoneTabs current={current} go={(id) => setView(id as View)} who={member.name} onSignOut={() => signOut(auth)}
      tabs={main.map((v) => ({ id: v, label: SHORT_LABEL[v] ?? VIEW_LABEL[v] }))} rest={views.filter((v) => !main.includes(v)).map((v) => ({ id: v, label: VIEW_LABEL[v], count: v === 'messages' ? news : 0 }))} />}
    </RollTable>
    </ScenesContext.Provider>
    </GuestContext.Provider>
  )
}

// Finds which sheets the person can open, only while the roster is on screen.
function RosterPage(props: Omit<React.ComponentProps<typeof Roster>, 'mine'>) {
  return <Roster {...props} mine={Object.keys(useSheets(props.isGM, props.email) ?? {})} />
}

function Splash({ children }: { children: React.ReactNode }) {
  return <main className="splash"><div className="brand">CAMPAIGN CONSOLE</div><div>{children}</div></main>
}

// Local testing only: sign in to the auth emulator as a fake GM or player, no Google account needed.
// These buttons never appear on the published site.
function TestLogins() {
  const as = (email: string) => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })))
  return (
    <p className="test-logins">
      Test database: <button onClick={() => as('gm@test.example')}>Test GM</button> <button onClick={() => as('gunner@test.example')}>Test Gunner</button> <button onClick={() => as('engineer@test.example')}>Test Engineer</button> <button onClick={() => as('guest@test.example')}>Test Guest</button> <button onClick={() => as('captain@test.example')}>Test Captain</button>
    </p>
  )
}

type View = 'bridge' | 'station' | 'roster' | 'logistics' | 'characters' | 'scenes' | 'obligation' | 'npcs' | 'ships' | 'squad' | 'notes' | 'messages' | 'threads' | 'gm'
const VIEW_LABEL: Record<View, string> = { bridge: 'Bridge', station: 'My station', roster: 'Crew roster', logistics: 'Logistics & brig', characters: 'Characters', scenes: 'Scenes', obligation: 'Obligation', npcs: 'NPCs', ships: 'Ships', squad: 'My squad', notes: 'Notes', messages: 'Messages', threads: 'Downtime threads', gm: 'GM control' }
const SHORT_LABEL: Partial<Record<View, string>> = { characters: 'Character', station: 'Station', squad: 'Squad', gm: 'GM' }
const PLAYER_TABS: View[] = ['characters', 'station', 'bridge', 'squad']
// During a fight, Scenes takes a tab and the rest move along to More.
const FIGHT_TABS: View[] = ['characters', 'scenes', 'station', 'squad', 'bridge']
const GUEST_TABS: View[] = ['characters', 'bridge', 'roster', 'notes']
const GM_TABS: View[] = ['gm', 'scenes', 'npcs', 'bridge']
const ALL_VIEWS = Object.keys(VIEW_LABEL)

// Players may only read OPEN and RESOLVED threads, so they ask for just those;
// a request that could include HIDDEN ones would be refused outright.
function useThreads(isGM: boolean, enabled: boolean) {
  const [data, setData] = useState<Record<string, Thread> | undefined>(undefined)
  useEffect(() => {
    if (!enabled) return
    const q = isGM ? collection(db, at('threads')) : query(collection(db, at('threads')), where('status', 'in', ['OPEN', 'RESOLVED']))
    return onSnapshot(q, (s) => { const out: Record<string, Thread> = {}; s.forEach((d) => { out[d.id] = d.data() as Thread }); setData(out) }, () => setData({}))
  }, [isGM, enabled])
  return data
}

// The open screen is kept in the page address (#station), so a reload stays on it.
// The page named in the address, or null when there is none and the default should show.
function useHashView(): [View | null, (v: View) => void] {
  const read = () => (ALL_VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : null) as View | null
  const [view, setViewState] = useState(read)
  useEffect(() => {
    const on = () => setViewState(read())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return [view, (v) => { location.hash = v; setViewState(v) }]
}
