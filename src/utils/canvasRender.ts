import type { InpaintStroke, DialogueItem } from '../types'

export const FONT_FAMILY = '"Comic Sans MS", "Comic Neue", "Segoe UI", Arial, sans-serif'

/** Ambil warna dominan dari cincin tepi kotak (median per kanal). */
export function sampleDominantColor(img: HTMLImageElement, x: number, y: number, w: number, h: number): string {
  const c = document.createElement('canvas')
  const pad = Math.max(2, Math.round(Math.min(w, h) * 0.08))
  const sx = Math.max(0, Math.floor(x - pad))
  const sy = Math.max(0, Math.floor(y - pad))
  const sw = Math.max(1, Math.min(img.naturalWidth - sx, Math.ceil(w + pad * 2)))
  const sh = Math.max(1, Math.min(img.naturalHeight - sy, Math.ceil(h + pad * 2)))
  c.width = sw
  c.height = sh
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return '#ffffff'
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
  const data = ctx.getImageData(0, 0, sw, sh).data
  const rs: number[] = []
  const gs: number[] = []
  const bs: number[] = []
  const ix0 = x - sx
  const iy0 = y - sy
  for (let py = 0; py < sh; py++) {
    for (let px = 0; px < sw; px++) {
      const inside = px >= ix0 + pad && px <= ix0 + w - pad && py >= iy0 + pad && py <= iy0 + h - pad
      if (inside) continue
      const i = (py * sw + px) * 4
      rs.push(data[i])
      gs.push(data[i + 1])
      bs.push(data[i + 2])
    }
  }
  if (rs.length === 0) return '#ffffff'
  const med = (a: number[]) => a.sort((p, q) => p - q)[Math.floor(a.length / 2)]
  return `rgb(${med(rs)}, ${med(gs)}, ${med(bs)})`
}

/** Ambil warna satu piksel (pipet). */
export function pickPixel(img: HTMLImageElement, x: number, y: number): string {
  const c = document.createElement('canvas')
  c.width = 1
  c.height = 1
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return '#ffffff'
  ctx.drawImage(img, Math.floor(x), Math.floor(y), 1, 1, 0, 0, 1, 1)
  const d = ctx.getImageData(0, 0, 1, 1).data
  return `rgb(${d[0]}, ${d[1]}, ${d[2]})`
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      out.push('')
      continue
    }
    let line = words[0]
    for (let i = 1; i < words.length; i++) {
      const t = `${line} ${words[i]}`
      if (ctx.measureText(t).width <= maxW) line = t
      else {
        out.push(line)
        line = words[i]
      }
    }
    out.push(line)
  }
  return out
}

/** Cari ukuran font terbesar agar teks muat di dalam kotak. */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  w: number,
  h: number,
  maxSize: number,
): { size: number; lines: string[] } {
  const innerW = Math.max(4, w * 0.92)
  const innerH = Math.max(4, h * 0.92)
  let lo = 6
  let hi = Math.max(6, maxSize)
  let best = { size: lo, lines: [text] }
  for (let i = 0; i < 12 && lo <= hi; i++) {
    const mid = Math.floor((lo + hi) / 2)
    ctx.font = `bold ${mid}px ${FONT_FAMILY}`
    const lines = wrapLines(ctx, text, innerW)
    const fits = lines.length * mid * 1.15 <= innerH && lines.every((l) => ctx.measureText(l).width <= innerW)
    if (fits) {
      best = { size: mid, lines }
      lo = mid + 1
    } else hi = mid - 1
  }
  if (best.lines.length === 1 && best.lines[0] === text) {
    ctx.font = `bold ${best.size}px ${FONT_FAMILY}`
    best.lines = wrapLines(ctx, text, innerW)
  }
  return best
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

export function drawPatch(ctx: CanvasRenderingContext2D, it: DialogueItem) {
  if (!it.isPlaced || !it.patchColor) return
  ctx.fillStyle = it.patchColor
  const grow = 2
  if (it.markerType === 'bubble' || it.markerType === 'small') {
    roundRect(ctx, it.box.x - grow, it.box.y - grow, it.box.w + grow * 2, it.box.h + grow * 2, Math.min(it.box.w, it.box.h) * 0.3)
    ctx.fill()
  } else {
    ctx.fillRect(it.box.x - grow, it.box.y - grow, it.box.w + grow * 2, it.box.h + grow * 2)
  }
}

export function drawText(ctx: CanvasRenderingContext2D, it: DialogueItem) {
  if (!it.isPlaced || !it.replaceText.trim()) return
  const scale = it.markerType === 'small' ? 0.7 : 1
  const maxSize = it.fontSize > 0 ? it.fontSize : it.box.h
  const { size, lines } = it.fontSize > 0
    ? (() => {
        ctx.font = `bold ${it.fontSize}px ${FONT_FAMILY}`
        return { size: it.fontSize, lines: wrapLines(ctx, it.replaceText, it.box.w * 0.96) }
      })()
    : (() => {
        const f = fitText(ctx, it.replaceText, it.box.w, it.box.h, maxSize)
        const s = Math.max(6, Math.floor(f.size * scale))
        ctx.font = `bold ${s}px ${FONT_FAMILY}`
        return { size: s, lines: wrapLines(ctx, it.replaceText, it.box.w * 0.92) }
      })()
  ctx.font = `bold ${size}px ${FONT_FAMILY}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = it.align
  ctx.lineJoin = 'round'
  const lh = size * 1.15
  const startY = it.box.y + it.box.h / 2 - ((lines.length - 1) * lh) / 2
  const tx = it.align === 'center' ? it.box.x + it.box.w / 2 : it.box.x + it.box.w * 0.04
  const strokeMode = it.stroke !== 'none' ? it.stroke : it.markerType === 'outside' ? 'auto' : 'none'
  lines.forEach((l, i) => {
    const ty = startY + i * lh
    if (strokeMode !== 'none') {
      ctx.lineWidth = Math.max(2, size * 0.18)
      ctx.strokeStyle =
        strokeMode === 'auto' ? (it.color.toLowerCase() === '#ffffff' ? '#000000' : '#ffffff') : strokeMode
      ctx.strokeText(l, tx, ty)
    }
    ctx.fillStyle = it.color
    ctx.fillText(l, tx, ty)
  })
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: InpaintStroke[]) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const s of strokes) {
    if (s.points.length === 0) continue
    ctx.strokeStyle = s.color
    ctx.fillStyle = s.color
    ctx.lineWidth = s.size
    if (s.points.length === 1) {
      ctx.beginPath()
      ctx.arc(s.points[0].x, s.points[0].y, s.size / 2, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    ctx.beginPath()
    ctx.moveTo(s.points[0].x, s.points[0].y)
    for (const p of s.points.slice(1)) ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }
}

/** Render adegan penuh pada resolusi asli gambar (dipakai kanvas & unduhan HD). */
export function renderScene(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  items: DialogueItem[],
  strokes: InpaintStroke[],
  showOriginal = false,
) {
  ctx.clearRect(0, 0, img.naturalWidth, img.naturalHeight)
  ctx.drawImage(img, 0, 0)
  if (showOriginal) return
  items.forEach((it) => drawPatch(ctx, it))
  drawStrokes(ctx, strokes)
  items.forEach((it) => drawText(ctx, it))
}

export function downloadHD(img: HTMLImageElement, items: DialogueItem[], strokes: InpaintStroke[], name = 'chisaweb') {
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const ctx = c.getContext('2d')
  if (!ctx) return
  renderScene(ctx, img, items, strokes, false)
  c.toBlob((blob) => {
    if (!blob) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${name}-hd.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }, 'image/png')
}
