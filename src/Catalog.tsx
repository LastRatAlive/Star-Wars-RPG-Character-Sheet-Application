import { useEffect, useState } from 'react'
import { canBuy, type CatalogGear, type CatalogWeapon, countOf, isFree, limitOf, priceText, search } from './rules/catalog'
import type { SkillInfo } from './rules/character'
import { setInArmory, setLimit } from './actions'
import { loadCatalog, useArmory } from './useCharacters'

const SHOWN = 40
const ARMORY = '*armory'
const signed = (w: CatalogWeapon) => (w.damage === null ? '–' : w.addBrawn && w.damage >= 0 ? `+${w.damage}` : w.damage)

interface Shared<T> {
  isGM: boolean
  who: string
  onAdd: (item: T) => void
  onBuy?: (item: T) => void // left out where there are no credits to spend
  credits?: number
  held?: { name: string; quantity?: number }[] // what the character has already
  onBlank?: () => void // left out where only listed items are allowed
  onClose: () => void
}

function Catalog<T extends CatalogWeapon | CatalogGear>({ part, noun, groups, groupOf, summary, details, isGM, who, onAdd, onBuy, credits = 0, held = [], onBlank, onClose }: Shared<T> & {
  part: 'weapons' | 'gear'; noun: string; groups: (list: T[]) => [string, string][]; groupOf: (x: T) => string; summary: (x: T) => string; details: (x: T) => React.ReactNode
}) {
  const [list, setList] = useState<T[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<string | null>(null) // null: not chosen yet
  const [open, setOpen] = useState<T | null>(null)
  const [added, setAdded] = useState('')
  useEffect(() => { loadCatalog<T>(part).then(setList).catch((e) => setError(e.message)) }, [part])
  const armory = useArmory()
  const issued = armory?.[part] ?? []
  // Characters start with what's in the armory. NPCs don't draw from it, so theirs starts with everything.
  const shown = group ?? (onBuy && issued.length ? ARMORY : '')
  const inGroup = (x: T) => !shown || (shown === ARMORY ? issued.includes(x.name) : groupOf(x) === shown)
  const ready = list && armory
  const found = search(ready ? list : [], q, inGroup)
  const stock = (x: T, on: boolean) => { setInArmory(who, part, x.name, on).catch((e) => setError(e.message)) }
  const most = (x: T) => limitOf(armory?.limits, x.name)
  const full = (x: T) => !isGM && countOf(held, x.name) >= (most(x) ?? Infinity)
  const take = (x: T, how: (x: T) => void) => { how(x); setAdded(x.name); setOpen(null) }
  return (
    <div className="catalog">
      <div className="catalog-top">
        <input aria-label={`Search ${noun}`} placeholder={`Search ${noun}`} value={q} onChange={(e) => { setQ(e.target.value); setOpen(null); setAdded('') }} />
        <select aria-label="Type" value={shown} onChange={(e) => { setGroup(e.target.value); setOpen(null); setAdded('') }}>{(isGM || issued.length > 0) && <option value={ARMORY}>Armory (free)</option>}<option value="">All types</option>{groups(list ?? []).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {onBlank && <button onClick={onBlank}>Make your own</button>}<button onClick={onClose}>Done</button>
      </div>
      <p className={error ? 'bad-text' : 'muted'} role="status">{error ? `Something went wrong: ${error}` : !ready ? 'Loading…' : added ? `Added ${added}.` : found.length === 0 && shown === ARMORY ? (issued.length ? 'Nothing in the armory matches.' : 'The armory is empty. Open any item to put it in.') : found.length === 0 ? 'Nothing matches. You can make your own instead.' : `${found.length} found${found.length > SHOWN ? `, showing the first ${SHOWN}` : ''}`}</p>
      {ready && found.length === 0 && shown && <button onClick={() => setGroup('')}>Search everything</button>}
      <div className="catalog-list">
        {found.slice(0, SHOWN).map((x) => (
          <div key={x.name} className={open === x ? 'catalog-item open' : 'catalog-item'}>
            <button className="catalog-row" aria-expanded={open === x} onClick={() => { setOpen(open === x ? null : x); setAdded('') }}><span>{x.name}</span><small className="muted">{issued.includes(x.name) && <span className="ok-text">Armory · </span>}{summary(x)}</small></button>
            {open === x && <div className="catalog-open">
              {details(x)}
              <p className="muted">{!isGM && issued.includes(x.name) ? 'Free from the armory' : priceText(x)}{x.rarity !== null && ` · rarity ${x.rarity}`}{most(x) !== undefined && ` · each player can carry ${most(x)}`}</p>
              {full(x) && <p className="warn-text">You have {countOf(held, x.name)}, so you can't carry any more.</p>}
              <div className="row wrap">{isFree(x, issued, isGM) && <button className="primary" disabled={full(x)} onClick={() => take(x, onAdd)}>{!onBuy ? 'Add' : isGM ? 'Add for free' : 'Take it'}</button>}
                {!isFree(x, issued, isGM) && x.price === null && <span className="muted">Ask the GM for this one.</span>}
                {onBuy && x.price !== null && (isGM || !isFree(x, issued, isGM)) && <button disabled={full(x) || !canBuy({ credits }, x)} onClick={() => take(x, onBuy)}>{canBuy({ credits }, x) ? `Buy for ${x.price.toLocaleString('en-US')}` : 'Not enough credits'}</button>}
                {isGM && onBuy && <button onClick={() => stock(x, !issued.includes(x.name))}>{issued.includes(x.name) ? 'Take out of armory' : 'Put in armory'}</button>}
                {isGM && onBuy && <label>Each player can carry <select value={most(x) ?? ''} onChange={(e) => { setLimit(who, x.name, e.target.value ? +e.target.value : null).catch((err) => setError(err.message)) }}>
                  <option value="">Any number</option>{[...new Set([1, 2, 3, 4, 5, 6, 8, 10, ...(most(x) ? [most(x)!] : [])])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}</div>
            </div>}
          </div>
        ))}
      </div>
    </div>
  )
}

export function WeaponCatalog({ skills, ...rest }: Shared<CatalogWeapon> & { skills: Record<string, SkillInfo> }) {
  const name = (k: string) => skills[k]?.name ?? 'Other'
  return <Catalog<CatalogWeapon> {...rest} part="weapons" noun="weapons" groupOf={(w) => w.skill}
    groups={(l) => [...new Set(l.map((w) => w.skill))].map((k): [string, string] => [k, name(k)]).sort((a, b) => a[1].localeCompare(b[1]))}
    summary={(w) => `${name(w.skill)} · dmg ${signed(w)} · crit ${w.crit ?? '–'} · ${w.range}`}
    details={(w) => <p>{w.qualities || 'No special qualities'} · encumbrance {w.encumbrance}</p>} />
}

export function GearCatalog(props: Shared<CatalogGear>) {
  return <Catalog<CatalogGear> {...props} part="gear" noun="armor and gear" groupOf={(g) => g.kind}
    groups={(l) => [...new Set(l.map((g) => g.kind))].sort().map((k) => [k, k])}
    summary={(g) => [g.kind, (g.soak > 0 || g.defense > 0) && `soak ${g.soak} · defense ${g.defense}`].filter(Boolean).join(' · ')}
    details={(g) => <p>Encumbrance {g.encumbrance}<RulesLink href={g.link} /></p>} />
}

export function RulesLink({ href }: { href?: string }) {
  return href?.startsWith('https://') ? <> · <a href={href} target="_blank" rel="noreferrer">Full rules</a></> : null
}
