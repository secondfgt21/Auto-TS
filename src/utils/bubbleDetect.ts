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

export interface BubbleCandidate {
  box: Box
  kind: 'light' | 'dark'
  bgColor: string
}

/**
 * Cari area kandidat balon terang (putih/krem) dan kotak gelap (narasi/sistem) di seluruh halaman
 * yang memiliki huruf kontras di dalamnya, untuk dipindai ulang pada OCR Pass 2 (upscale 2.5x).
 */
export function detectBubbleCandidates(img: HTMLImageElement, maxCandidates = 28): BubbleCandidate[] {
  const px = readPixels(img)
  if (!px) return []
  const { W, H, data } = px
  if (W < 60 || H < 60) return []

  const stepX = Math.max(20, Math.round(W / 18))
  const stepY = Math.max(24, Math.round(Math.min(H, 1400) / 22))
  const minW = Math.max(36, W * 0.055)
  const minH = Math.max(24, Math.min(W, H) * 0.03)
  const maxW = W * 0.72
  const maxH = Math.min(H * 0.42, W * 1.1)

  const overlapRatio = (a: Box, b: Box) => {
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
    const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
    if (ox <= 0 || oy <= 0) return 0
    return (ox * oy) / Math.max(1, Math.min(a.w * a.h, b.w * b.h))
  }

  const found: { box: Box; kind: 'light' | 'dark'; bgColor: string; inkRatio: number }[] = []

  for (let sy = Math.round(stepY * 0.6); sy < H - 12; sy += stepY) {
    for (let sx = Math.round(stepX * 0.6); sx < W - 12; sx += stepX) {
      // Lewati bila titik sudah berada di dalam kandidat yang ditemukan
      if (found.some((f) => sx >= f.box.x && sx <= f.box.x + f.box.w && sy >= f.box.y && sy <= f.box.y + f.box.h)) {
        continue
      }
      const idx = (sy * W + sx) * 4
      const r = data[idx]
      const g = data[idx + 1]
      const b = data[idx + 2]
      const lum = 0.299 * r + 0.587 * g + 0.114 * b
      const sat = Math.max(r, g, b) - Math.min(r, g, b)

      // Balon terang (putih/krem, saturasi rendah) atau kotak narasi gelap
      const isLight = lum >= 218 && sat <= 42
      const isDark = lum <= 48 && sat <= 48
      if (!isLight && !isDark) continue

      const bg = dominantColor(px, sx - 10, sy - 10, sx + 10, sy + 10)
      const bgLum = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]
      const kind: 'light' | 'dark' | null = bgLum >= 210 ? 'light' : bgLum <= 55 ? 'dark' : null
      if (!kind) continue

      const grown = grow(px, bg, { x: sx, y: sy, w: 0, h: 0 }, maxW, maxH)
      if (grown.w < minW || grown.h < minH) continue
      // Hindari margin latar putih halaman penuh di pinggir kiri/kanan atau pemisah panel panjang
      if (grown.w > W * 0.88 && (grown.y <= 4 || grown.y + grown.h >= H - 4)) continue
      if (grown.w / grown.h > 14 || grown.h / grown.w > 8) continue

      // Periksa apakah interior punya piksel huruf kontras (agar balon kosong / gutter panel diabaikan)
      const ix0 = Math.max(0, Math.floor(grown.x + grown.w * 0.1))
      const iy0 = Math.max(0, Math.floor(grown.y + grown.h * 0.1))
      const ix1 = Math.min(W - 1, Math.ceil(grown.x + grown.w * 0.9))
      const iy1 = Math.min(H - 1, Math.ceil(grown.y + grown.h * 0.9))
      let contrast = 0
      let samples = 0
      for (let py = iy0; py <= iy1; py += 2) {
        for (let qx = ix0; qx <= ix1; qx += 2) {
          samples++
          const pi = (py * W + qx) * 4
          const pLum = 0.299 * data[pi] + 0.587 * data[pi + 1] + 0.114 * data[pi + 2]
          if (kind === 'light' ? bgLum - pLum > 70 : pLum - bgLum > 75) contrast++
        }
      }
      if (samples === 0) continue
      const inkRatio = contrast / samples
      // Huruf dalam balon umumnya mengisi ~0.6% s/d 42% area interior
      if (inkRatio < 0.005 || inkRatio > 0.45) continue

      if (found.some((f) => overlapRatio(f.box, grown) > 0.55)) continue
      found.push({ box: grown, kind, bgColor: rgb(bg), inkRatio })
    }
  }

  // Urutkan dari atas ke bawah, prioritaskan kandidat dengan kepadatan teks wajar bila melebihi batas
  if (found.length > maxCandidates) {
    found.sort((a, b) => Math.abs(a.inkRatio - 0.08) - Math.abs(b.inkRatio - 0.08))
    found.length = maxCandidates
  }
  found.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  return found.map(({ box, kind, bgColor }) => ({ box, kind, bgColor }))
}
