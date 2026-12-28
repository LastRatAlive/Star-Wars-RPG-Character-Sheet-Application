// The part of a note the plugin looks after sits between two marker lines, which Obsidian hides
// when reading:
//   %% console:ship %%
//   ...
//   %% /console %%
// Everything outside the markers is the GM's own and is never touched.
const START = /^%%\s*console:([a-z0-9:-]+)\s*%%\s*$/i
const END = /^%%\s*\/console\s*%%\s*$/i
const FENCE = /^\s*(```|~~~)/

export const marker = (name: string) => `%% console:${name} %%\n%% /console %%\n`

interface Found { name: string; from: number; to: number } // line numbers of the two markers

function scan(lines: string[]) {
  const found: Found[] = [], broken: string[] = []
  let open: { name: string; from: number } | null = null, fence = ''
  lines.forEach((line, i) => {
    const f = FENCE.exec(line)?.[1]
    if (!open && f) { fence = fence ? (fence === f ? '' : fence) : f; return }
    if (fence) return // an example in a code block isn't a real marker
    const start = START.exec(line)
    if (start) { if (open) broken.push(open.name); open = { name: start[1].toLowerCase(), from: i } }
    else if (END.test(line) && open) { found.push({ ...open, to: i }); open = null }
  })
  if (open) broken.push((open as { name: string }).name)
  return { found, broken }
}

// Sections with no closing line are reported and left alone, so nothing below them can be lost.
export function sections(text: string) {
  const { found, broken } = scan(text.split(/\r?\n/))
  return { names: found.map((f) => f.name), broken }
}

const STAMP = /^\*Pulled from the console .*\*$/

// Fills in each section there is new text for. A section whose content is the same keeps its old
// date, so a pull that changes nothing leaves the note alone. The blank line after the marker is
// needed: without it Obsidian shows a table as plain text.
export function fill(text: string, bodies: Record<string, string>, stamp: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  for (const f of scan(lines).found.reverse()) {
    const body = bodies[f.name]
    if (body === undefined) continue
    const old = lines.slice(f.from + 1, f.to).filter((l) => !STAMP.test(l)).join('\n').trim()
    if (old === body.trim()) continue
    lines.splice(f.from + 1, f.to - f.from - 1, '', ...body.trim().split('\n'), '', `*Pulled from the console ${stamp}*`)
  }
  return lines.join(eol)
}
