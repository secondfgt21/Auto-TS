import type { Box } from '../types'

const dist = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])

interface Pixels {
  W: number
  H: number
  data: Uint8ClampedArray
}

function readPixels(img: HTMLImageElement): Pixels | null {
  const W = img.naturalWidth
  const H = img.naturalHeight
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0)
  return { W, H, data: ctx.getImageData(0, 0, W, H).data }
}

/** Warna dominan (kuantisasi 32 level) pada area persegi. */
function dominantColor(px: Pixels, x0: number, y0: number, x1: number, y1: number, skip?: Box): number[] {
  const counts = new Map<number, number>()
  const sx = Math.max(0, Math.floor(x0))
  const sy = Math.max(0, Math.floor(y0))
  const ex = Math.min(px.W - 1, Math.ceil(x1))
  const ey = Math.min(px.H - 1, Math.ceil(y1))
  for (let y = sy; y <= ey; y++) {
    for (let x = sx; x <= ex; x++) {
      if (skip && x >= skip.x && x <= skip.x + skip.w && y >= skip.y && y <= skip.y + skip.h) continue
      const i = (y * px.W + x) * 4
      const k = ((px.data[i] >> 5) << 6) | ((px.data[i + 1] >> 5) << 3) | (px.data[i + 2] >> 5)
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
  }
  let best = 0x1ff
  let bestN = -1
  counts.forEach((n, k) => {
    if (n > bestN) {
      best = k
      bestN = n
    }
  })
  return [((best >> 6) & 7) * 32 + 16, ((best >> 3) & 7) * 32 + 16, (best & 7) * 32 + 16]
}

/** Perluas persegi awal selama garis tepinya masih didominasi warna latar (berhenti di garis outline balon). */
function grow(
  px: Pixels,
  bg: number[],
  seed: Box,
  maxW: number,
  maxH: number,
  limit?: { l: number; t: number; r: number; b: number },
): Box {
  const { W, H, data } = px
  const isBg = (x: number, y: number) => {
    const i = (y * W + x) * 4
    return dist([data[i], data[i + 1], data[i + 2]], bg) < 90
  }
  const rowOk = (y: number, x0: number, x1: number) => {
    let n = 0
    let tot = 0
    for (let x = x0; x <= x1; x += 2) {
      tot++
      if (isBg(x, y)) n++
    }
    return n / Math.max(1, tot) >= 0.6
  }
  const colOk = (x: number, y0: number, y1: number) => {
    let n = 0
    let tot = 0
    for (let y = y0; y <= y1; y += 2) {
      tot++
      if (isBg(x, y)) n++
    }
    return n / Math.max(1, tot) >= 0.6
  }
  let l = Math.max(0, Math.round(seed.x))
  let t = Math.max(0, Math.round(seed.y))
  let r = Math.min(W - 1, Math.round(seed.x + seed.w))
  let b = Math.min(H - 1, Math.round(seed.y + seed.h))
  const lim = limit ?? { l: 0, t: 0, r: W - 1, b: H - 1 }
  const step = 2
  let grew = true
  while (grew) {
    grew = false
    if (l - step >= lim.l && r - l < maxW && colOk(l - step, t, b)) (l -= step), (grew = true)
    if (r + step <= lim.r && r - l < maxW && colOk(r + step, t, b)) (r += step), (grew = true)
    if (t - step >= lim.t && b - t < maxH && rowOk(t - step, l, r)) (t -= step), (grew = true)
    if (b + step <= lim.b && b - t < maxH && rowOk(b + step, l, r)) (b += step), (grew = true)
  }
  return { x: l, y: t, w: r - l, h: b - t }
}

const rgb = (c: number[]) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`

/** Deteksi area balon dari titik ketuk: warna latar dominan + perluasan sampai menabrak garis tepi. */
export function detectBubble(img: HTMLImageElement, px0: number, py0: number, inset = 0.06): { box: Box; color: string } {
  const W = img.naturalWidth
  const H = img.naturalHeight
  const fallbackW = W * 0.18
  const fallbackH = H * 0.09
  const fb = (): { box: Box; color: string } => ({
    box: { x: Math.max(0, px0 - fallbackW / 2), y: Math.max(0, py0 - fallbackH / 2), w: fallbackW, h: fallbackH },
    color: '#ffffff',
  })
  const px = readPixels(img)
  if (!px) return fb()
  const R = Math.round(Math.min(W, H) * 0.03) + 6
  const bg = dominantColor(px, px0 - R, py0 - R, px0 + R, py0 + R)
  const x = Math.round(Math.min(W - 1, Math.max(0, px0)))
  const y = Math.round(Math.min(H - 1, Math.max(0, py0)))
  const g = grow(px, bg, { x, y, w: 0, h: 0 }, W * 0.45, H * 0.4)
  if (g.w < 40 || g.h < 30) return fb()
  return {
    box: { x: g.x + g.w * inset, y: g.y + g.h * inset, w: g.w * (1 - inset * 2), h: g.h * (1 - inset * 2) },
    color: rgb(bg),
  }
}

/**
 * Perluas kotak teks hasil OCR ke interior balon: hampir sampai garis tepi dalam balon,
 * tanpa menabrak outline hitam, dan kembalikan warna dominan interior untuk menutup sisa huruf.
 */
export function expandInterior(img: HTMLImageElement, text: Box): { box: Box; color: string } {
  const px = readPixels(img)
  if (!px) return { box: text, color: '#ffffff' }
  const ring = Math.max(6, Math.round(Math.min(text.w, text.h) * 0.35))
  // warna interior: area sekitar teks (tanpa kotak teks itu sendiri) agar tidak bercampur warna huruf
  const bg = dominantColor(px, text.x - ring, text.y - ring, text.x + text.w + ring, text.y + text.h + ring, text)
  const limit = {
    l: Math.max(0, text.x - text.w * 0.6),
    t: Math.max(0, text.y - text.h * 1.2),
    r: Math.min(px.W - 1, text.x + text.w * 1.6),
    b: Math.min(px.H - 1, text.y + text.h * 2.2),
  }
  const g = grow(px, bg, text, text.w * 2.4, text.h * 3.6, limit)
  // sisakan margin kecil dari garis tepi agar outline balon tidak tertimpa
  const m = Math.max(2, Math.round(Math.min(g.w, g.h) * 0.03))
  const box: Box = { x: g.x + m, y: g.y + m, w: Math.max(text.w, g.w - m * 2), h: Math.max(text.h, g.h - m * 2) }
  // pastikan tetap menutup teks asli
  const x0 = Math.min(box.x, text.x)
  const y0 = Math.min(box.y, text.y)
  const x1 = Math.max(box.x + box.w, text.x + text.w)
  const y1 = Math.max(box.y + box.h, text.y + text.h)
  return { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, color: rgb(bg) }
}
