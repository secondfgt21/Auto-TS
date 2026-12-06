import { createWorker } from 'tesseract.js'
import type { Box, DialogueItem } from '../types'
import { sampleDominantColor } from '../utils/canvasRender'
import { expandInterior } from '../utils/bubbleDetect'

interface OcrLine {
  text: string
  box: Box
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ')
    .trim()
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

export function similarity(a: string, b: string): number {
  const x = normalize(a)
  const y = normalize(b)
  if (!x || !y) return 0
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length)
}

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

/** Kelompokkan baris yang berdekatan menjadi blok balon. */
export function groupLines(lines: OcrLine[]): OcrLine[] {
  const sorted = [...lines].sort((a, b) => a.box.y - b.box.y)
  const blocks: OcrLine[] = []
  for (const l of sorted) {
    const target = blocks.find((b) => {
      const gap = l.box.y - (b.box.y + b.box.h)
      const overlapX = Math.min(b.box.x + b.box.w, l.box.x + l.box.w) - Math.max(b.box.x, l.box.x)
      return gap < l.box.h * 1.2 && gap > -l.box.h * 0.5 && overlapX > Math.min(b.box.w, l.box.w) * 0.2
    })
    if (target) {
      target.text += ' ' + l.text
      target.box = union(target.box, l.box)
    } else blocks.push({ text: l.text, box: { ...l.box } })
  }
  return blocks
}

/** Cocokkan teks OCR dengan Teks Asli memakai kemiripan string + urutan baca. */
export function matchItems(items: DialogueItem[], lines: OcrLine[], blocks: OcrLine[]): Map<number, Box> {
  const cands = [...blocks, ...lines].sort((a, b) => a.box.y - b.box.y)
  const result = new Map<number, Box>()
  const pairs: { i: number; c: number; score: number }[] = []
  items.forEach((it, i) => {
    cands.forEach((c, ci) => {
      let s = similarity(it.originalText, c.text)
      const nt = normalize(it.originalText)
      const nc = normalize(c.text)
      if (nt.length >= 4 && nc.includes(nt)) s = Math.max(s, 0.85 * (nt.length / nc.length) + 0.15)
      const order = Math.abs(i / Math.max(1, items.length) - ci / Math.max(1, cands.length))
      pairs.push({ i, c: ci, score: s - order * 0.05 })
    })
  })
  pairs.sort((a, b) => b.score - a.score)
  const usedC: Box[] = []
  const overlaps = (a: Box, b: Box) => {
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
    const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
    return ox > 0 && oy > 0 && (ox * oy) / Math.min(a.w * a.h, b.w * b.h) > 0.5
  }
  for (const p of pairs) {
    if (p.score < 0.5) break
    if (result.has(p.i)) continue
    const box = cands[p.c].box
    if (usedC.some((u) => overlaps(u, box))) continue
    result.set(p.i, box)
    usedC.push(box)
  }
  return result
}

export interface ScanResult {
  items: DialogueItem[]
  matched: number
}

/** Pindai gambar dengan Tesseract.js (lokal) lalu pasangkan hasilnya ke daftar dialog. */
export async function scanImage(
  image: HTMLImageElement,
  src: string,
  items: DialogueItem[],
  onProgress: (percent: number, status: string) => void,
): Promise<ScanResult> {
  const worker = await createWorker('eng', 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress(Math.round(m.progress * 100), 'Memindai teks…')
      else onProgress(0, 'Menyiapkan mesin OCR…')
    },
  })
  try {
    const { data } = await worker.recognize(src)
    const lines: OcrLine[] = ((data as unknown as { lines?: { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }[] }).lines ?? [])
      .filter((l) => l.text.trim().length > 0)
      .map((l) => ({
        text: l.text.trim(),
        box: { x: l.bbox.x0, y: l.bbox.y0, w: l.bbox.x1 - l.bbox.x0, h: l.bbox.y1 - l.bbox.y0 },
      }))
    const blocks = groupLines(lines)
    const map = matchItems(items, lines, blocks)
    let matched = 0
    const out = items.map((it, i) => {
      const b = map.get(i)
      if (!b) return { ...it, isPlaced: false }
      matched++
      const padX = b.w * 0.08 + 4
      const padY = b.h * 0.1 + 4
      const box: Box = {
        x: Math.max(0, b.x - padX),
        y: Math.max(0, b.y - padY),
        w: Math.min(image.naturalWidth, b.w + padX * 2),
        h: Math.min(image.naturalHeight, b.h + padY * 2),
      }
      if (it.cleanOnly && it.markerType !== 'outside') {
        const r = expandInterior(image, b)
        return { ...it, box: r.box, isPlaced: true, patchColor: r.color }
      }
      return {
        ...it,
        box,
        isPlaced: true,
        patchColor: sampleDominantColor(image, box.x, box.y, box.w, box.h),
      }
    })
    return { items: out, matched }
  } finally {
    await worker.terminate()
  }
}
