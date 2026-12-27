import { describe, expect, it } from 'vitest'
import { ART_LIMIT, drag, initials, isArt, minZoom, place, START, zoomTo } from './portrait'

describe('portraits', () => {
  it('accepts only small pictures made by the app', () => {
    expect(isArt('data:image/webp;base64,AAAA')).toBe(true)
    expect(isArt('data:image/jpeg;base64,/9j/4A==')).toBe(true)
    for (const bad of ['', undefined, 'https://example.com/a.png', 'data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', 'data:image/webp;base64,AA"x', `data:image/webp;base64,${'A'.repeat(ART_LIMIT)}`]) expect(isArt(bad)).toBe(false)
  })
  it('falls back to initials', () => {
    expect([initials('Jo Smith'), initials('R2-D2'), initials(' Ann  Lee Fox'), initials('')]).toEqual(['JS', 'RD', 'AL', ''])
  })
  it('fills the square from the middle, or shows the whole picture', () => {
    expect(place(200, 100, 100, START)).toEqual({ x: -50, y: 0, w: 200, h: 100 })
    expect(place(200, 100, 100, { ...START, zoom: minZoom(200, 100) })).toEqual({ x: 0, y: 25, w: 100, h: 50 })
  })
  it('follows a drag and stops at the edges', () => {
    const moved = drag(200, 100, 100, START, 20, 30)
    expect(place(200, 100, 100, moved).x).toBeCloseTo(-30)
    expect(place(200, 100, 100, moved).y).toBeCloseTo(0)
    expect(place(200, 100, 100, drag(200, 100, 100, START, 500, 0)).x).toBeCloseTo(0)
    expect(place(200, 100, 100, drag(200, 100, 100, START, -500, 0)).x).toBeCloseTo(-100)
  })
  it('keeps the zoom in range', () => {
    expect(zoomTo(200, 100, START, 0.1).zoom).toBe(0.5)
    expect(zoomTo(200, 100, START, 9).zoom).toBe(4)
  })
})
