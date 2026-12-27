import { useEffect, useState } from 'react'
import { canBuy, type CatalogGear, type CatalogWeapon, priceText, search } from './rules/catalog'
import type { SkillInfo } from './rules/character'
import { loadCatalog } from './useCharacters'

const SHOWN = 40
const signed = (w: CatalogWeapon) => (w.damage === null ? '–' : w.addBrawn && w.damage >= 0 ? `+${w.damage}` : w.damage)

interface Shared<T> {
  onAdd: (item: T) => void
  onBuy?: (item: T) => void // left out where there are no credits to spend
  credits?: number
  onBlank: () => void
  onClose: () => void
}

function Catalog<T extends CatalogWeapon | CatalogGear>({ part, noun, groups, groupOf, summary, details, onAdd, onBuy, credits = 0, onBlank, onClose }: Shared<T> & {
  part: 'weapons' | 'gear'; noun: string; groups: (list: T[]) => [string, string][]; groupOf: (x: T) => string; summary: (x: T) => string; details: (x: T) => React.ReactNode
}) {
  const [list, setList] = useState<T[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('')
  const [open, setOpen] = useState<T | null>(null)
  const [added, setAdded] = useState('')
  useEffect(() => { loadCatalog<T>(part).then(setList).catch((e) => setError(e.message)) }, [part])
  const found = search(list ?? [], q, (x) => !group || groupOf(x) === group)
  const take = (x: T, how: (x: T) => void) => { how(x); setAdded(x.name); setOpen(null) }
  return (
    <div className="catalog">
      <div className="catalog-top">
        <input aria-label={`Search ${noun}`} placeholder={`Search ${noun}`} value={q} onChange={(e) => { setQ(e.target.value); setOpen(null); setAdded('') }} />
        <select aria-label="Type" value={group} onChange={(e) => { setGroup(e.target.value); setOpen(null); setAdded('') }}><option value="">All types</option>{groups(list ?? []).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button onClick={onBlank}>Make your own</button><button onClick={onClose}>Done</button>
      </div>
      <p className={error ? 'bad-text' : 'muted'} role="status">{error ? `Couldn't load the list: ${error}` : !list ? 'Loading…' : added ? `Added ${added}.` : found.length === 0 ? 'Nothing matches. You can make your own instead.' : `${found.length} found${found.length > SHOWN ? `, showing the first ${SHOWN}` : ''}`}</p>
      <div className="catalog-list">
        {found.slice(0, SHOWN).map((x) => (
          <div key={x.name} className={open === x ? 'catalog-item open' : 'catalog-item'}>
            <button className="catalog-row" aria-expanded={open === x} onClick={() => { setOpen(open === x ? null : x); setAdded('') }}><span>{x.name}</span><small className="muted">{summary(x)}</small></button>
            {open === x && <div className="catalog-open">
              {details(x)}
              <p className="muted">{priceText(x)}{x.rarity !== null && ` · rarity ${x.rarity}`}</p>
              <div className="row wrap"><button className="primary" onClick={() => take(x, onAdd)}>{onBuy ? 'Add for free' : 'Add'}</button>
                {onBuy && x.price !== null && x.price > 0 && <button disabled={!canBuy({ credits }, x)} onClick={() => take(x, onBuy)}>{canBuy({ credits }, x) ? `Buy for ${x.price.toLocaleString('en-US')}` : 'Not enough credits'}</button>}</div>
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
