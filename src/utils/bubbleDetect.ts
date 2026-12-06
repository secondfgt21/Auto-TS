import type { Box } from '../types'

const dist = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])

/** Deteksi area balon dari titik ketuk: warna latar dominan + perluasan sampai menabrak garis tepi. */
export function detectBubble(img: HTMLImageElement, px: number, py: number): { box: Box; color: string } {
  const W = img.naturalWidth
  const H = img.naturalHeight
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })
  const fallbackW = W * 0.18
  const fallbackH = H * 0.09
  const fb = (): { box: Box; color: string } => ({
    box: { x: Math.max(0, px - fallbackW / 2), y: Math.max(0, py - fallbackH / 2), w: fallbackW, h: fallbackH },
    color: '#ffffff',
  })
  if (!ctx) return fb()
  ctx.drawImage(img, 0, 0)
  const R = Math.round(Math.min(W, H) * 0.03) + 6
  const sx = Math.max(0, Math.round(px - R))
  const sy = Math.max(0, Math.round(py - R))
  const sw = Math.min(W - sx, R * 2)
  const sh = Math.min(H - sy, R * 2)
  if (sw < 2 || sh < 2) return fb()
  const d = ctx.getImageData(sx, sy, sw, sh).data
  // warna dominan (kuantisasi 32 level)
  const counts = new Map<number, number>()
  for (let i = 0; i < d.length; i += 4) {
    const k = ((d[i] >> 5) << 6) | ((d[i + 1] >> 5) << 3) | (d[i + 2] >> 5)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  let best = 0
  let bestN = -1
  counts.forEach((n, k) => {
    if (n > bestN) {
      best = k
      bestN = n
    }
  })
  const bg = [((best >> 6) & 7) * 32 + 16, ((best >> 3) & 7) * 32 + 16, (best & 7) * 32 + 16]
  const img2 = ctx.getImageData(0, 0, W, H).data
  const isBg = (x: number, y: number) => {
    const i = (y * W + x) * 4
    return dist([img2[i], img2[i + 1], img2[i + 2]], bg) < 90
  }
  const rowOk = (y: number, x0: number, x1: number) => {
    let n = 0
    for (let x = x0; x <= x1; x += 2) if (isBg(x, y)) n++
    return n / (((x1 - x0) >> 1) + 1) >= 0.6
  }
  const colOk = (x: number, y0: number, y1: number) => {
    let n = 0
    for (let y = y0; y <= y1; y += 2) if (isBg(x, y)) n++
    return n / (((y1 - y0) >> 1) + 1) >= 0.6
  }
  const x = Math.round(Math.min(W - 1, Math.max(0, px)))
  const y = Math.round(Math.min(H - 1, Math.max(0, py)))
  let l = x
  let r = x
  let t = y
  let b = y
  const maxW = W * 0.45
  const maxH = H * 0.4
  const step = 3
  let grew = true
  while (grew) {
    grew = false
    if (l - step >= 0 && r - l < maxW && colOk(l - step, t, b)) (l -= step), (grew = true)
    if (r + step < W && r - l < maxW && colOk(r + step, t, b)) (r += step), (grew = true)
    if (t - step >= 0 && b - t < maxH && rowOk(t - step, l, r)) (t -= step), (grew = true)
    if (b + step < H && b - t < maxH && rowOk(b + step, l, r)) (b += step), (grew = true)
  }
  const w = r - l
  const h = b - t
  if (w < 40 || h < 30) return fb()
  const inset = 0.06
  return {
    box: { x: l + w * inset, y: t + h * inset, w: w * (1 - inset * 2), h: h * (1 - inset * 2) },
    color: `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`,
  }
}
