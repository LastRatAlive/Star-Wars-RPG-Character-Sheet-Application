// Portraits are small square pictures kept as text on the record they belong to, so whoever can
// read the record sees the picture and nobody else does.
export const ART_SIZE = 320 // pixels each way
export const ART_LIMIT = 60000 // characters; the access rules refuse more

// Only pictures the app made itself. Anything else, such as a web address, is ignored.
export const isArt = (s: unknown): s is string => typeof s === 'string' && s.length <= ART_LIMIT && /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s)

export const initials = (name: string) => name.split(/[\s-]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

// How the chosen picture sits in the square. Zoom 1 fills the square; x and y run from -1 to 1,
// one edge of the picture to the other.
export interface Frame { zoom: number; x: number; y: number }
export const START: Frame = { zoom: 1, x: 0, y: 0 }

// The smallest zoom that still shows the whole picture.
export const minZoom = (w: number, h: number) => Math.min(w, h) / Math.max(w, h)

// Where to draw a picture of w by h in a square of the given size. A side shorter than the square is centered.
export function place(w: number, h: number, size: number, f: Frame) {
  const scale = (size / Math.min(w, h)) * f.zoom
  const dw = w * scale, dh = h * scale
  const along = (d: number, p: number) => (d <= size ? (size - d) / 2 : ((size - d) / 2) * (1 + p))
  return { x: along(dw, f.x), y: along(dh, f.y), w: dw, h: dh }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
export const zoomTo = (w: number, h: number, f: Frame, zoom: number): Frame => ({ ...f, zoom: clamp(zoom, minZoom(w, h), 4) })

// Moves the picture by a drag of dx, dy, in the same units as size.
export function drag(w: number, h: number, size: number, f: Frame, dx: number, dy: number): Frame {
  const p = place(w, h, size, f)
  const move = (d: number, at: number, by: number) => (d <= size + 0.01 ? at : clamp(at - (2 * by) / (d - size), -1, 1))
  return { ...f, x: move(p.w, f.x, dx), y: move(p.h, f.y, dy) }
}
