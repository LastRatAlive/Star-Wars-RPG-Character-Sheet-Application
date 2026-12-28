import { type App, type Editor, FuzzySuggestModal, Notice, Plugin, PluginSettingTab, requestUrl, Setting, type TFile } from 'obsidian'
import type { Bio } from '../src/model'
import { fill, marker, sections } from './blocks'
import { type Connection, Console, type Http, SignedOut } from './console'
import { SECTION_TITLES, write } from './render'

const SECRET = 'campaign-console-sign-in'
const http: Http = async (o) => {
  const r = await requestUrl({ ...o, throw: false })
  let json: unknown = null
  try { json = r.json } catch { /* an error page rather than data */ }
  return { status: r.status, json }
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const newer = () => window.moment().format('D MMM YYYY, HH:mm')

export default class CampaignConsole extends Plugin {
  site = ''
  // The random code sent with the last Connect, so only an answer to it is accepted.
  #asked = ''
  #busy = false
  onConnected: () => void = () => {}

  async onload() {
    this.site = ((await this.loadData()) as { site?: string } | null)?.site ?? ''
    this.addSettingTab(new Settings(this.app, this))
    this.addRibbonIcon('refresh-cw', 'Pull from the campaign console', () => this.pull())
    this.addCommand({ id: 'pull', name: 'Pull from the console', callback: () => this.pull() })
    this.addCommand({ id: 'connect', name: 'Connect to the console', callback: () => this.connect() })
    this.addCommand({ id: 'insert', name: 'Insert a console section here', editorCallback: (editor) => this.insert(editor) })
    this.registerObsidianProtocolHandler('campaign-console', (p) => this.#connected(p))
  }

  connection(): Connection | null {
    try { return JSON.parse(this.app.secretStorage.getSecret(SECRET) || 'null') } catch { return null }
  }
  #save(c: Connection | null) { this.app.secretStorage.setSecret(SECRET, c ? JSON.stringify(c) : '') }
  disconnect() { this.#save(null) }

  async setSite(site: string) { this.site = site.trim(); await this.saveData({ site: this.site }) }

  connect() {
    let url: URL
    try { url = new URL(this.site) } catch { new Notice('Add the console\'s web address in the Campaign Console settings first.'); return }
    this.#asked = crypto.randomUUID()
    url.searchParams.set('obsidian', this.#asked)
    url.searchParams.set('vault', this.app.vault.getName())
    window.open(url.toString())
  }

  #connected(p: Record<string, string>) {
    if (!this.#asked || p.code !== this.#asked) { new Notice('That sign-in wasn\'t asked for from this vault. Use Connect in the Campaign Console settings.'); return }
    if (!p.token || !p.key || !/^[a-z0-9-]+$/.test(p.project ?? '') || !/^[\w-]+$/.test(p.campaign ?? '')) { new Notice('The console sent an incomplete sign-in. Try Connect again.'); return }
    this.#asked = ''
    this.#save({ token: p.token, key: p.key, project: p.project, campaign: p.campaign, ...(p.local === '1' && { local: true }) })
    new Notice('Connected to the campaign console.')
    this.onConnected()
  }

  #open(): Console | null {
    const c = this.connection()
    if (!c) { new Notice('Connect to the console first: Settings, then Campaign Console.'); return null }
    return new Console(http, c, (token) => this.#save({ ...c, token }))
  }

  async pull() {
    if (this.#busy) return
    const from = this.#open()
    if (!from) return
    this.#busy = true
    const progress = new Notice('Pulling from the console…', 0)
    try {
      const notes: { file: TFile; names: string[] }[] = [], problems: string[] = []
      for (const file of this.app.vault.getMarkdownFiles()) {
        const text = await this.app.vault.cachedRead(file)
        if (!/%%\s*console:/i.test(text)) continue
        const { names, broken } = sections(text)
        if (names.length) notes.push({ file, names })
        problems.push(...broken.map((b) => `${file.basename}: "${b}" has no closing line`))
      }
      if (!notes.length && !problems.length) { new Notice('No note has a console section yet. Open one and run "Insert a console section here".', 8000); return }
      // Work everything out before changing any note, so a failed read changes nothing.
      const bodies: Record<string, string> = {}
      await Promise.all([...new Set(notes.flatMap((n) => n.names))].map(async (name) => {
        const body = await write(from, name)
        if (body === undefined) problems.push(`The console has no "${name}"`)
        else bodies[name] = body
      }))
      let changed = 0
      for (const { file } of notes) {
        let was = ''
        const now = await this.app.vault.process(file, (text) => { was = text; return fill(text, bodies, newer()) })
        if (now !== was) changed++
      }
      new Notice([changed ? `Updated ${changed} ${changed === 1 ? 'note' : 'notes'} from the console.` : 'Your notes already match the console.', ...problems].join('\n'), problems.length ? 12000 : 5000)
    } catch (e) {
      if (e instanceof SignedOut) this.disconnect()
      new Notice(`Couldn't pull, so no sections were filled in. ${message(e)}`, 12000)
    } finally { progress.hide(); this.#busy = false }
  }

  async insert(editor: Editor) {
    const from = this.#open()
    if (!from) return
    try {
      const bios = await from.all<Bio>('characters')
      const choices = [...Object.entries(SECTION_TITLES).map(([name, title]) => ({ name, title })), ...Object.entries(bios).map(([id, b]) => ({ name: `character:${id}`, title: `Character: ${b.name}` }))]
      new Picker(this.app, choices, ({ name }) => {
        const { ch } = editor.getCursor()
        editor.replaceSelection(`${ch ? '\n\n' : ''}${marker(name)}`)
        new Notice('Section added. Pull from the console to fill it in.')
      }).open()
    } catch (e) { new Notice(message(e), 8000) }
  }
}

interface Choice { name: string; title: string }
class Picker extends FuzzySuggestModal<Choice> {
  #choices: Choice[]
  #pick: (c: Choice) => void
  constructor(app: App, choices: Choice[], pick: (c: Choice) => void) { super(app); this.#choices = choices; this.#pick = pick; this.setPlaceholder('What should this section show?') }
  getItems() { return this.#choices }
  getItemText(c: Choice) { return c.title }
  onChooseItem(c: Choice) { this.#pick(c) }
}

class Settings extends PluginSettingTab {
  #plugin: CampaignConsole
  constructor(app: App, plugin: CampaignConsole) { super(app, plugin); this.#plugin = plugin }
  hide() { this.#plugin.onConnected = () => {} }
  display() {
    const p = this.#plugin, on = !!p.connection()
    p.onConnected = () => this.display()
    this.containerEl.empty()
    new Setting(this.containerEl).setName('Console address').setDesc('The web page your campaign console opens on.')
      .addText((t) => t.setPlaceholder('https://…').setValue(p.site).onChange((v) => p.setSite(v)))
    new Setting(this.containerEl).setName(on ? 'Connected' : 'Not connected')
      .setDesc('Opens the console in your browser. Press Connect Obsidian there, signed in as the GM. The sign-in stays on this device, outside your vault.')
      .addButton((b) => b.setButtonText(on ? 'Connect again' : 'Connect').onClick(() => p.connect()))
      .addButton((b) => b.setButtonText('Disconnect').setDisabled(!on).onClick(() => { p.disconnect(); this.display() }))
    new Setting(this.containerEl).setName('Pull now').setDesc('Updates the console sections in your notes. Text outside those sections is never changed.')
      .addButton((b) => b.setButtonText('Pull').setDisabled(!on).onClick(() => p.pull()))
  }
}
