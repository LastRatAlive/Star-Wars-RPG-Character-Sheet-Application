import { describe, expect, it } from 'vitest'
import { fill, marker, sections } from './blocks'
import { Console, decode, type Http, SignedOut } from './console'
import { plain, write } from './render'

const note = (inside = '') => `# My ship\n\nmine\n\n%% console:ship %%\n${inside}%% /console %%\n\nalso mine\n`

describe('sections in a note', () => {
  it('fills a section and leaves everything else alone', () => {
    expect(fill(note(), { ship: 'hull 3' }, 'today')).toBe(note('\nhull 3\n\n*Pulled from the console today*\n'))
  })
  it('replaces the old text', () => {
    const once = fill(note(), { ship: 'hull 3' }, 'today')
    expect(fill(once, { ship: 'hull 4' }, 'later')).toBe(note('\nhull 4\n\n*Pulled from the console later*\n'))
  })
  it('keeps the old date when nothing changed', () => {
    const once = fill(note(), { ship: 'hull 3' }, 'today')
    expect(fill(once, { ship: 'hull 3' }, 'later')).toBe(once)
  })
  it('fills several sections, and skips ones with no new text', () => {
    const text = marker('ship') + marker('crew') + marker('nope')
    const out = fill(text, { ship: 'S', crew: 'C' }, 'x')
    expect(out).toContain('%% console:ship %%\n\nS\n'); expect(out).toContain('%% console:crew %%\n\nC\n'); expect(out).toContain(marker('nope'))
  })
  it('reports a section with no closing line and never writes to it', () => {
    const text = '%% console:ship %%\nprecious\n'
    expect(sections(text)).toEqual({ names: [], broken: ['ship'] })
    expect(fill(text, { ship: 'S' }, 'x')).toBe(text)
    const two = `%% console:ship %%\nprecious\n${marker('crew')}`
    expect(sections(two)).toEqual({ names: ['crew'], broken: ['ship'] })
    expect(fill(two, { ship: 'S', crew: 'C' }, 'x')).toContain('precious')
  })
  it('ignores examples in code blocks', () => {
    const text = '```\n' + marker('ship') + '```\n'
    expect(sections(text).names).toEqual([]); expect(fill(text, { ship: 'S' }, 'x')).toBe(text)
  })
  it('keeps Windows line endings', () => {
    expect(fill('a\r\n%% console:ship %%\r\n%% /console %%\r\n', { ship: 'S' }, 'x')).not.toMatch(/[^\r]\n/)
  })
})

describe('text players wrote', () => {
  it('cannot close a section, add a link, run code or break a table', () => {
    const bad = plain('a\n%% /console %%\n[[x]] `dice: 1d6` <img> | b')
    expect(bad).not.toContain('\n'); expect(bad).not.toContain('%%')
    expect(bad).not.toMatch(/(^|[^\\])[[`<|]/)
  })
})

describe('reading the console', () => {
  const to = { token: 't1', key: 'k', project: 'p', campaign: 'c' }
  const reply = (over: Record<string, { status: number; json: unknown }> = {}) => {
    const calls: { url: string; method: string }[] = []
    const http: Http = async (o) => {
      calls.push(o)
      const hit = Object.entries(over).find(([k]) => o.url.includes(k))
      return hit ? hit[1] : o.url.includes('securetoken') ? { status: 200, json: { id_token: 'id', refresh_token: 't2' } }
        : o.url.includes('pageToken=n') ? { status: 200, json: { documents: [{ name: 'x/crew/b', fields: { n: { integerValue: '2' } } }] } }
        : { status: 200, json: { documents: [{ name: 'x/crew/a', fields: { n: { integerValue: '1' } } }], nextPageToken: 'n' } }
    }
    return { http, calls }
  }
  it('decodes every kind of value', () => {
    expect(decode({ mapValue: { fields: { a: { arrayValue: { values: [{ integerValue: '3' }, { booleanValue: false }, { nullValue: null }, { stringValue: '' }] } }, b: { arrayValue: {} }, c: { mapValue: {} } } } }))
      .toEqual({ a: [3, false, null, ''], b: [], c: {} })
  })
  it('follows pages, reads each record once, and only ever reads', async () => {
    const { http, calls } = reply(), kept: string[] = []
    const c = new Console(http, to, (t) => kept.push(t))
    expect(await Promise.all([c.all('crew'), c.all('crew')])).toEqual([{ a: { n: 1 }, b: { n: 2 } }, { a: { n: 1 }, b: { n: 2 } }])
    expect(calls).toHaveLength(3)
    expect(calls.filter((x) => x.method !== 'GET').every((x) => x.url.startsWith('https://securetoken.googleapis.com/'))).toBe(true)
    expect(kept).toEqual(['t2'])
  })
  it('says when the sign-in is over, and treats a missing record as none', async () => {
    await expect(new Console(reply({ securetoken: { status: 400, json: { error: { message: 'TOKEN_EXPIRED' } } } }).http, to, () => {}).one('ship/state')).rejects.toBeInstanceOf(SignedOut)
    await expect(new Console(reply({ securetoken: { status: 400, json: { error: { message: 'API key not valid' } } } }).http, to, () => {}).one('ship/state')).rejects.not.toBeInstanceOf(SignedOut)
    expect(await new Console(reply({ 'ship/state': { status: 404, json: {} } }).http, to, () => {}).one('ship/state')).toBeNull()
    await expect(new Console(reply({ crew: { status: 500, json: null } }).http, to, () => {}).all('crew')).rejects.toThrow('500')
  })
  it('has no text for a section that does not exist', async () => {
    const none = { one: async () => null, all: async () => ({}) }
    expect(await write(none, 'nope')).toBeUndefined(); expect(await write(none, 'constructor')).toBeUndefined()
    expect(await write(none, 'character:nobody')).toBeUndefined(); expect(await write(none, 'ship')).toContain('no ship')
  })
})
