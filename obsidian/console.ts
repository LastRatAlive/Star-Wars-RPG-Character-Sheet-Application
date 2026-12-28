// Reads the campaign's records over the web. There is no code here that writes to the database.
export interface Connection {
  token: string // renews the GM's sign-in; kept in Obsidian's secret storage, never in the vault
  key: string
  project: string
  campaign: string
  local?: boolean // the test database on this computer
}
export type Http = (o: { url: string; method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string }) => Promise<{ status: number; json: unknown }>

export class SignedOut extends Error {}

type Value = Record<string, unknown>
export function decode(v: Value): unknown {
  const [kind, x] = Object.entries(v)[0] ?? ['nullValue', null]
  if (kind === 'nullValue') return null
  if (kind === 'integerValue' || kind === 'doubleValue') return Number(x)
  if (kind === 'arrayValue') return ((x as { values?: Value[] }).values ?? []).map(decode)
  if (kind === 'mapValue') return fields((x as { fields?: Record<string, Value> }).fields)
  return x
}
const fields = (f: Record<string, Value> = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]))

interface Doc { name: string; fields?: Record<string, Value> }

// One pull. Each record is read at most once, however many notes use it.
export class Console {
  #http: Http
  #to: Connection
  #onToken: (token: string) => void
  #id: Promise<string> | undefined
  #kept = new Map<string, Promise<unknown>>()

  constructor(http: Http, to: Connection, onToken: (token: string) => void) {
    this.#http = http; this.#to = to; this.#onToken = onToken
  }

  #signIn() {
    return this.#id ??= (async () => {
      const { token, key, local } = this.#to
      const r = await this.#http({
        url: `${local ? 'http://127.0.0.1:9099/' : 'https://'}securetoken.googleapis.com/v1/token?key=${encodeURIComponent(key)}`,
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(token)}`,
      })
      const got = (r.json ?? {}) as { id_token?: string; refresh_token?: string; error?: { message?: string } }
      if (/^(INVALID_REFRESH_TOKEN|TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND)/.test(got.error?.message ?? '')) throw new SignedOut('The console no longer accepts this sign-in. Connect again.')
      if (r.status !== 200 || !got.id_token) throw new Error(`Couldn't renew the sign-in (error ${r.status}).`)
      if (got.refresh_token && got.refresh_token !== token) this.#onToken(got.refresh_token)
      return got.id_token
    })()
  }

  async #get(path: string, query = '') {
    const { project, campaign, local } = this.#to
    const r = await this.#http({
      url: `${local ? 'http://127.0.0.1:8080' : 'https://firestore.googleapis.com'}/v1/projects/${project}/databases/(default)/documents/campaigns/${campaign}/${path}${query}`,
      method: 'GET', headers: { Authorization: `Bearer ${await this.#signIn()}` },
    })
    if (r.status === 404) return null
    if (r.status === 403) throw new Error('The console refused to share this. Connect with the GM\'s account.')
    if (r.status === 429) throw new Error('The console has used up today\'s free reads. Try again tomorrow.')
    if (r.status !== 200) throw new Error(`The console answered with error ${r.status}.`)
    return r.json
  }

  #once<T>(path: string, read: () => Promise<T>): Promise<T> {
    if (!this.#kept.has(path)) this.#kept.set(path, read())
    return this.#kept.get(path) as Promise<T>
  }

  one<T>(path: string) {
    return this.#once(path, async () => {
      const d = await this.#get(path) as Doc | null
      return d ? fields(d.fields) as T : null
    })
  }

  all<T>(path: string) {
    return this.#once(path, async () => {
      const out: Record<string, T> = {}
      let page = ''
      do {
        const r = await this.#get(path, `?pageSize=300${page && `&pageToken=${encodeURIComponent(page)}`}`) as { documents?: Doc[]; nextPageToken?: string }
        for (const d of r?.documents ?? []) out[d.name.slice(d.name.lastIndexOf('/') + 1)] = fields(d.fields) as T
        page = r?.nextPageToken ?? ''
      } while (page)
      return out
    })
  }
}
