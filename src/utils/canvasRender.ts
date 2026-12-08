import { AINZ_FONTS, EDGE_FILL, MIN_FONT, resolveStyle, type ResolvedStyle } from '../config/ainzRules'
import type { InpaintStroke, DialogueItem } from '../types'

const FALLBACK_FONT = '"Comic Neue", "Segoe UI", Arial, sans-serif'

/** Tunggu font kustom benar-benar termuat sebelum menggambar ke kanvas. */
export async function ensureFonts(): Promise<void> {
  if (!('fonts' in document)) return
  await Promise.all(
    AINZ_FONTS.map((f) =>
      Promise.all([document.fonts.load(`24px "${f.family}"`), document.fonts.load(`italic bold 24px "${f.family}"`)]).catch(() => undefined),
    ),
  )
  await document.fonts.ready
}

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

function fontString(st: ResolvedStyle, size: number): string {
  return `${st.italic ? 'italic ' : ''}${st.bold ? 'bold ' : ''}${size}px "${st.family}", ${FALLBACK_FONT}`
}

/** Cari ukuran font terbesar agar teks muat di dalam kotak. */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  w: number,
  h: number,
  maxSize: number,
  st: ResolvedStyle,
): { size: number; lines: string[] } {
  const innerW = Math.max(4, (w * EDGE_FILL) / st.hScale)
  const innerH = Math.max(4, h * EDGE_FILL)
  let lo = MIN_FONT
  let hi = Math.max(MIN_FONT, Math.floor(maxSize))
  let best = { size: MIN_FONT, lines: [text] }
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2)
    ctx.font = fontString(st, mid)
    const lines = wrapLines(ctx, text, innerW)
    const fits = lines.length * mid * st.lineHeight <= innerH && lines.every((l) => ctx.measureText(l).width <= innerW)
    if (fits) {
      best = { size: mid, lines }
      lo = mid + 1
    } else hi = mid - 1
  }
  ctx.font = fontString(st, best.size)
  best.lines = wrapLines(ctx, text, innerW)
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
  const { x, y, w, h } = it.box
  const grow = it.cleanOnly ? 0 : 2
  const rot = ((it.rotation ?? 0) * Math.PI) / 180
  ctx.save()
  if (rot !== 0) {
    const cx = x + w / 2
    const cy = y + h / 2
    ctx.translate(cx, cy)
    ctx.rotate(rot)
    ctx.translate(-cx, -cy)
  }
  ctx.fillStyle = it.patchColor
  if (it.markerType === 'bubble' || it.markerType === 'small') {
    roundRect(ctx, x - grow, y - grow, w + grow * 2, h + grow * 2, Math.min(w, h) * 0.3)
    ctx.fill()
  } else {
    ctx.fillRect(x - grow, y - grow, w + grow * 2, h + grow * 2)
  }
  ctx.restore()
}

export function drawText(ctx: CanvasRenderingContext2D, it: DialogueItem) {
  if (!it.isPlaced || !it.replaceText.trim()) return
  const st = resolveStyle(it)
  const text = st.caps ? it.replaceText.toUpperCase() : it.replaceText
  const { x, y, w, h } = it.box
  let size: number
  let lines: string[]
  if (it.fontSize > 0) {
    size = it.fontSize
    ctx.font = fontString(st, size)
    lines = wrapLines(ctx, text, (w * EDGE_FILL) / st.hScale)
  } else {
    const cap = h * Math.min(1, st.refSize / 35 + 0.3)
    const f = fitText(ctx, text, w, h, cap, st)
    size = Math.max(MIN_FONT, Math.floor(f.size * st.sizeScale))
    ctx.font = fontString(st, size)
    lines = wrapLines(ctx, text, (w * EDGE_FILL) / st.hScale)
  }
  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.textAlign = it.align
  ctx.lineJoin = 'round'
  const lh = size * st.lineHeight
  const cx = x + w / 2
  const cy = y + h / 2
  const rot = ((it.rotation ?? 0) * Math.PI) / 180
  ctx.translate(cx, cy)
  if (rot !== 0) ctx.rotate(rot)
  const anchorOffsetX = it.align === 'center' ? 0 : -w / 2 + w * 0.04
  ctx.translate(anchorOffsetX, 0)
  ctx.scale(st.hScale, 1)
  const startY = -((lines.length - 1) * lh) / 2
  lines.forEach((l, i) => {
    const ty = startY + i * lh
    if (st.strokeEm > 0) {
      ctx.lineWidth = Math.max(1.5, size * st.strokeEm)
      ctx.strokeStyle = st.strokeColor
      ctx.strokeText(l, 0, ty)
    }
    ctx.fillStyle = it.color
    ctx.fillText(l, 0, ty)
  })
  ctx.restore()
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

/** Render halaman pada resolusi asli 1:1 menjadi PNG (menunggu font termuat dulu). */
export async function renderPageBlob(img: HTMLImageElement, items: DialogueItem[], strokes: InpaintStroke[]): Promise<Blob> {
  await ensureFonts()
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('Kanvas tidak tersedia di perangkat ini.')
  renderScene(ctx, img, items, strokes, false)
  return new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal membuat berkas PNG.'))), 'image/png'),
  )
}

export function saveBlob(blob: Blob, fileName: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

export async function downloadHD(img: HTMLImageElement, items: DialogueItem[], strokes: InpaintStroke[], fileName = 'gambar-1.png') {
  saveBlob(await renderPageBlob(img, items, strokes), fileName)
}
