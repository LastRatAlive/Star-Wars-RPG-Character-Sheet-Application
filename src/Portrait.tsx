import { useEffect, useRef, useState } from 'react'
import { BottomSheet } from './BottomSheet'
import { usePhone } from './usePhone'
import { ART_LIMIT, ART_SIZE, drag, initials, isArt, minZoom, place, START, zoomTo, type Frame } from './rules/portrait'

type Size = 'tiny' | 'mid' | 'large'

// A picture, or initials until there is one. With onChange a tap opens the picker; without it a
// tap shows the picture larger.
export function Portrait({ name, art, size = 'mid', onChange, note }: { name: string; art?: string; size?: Size; onChange?: (art: string) => Promise<unknown>; note?: string }) {
  const [open, setOpen] = useState(false)
  const good = isArt(art)
  const face = good ? <img src={art} alt="" /> : <span aria-hidden>{initials(name)}</span>
  const cls = `portrait ${size} ${good ? 'has-art' : ''}`
  if (size === 'tiny' || (!onChange && !good)) return <span className={cls}>{face}</span>
  return <>
    <button className={cls} aria-label={onChange ? `${good ? 'Change' : 'Add'} the picture of ${name}` : `See ${name}`} title={onChange ? (good ? 'Change picture' : 'Add a picture') : ''} onClick={() => setOpen(true)}>{face}{onChange && !good && <small>Add picture</small>}</button>
    {open && (onChange ? <Picker name={name} art={good ? art : ''} note={note} onSave={onChange} onClose={() => setOpen(false)} />
      : <BottomSheet title={name} onClose={() => setOpen(false)}><img className="art-full" src={art} alt={name} /></BottomSheet>)}
  </>
}

const load = (file: File) => new Promise<HTMLImageElement>((ok, no) => {
  const url = URL.createObjectURL(file), img = new Image()
  img.onload = () => ok(img)
  img.onerror = () => { URL.revokeObjectURL(url); no(new Error("That file couldn't be opened as a picture. Try a JPG or PNG.")) }
  img.src = url
})

function paint(canvas: HTMLCanvasElement, img: HTMLImageElement, f: Frame) {
  const c = canvas.getContext('2d')!
  const p = place(img.naturalWidth, img.naturalHeight, canvas.width, f)
  c.fillStyle = '#0b1118'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.imageSmoothingQuality = 'high'
  c.drawImage(img, p.x, p.y, p.w, p.h)
}

// Shrinks to the saved size. Safari can't write WebP and gives PNG instead, so it gets JPEG.
function finish(img: HTMLImageElement, f: Frame) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = ART_SIZE
  paint(canvas, img, f)
  const type = canvas.toDataURL('image/webp', 0.8).startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'
  for (let q = 0.85; q > 0.2; q -= 0.1) {
    const out = canvas.toDataURL(type, q)
    if (out.length <= ART_LIMIT * 0.75) return out
  }
  throw new Error("That picture wouldn't shrink enough. Try another one.")
}

function Picker({ name, art, note, onSave, onClose }: { name: string; art: string; note?: string; onSave: (art: string) => Promise<unknown>; onClose: () => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [f, setF] = useState<Frame>(START)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null), input = useRef<HTMLInputElement>(null), phone = usePhone()
  const held = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => { if (img && canvas.current) paint(canvas.current, img, f) }, [img, f])
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.src) }, [img])
  const w = img?.naturalWidth ?? 1, h = img?.naturalHeight ?? 1
  const choose = (file: File | undefined) => { if (!file) return; setError(''); load(file).then((i) => { setImg(i); setF(START) }, (e) => setError(e.message)) }
  // Dropping or pasting a picture works even where the browser's file window won't open.
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault()
    const drop = (e: DragEvent) => {
      e.preventDefault()
      const file = e.dataTransfer?.files[0]
      if (file) choose(file); else setError('Save that picture to your computer first, then drag the file here.')
    }
    const paste = (e: ClipboardEvent) => { const file = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (file) { e.preventDefault(); choose(file) } }
    window.addEventListener('dragover', over); window.addEventListener('drop', drop); window.addEventListener('paste', paste)
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); window.removeEventListener('paste', paste) }
  }, [])
  const save = async (make: () => string) => {
    setBusy(true); setError('')
    try { await onSave(make()); onClose() } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  const step = (dx: number, dy: number) => setF((now) => drag(w, h, 100, now, dx, dy))
  return (
    <BottomSheet title={`Picture of ${name}`} onClose={onClose} footer={<div className="row">
      {img && <button className="primary" disabled={busy} onClick={() => save(() => finish(img, f))}>{busy ? 'Saving…' : 'Save picture'}</button>}
      {!img && art && <button disabled={busy} onClick={() => save(() => '')}>Remove picture</button>}
    </div>}>
      <div className="art-picker">
        {img ? <>
          <canvas ref={canvas} width={ART_SIZE} height={ART_SIZE} className="art-full" tabIndex={0} role="img" aria-label="Drag to position the picture, or use the arrow keys"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); held.current = { x: e.clientX, y: e.clientY } }}
            onPointerMove={(e) => { const was = held.current; if (!was) return; held.current = { x: e.clientX, y: e.clientY }; const size = e.currentTarget.clientWidth; setF((now) => drag(w, h, size, now, e.clientX - was.x, e.clientY - was.y)) }}
            onPointerUp={() => { held.current = null }} onPointerCancel={() => { held.current = null }}
            onKeyDown={(e) => { const d = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, -3], ArrowDown: [0, 3] }[e.key]; if (d) { e.preventDefault(); step(d[0], d[1]) } }} />
          <label className="art-zoom">Zoom <input type="range" min={minZoom(w, h)} max={4} step={0.01} value={f.zoom} onChange={(e) => { const z = +e.target.value; setF((now) => zoomTo(w, h, now, z)) }} /></label>
          <p className="muted">Drag the picture to position it.</p>
        </> : art && <img className="art-full" src={art} alt={name} />}
        <button className="file-button" onClick={() => input.current?.click()}>{img || art ? 'Choose another picture' : 'Choose a picture'}</button>
        <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp,image/gif" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
        {!phone && <p className="muted">Or drag a picture file onto this page, or copy a picture and press {/Mac/.test(navigator.platform) ? 'Cmd' : 'Ctrl'}+V.</p>}
        {note && <p className="muted">{note}</p>}
        {error && <p className="bad-text" role="alert">{error}</p>}
      </div>
    </BottomSheet>
  )
}
