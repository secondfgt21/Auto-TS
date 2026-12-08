import { createWorker, PSM } from 'tesseract.js'
import type { Box, DialogueItem } from '../types'
import { sampleDominantColor } from '../utils/canvasRender'
import { detectBubbleCandidates, expandInterior, type BubbleCandidate } from '../utils/bubbleDetect'

export interface OcrLine {
  text: string
  box: Box
}

interface RawRecognizeData {
  text?: string
  lines?: { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }[]
  words?: { text: string; bbox: { x0: number; y0: number; x1: number; y1: number } }[]
}

const STRIP_THRESHOLD_H = 1400
const STRIP_HEIGHT = 1200
const STRIP_OVERLAP = 250
const CROP_UPSCALE = 2.5

/** Normalisasi teks dasar (huruf kecil + spasi rapi). */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019'`]/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f!?]+/g, ' ')
    .trim()
}

/**
 * Normalisasi toleran OCR: menyamakan karakter yang sering tertukar oleh OCR
 * seperti `I / l / 1 / |`, `O / 0`, `5 / s` di tengah huruf, serta tanda seru/tanya berulang.
 */
export function normalizeConfusable(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019'`]/g, '')
    .replace(/[|l1!]/g, (ch, idx, str) => {
      // Pertahankan '!' bila berdiri di akhir ekspresi tanda baca seperti "!?"
      if (ch === '!' && (idx === str.length - 1 || str[idx + 1] === '?' || str[idx + 1] === '!')) return '!'
      return 'i'
    })
    .replace(/0/g, 'o')
    .replace(/(?<=[a-z])5|5(?=[a-z])/g, 's')
    .replace(/(?<=[a-z])8|8(?=[a-z])/g, 'b')
    .replace(/\?+/g, '?')
    .replace(/!+/g, '!')
    .replace(/[^a-z0-9\u00c0-\u024f!?]+/g, ' ')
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

/** Kemiripan bigram karakter (Sørensen–Dice) untuk menangkap kata yang terpotong spasi. */
function diceSimilarity(a: string, b: string): number {
  const s1 = a.replace(/\s+/g, '')
  const s2 = b.replace(/\s+/g, '')
  if (!s1 || !s2) return 0
  if (s1 === s2) return 1
  if (s1.length < 2 || s2.length < 2) return s1 === s2 ? 1 : 0
  const bg = new Map<string, number>()
  for (let i = 0; i < s1.length - 1; i++) {
    const k = s1.slice(i, i + 2)
    bg.set(k, (bg.get(k) ?? 0) + 1)
  }
  let inter = 0
  for (let i = 0; i < s2.length - 1; i++) {
    const k = s2.slice(i, i + 2)
    const c = bg.get(k) ?? 0
    if (c > 0) {
      inter++
      bg.set(k, c - 1)
    }
  }
  return (2 * inter) / (s1.length - 1 + (s2.length - 1))
}

/** Kemiripan token kata (fuzzy Jaccard/Dice antar kata). */
function tokenSimilarity(a: string, b: string): number {
  const ta = a.split(/\s+/).filter(Boolean)
  const tb = b.split(/\s+/).filter(Boolean)
  if (!ta.length || !tb.length) return 0
  let sum = 0
  const used = new Set<number>()
  for (const wa of ta) {
    let best = 0
    let bestJ = -1
    for (let j = 0; j < tb.length; j++) {
      if (used.has(j)) continue
      const wb = tb[j]
      const sim = 1 - levenshtein(wa, wb) / Math.max(wa.length, wb.length)
      if (sim > best) {
        best = sim
        bestJ = j
      }
    }
    if (bestJ >= 0 && best >= 0.55) {
      used.add(bestJ)
      sum += best
    }
  }
  return (2 * sum) / (ta.length + tb.length)
}

/** Skor kemiripan gabungan (Levenshtein + Confusable + Dice + Token + Substring). */
export function similarity(a: string, b: string): number {
  const na = normalize(a)
  const nb = normalize(b)
  const ca = normalizeConfusable(a)
  const cb = normalizeConfusable(b)
  if ((!na || !nb) && (!ca || !cb)) return 0

  const levNorm = na && nb ? 1 - levenshtein(na, nb) / Math.max(na.length, nb.length) : 0
  const levConf = ca && cb ? 1 - levenshtein(ca, cb) / Math.max(ca.length, cb.length) : 0
  const dice = ca && cb ? diceSimilarity(ca, cb) : 0
  const tok = ca && cb ? tokenSimilarity(ca, cb) : 0

  let sub = 0
  if (ca && cb) {
    const cleanA = ca.replace(/\s+/g, '')
    const cleanB = cb.replace(/\s+/g, '')
    if (cleanA.length >= 3 && cleanB.includes(cleanA)) {
      sub = 0.82 * (cleanA.length / Math.max(cleanA.length, cleanB.length)) + 0.18
    } else if (cleanB.length >= 3 && cleanA.includes(cleanB)) {
      sub = 0.8 * (cleanB.length / Math.max(cleanA.length, cleanB.length)) + 0.15
    }
  }

  return Math.max(levNorm, levConf, (levConf + dice) / 2, (tok * 0.65 + dice * 0.35), sub)
}

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

function boxOverlapRatio(a: Box, b: Box): number {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (ox <= 0 || oy <= 0) return 0
  return (ox * oy) / Math.max(1, Math.min(a.w * a.h, b.w * b.h))
}

/** Hapus duplikat kotak hasil slicing/multi-pass yang bertumpuk > 60%. */
export function dedupeLines(lines: OcrLine[], threshold = 0.6): OcrLine[] {
  const sorted = [...lines].sort((a, b) => b.text.length - a.text.length)
  const kept: OcrLine[] = []
  for (const l of sorted) {
    if (l.box.w < 4 || l.box.h < 4) continue
    const dup = kept.find((k) => boxOverlapRatio(k.box, l.box) > threshold)
    if (!dup) kept.push(l)
  }
  return kept.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
}

/** Kelompokkan baris yang berdekatan menjadi blok balon. */
export function groupLines(lines: OcrLine[]): OcrLine[] {
  const sorted = [...lines].sort((a, b) => a.box.y - b.box.y)
  const blocks: OcrLine[] = []
  for (const l of sorted) {
    const target = blocks.find((b) => {
      const gap = l.box.y - (b.box.y + b.box.h)
      const overlapX = Math.min(b.box.x + b.box.w, l.box.x + l.box.w) - Math.max(b.box.x, l.box.x)
      return gap < Math.max(l.box.h, b.box.h / 2) * 1.35 && gap > -l.box.h * 0.6 && overlapX > -Math.min(b.box.w, l.box.w) * 0.15
    })
    if (target) {
      target.text += ' ' + l.text
      target.box = union(target.box, l.box)
    } else blocks.push({ text: l.text, box: { ...l.box } })
  }
  return blocks
}

/**
 * Preprocessing kontras tinggi (Grayscale + Unsharp/Sharpen + Kontras Adaptif / Auto-Invert Kotak Gelap)
 * pada offscreen canvas sebelum dikirim ke Tesseract.
 */
function preprocessRegionToCanvas(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  scale = 1,
  forceInvert?: boolean,
): HTMLCanvasElement {
  const dw = Math.max(1, Math.round(sw * scale))
  const dh = Math.max(1, Math.round(sh * scale))
  const c = document.createElement('canvas')
  c.width = dw
  c.height = dh
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return c
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh)

  const imgData = ctx.getImageData(0, 0, dw, dh)
  const d = imgData.data
  const n = dw * dh
  const gray = new Float32Array(n)
  let sumLum = 0
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const g = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]
    gray[i] = g
    sumLum += g
  }

  // Deteksi apakah area dominan gelap (huruf putih di atas kotak narasi gelap)
  const meanLum = sumLum / Math.max(1, n)
  const invert = forceInvert !== undefined ? forceInvert : meanLum < 92

  // Sharpen ringan (3x3 unsharp mask) + peregangan kontras adaptif lokal
  const sharpened = new Float32Array(n)
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const idx = y * dw + x
      let v = gray[idx]
      if (x > 0 && x < dw - 1 && y > 0 && y < dh - 1) {
        const blur =
          (gray[idx - dw] + gray[idx + dw] + gray[idx - 1] + gray[idx + 1] + gray[idx] * 4) / 8
        v = v + (v - blur) * 1.15
      }
      if (invert) v = 255 - v
      sharpened[idx] = Math.max(0, Math.min(255, v))
    }
  }

  // Hitung ambang adaptif per blok ubin (tile 48x48) untuk mempertegas huruf tipis/ber-outline
  const tile = 48
  const cols = Math.ceil(dw / tile)
  const rows = Math.ceil(dh / tile)
  const tileMean = new Float32Array(cols * rows)
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const x0 = tx * tile
      const y0 = ty * tile
      const x1 = Math.min(dw, x0 + tile)
      const y1 = Math.min(dh, y0 + tile)
      let s = 0
      let cnt = 0
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          s += sharpened[y * dw + x]
          cnt++
        }
      }
      tileMean[ty * cols + tx] = cnt > 0 ? s / cnt : 200
    }
  }

  for (let y = 0; y < dh; y++) {
    const ty = Math.min(rows - 1, Math.floor(y / tile))
    for (let x = 0; x < dw; x++) {
      const tx = Math.min(cols - 1, Math.floor(x / tile))
      const idx = y * dw + x
      const localAvg = tileMean[ty * cols + tx]
      const v = sharpened[idx]
      // Kurva S kontras tinggi sekitar ambang lokal agar latar balon bersih putih & teks pekat hitam
      let out: number
      if (v < localAvg - 22) {
        out = Math.max(0, (v / Math.max(1, localAvg - 22)) * 45)
      } else if (v > localAvg + 12) {
        out = 255
      } else {
        const t = (v - (localAvg - 22)) / 34
        out = Math.round(45 + t * 210)
      }
      const p = idx * 4
      d[p] = out
      d[p + 1] = out
      d[p + 2] = out
      d[p + 3] = 255
    }
  }

  ctx.putImageData(imgData, 0, 0)
  return c
}

/** Susun daftar potongan vertikal bertumpuk jika tinggi > 1400px. */
function buildVerticalStrips(height: number): { y: number; h: number }[] {
  if (height <= STRIP_THRESHOLD_H) return [{ y: 0, h: height }]
  const strips: { y: number; h: number }[] = []
  const step = STRIP_HEIGHT - STRIP_OVERLAP
  for (let y = 0; y < height; y += step) {
    const h = Math.min(STRIP_HEIGHT, height - y)
    strips.push({ y, h })
    if (y + h >= height) break
  }
  return strips
}

function extractLinesFromData(data: RawRecognizeData, offsetX: number, offsetY: number, scale = 1): OcrLine[] {
  const rawLines = data.lines ?? []
  const out: OcrLine[] = []
  for (const l of rawLines) {
    const t = l.text.trim()
    if (!t) continue
    const x = offsetX + l.bbox.x0 / scale
    const y = offsetY + l.bbox.y0 / scale
    const w = (l.bbox.x1 - l.bbox.x0) / scale
    const h = (l.bbox.y1 - l.bbox.y0) / scale
    if (w >= 4 && h >= 4) out.push({ text: t, box: { x, y, w, h } })
  }
  if (out.length === 0 && data.words && data.words.length > 0) {
    for (const wd of data.words) {
      const t = wd.text.trim()
      if (!t) continue
      out.push({
        text: t,
        box: {
          x: offsetX + wd.bbox.x0 / scale,
          y: offsetY + wd.bbox.y0 / scale,
          w: (wd.bbox.x1 - wd.bbox.x0) / scale,
          h: (wd.bbox.y1 - wd.bbox.y0) / scale,
        },
      })
    }
  }
  return out
}

/**
 * Cocokkan teks OCR dengan daftar Teks Asli memakai Fuzzy + Token Matching,
 * serta fallback urutan baca atas-ke-bawah untuk baris pendek/salah baca ringan.
 */
export function matchItems(
  items: DialogueItem[],
  lines: OcrLine[],
  blocks: OcrLine[],
  bubbleCandidates: BubbleCandidate[] = [],
): Map<number, Box> {
  const cands = [...blocks, ...lines].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  const result = new Map<number, Box>()
  if (items.length === 0) return result

  const pairs: { i: number; c: number; score: number }[] = []
  items.forEach((it, i) => {
    const normOrig = normalizeConfusable(it.originalText)
    const isVeryShort = normOrig.length <= 3
    cands.forEach((c, ci) => {
      const s = similarity(it.originalText, c.text)
      if (s <= 0.12 && !isVeryShort) return
      const orderDiff = Math.abs(i / Math.max(1, items.length) - ci / Math.max(1, cands.length))
      const orderBonus = (1 - orderDiff) * 0.06
      pairs.push({ i, c: ci, score: s + orderBonus - orderDiff * 0.04 })
    })
  })
  pairs.sort((a, b) => b.score - a.score)

  const usedBoxes: Box[] = []
  const isUsed = (box: Box) => usedBoxes.some((u) => boxOverlapRatio(u, box) > 0.5)

  // Tahap 1: Kecocokan kuat & menengah (ambang lebih toleran 0.36)
  for (const p of pairs) {
    if (p.score < 0.38) break
    if (result.has(p.i)) continue
    const box = cands[p.c].box
    if (isUsed(box)) continue
    result.set(p.i, box)
    usedBoxes.push(box)
  }

  // Tahap 2: Fallback urutan baca atas-ke-bawah di antara jangkar (anchor) yang sudah cocok
  // Berguna untuk teks pendek (`!?`, `ow!`, `ahh—`) atau baris dengan 1-2 huruf salah baca
  const unusedBlocks = [
    ...blocks.filter((b) => !isUsed(b.box)),
    ...bubbleCandidates
      .filter((bc) => !isUsed(bc.box))
      .map((bc) => ({
        text: '',
        box: {
          x: bc.box.x + bc.box.w * 0.12,
          y: bc.box.y + bc.box.h * 0.18,
          w: bc.box.w * 0.76,
          h: bc.box.h * 0.64,
        },
      })),
  ].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)

  for (let i = 0; i < items.length; i++) {
    if (result.has(i)) continue
    // Cari batas Y dari item terdekat sebelumnya & sesudahnya yang sudah terpasang
    let minY = -Infinity
    let maxY = Infinity
    for (let p = i - 1; p >= 0; p--) {
      const b = result.get(p)
      if (b) {
        minY = b.y - b.h * 0.35
        break
      }
    }
    for (let n = i + 1; n < items.length; n++) {
      const b = result.get(n)
      if (b) {
        maxY = b.y + b.h * 1.1
        break
      }
    }

    // Cari kandidat dalam koridor urutan baca [minY, maxY]
    const inWindow = cands
      .map((c, ci) => ({ c, ci }))
      .filter(({ c }) => !isUsed(c.box) && c.box.y >= minY && c.box.y <= maxY)

    let chosen: Box | null = null
    let bestScore = 0.2
    for (const { c } of inWindow) {
      const s = similarity(items[i].originalText, c.text)
      // Beri toleransi ekstra bila panjang karakter mirip di dalam koridor urutan yang tepat
      const lenRatio =
        Math.min(items[i].originalText.length, c.text.length) /
        Math.max(1, Math.max(items[i].originalText.length, c.text.length))
      const combined = s * 0.75 + lenRatio * 0.25
      if (combined > bestScore) {
        bestScore = combined
        chosen = c.box
      }
    }

    // Khusus ekspresi sangat pendek (`!?`, `...`, `ah`, <= 4 karakter) dengan tepat 1 balon tersisa di koridor Y
    if (!chosen && items[i].originalText.trim().length <= 5 && minY > -Infinity && maxY < Infinity) {
      const slot = unusedBlocks.filter((ub) => !isUsed(ub.box) && ub.box.y >= minY && ub.box.y <= maxY)
      if (slot.length === 1) chosen = slot[0].box
    }

    if (chosen) {
      result.set(i, chosen)
      usedBoxes.push(chosen)
    }
  }

  return result
}

export interface ScanResult {
  items: DialogueItem[]
  matched: number
}

/** Pindai gambar dengan mesin OCR Multi-Pass (Slicing + Preprocessing Kontras + Crop Balon 2.5x). */
export async function scanImage(
  image: HTMLImageElement,
  _src: string,
  items: DialogueItem[],
  onProgress: (percent: number, status: string) => void,
): Promise<ScanResult> {
  const W = image.naturalWidth
  const H = image.naturalHeight
  let activeStageWeight = 0
  let activeStageBase = 0
  let stageLabel = 'Memindai teks…'

  const worker = await createWorker('eng', 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') {
        const pct = Math.min(99, Math.round(activeStageBase + m.progress * activeStageWeight))
        onProgress(pct, stageLabel)
      } else if (activeStageBase === 0) {
        onProgress(2, 'Menyiapkan mesin OCR…')
      }
    },
  })

  try {
    const collected: OcrLine[] = []

    // === PASS 1: Slicing Vertikal Bertumpuk + Preprocessing Kontras Tinggi ===
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
    const strips = buildVerticalStrips(H)
    const pass1Total = strips.length * 2 // gambar asli strip + kontras tinggi strip
    let stepIdx = 0

    for (let s = 0; s < strips.length; s++) {
      const st = strips[s]
      const labelSuffix = strips.length > 1 ? ` (potongan ${s + 1}/${strips.length})` : ''

      // 1A: Strip resolusi asli (menjaga teks gradasi/warna halus)
      stageLabel = `Pass 1: Memindai halaman${labelSuffix}…`
      activeStageBase = 5 + (stepIdx / pass1Total) * 55
      activeStageWeight = 55 / pass1Total
      const rawStrip = document.createElement('canvas')
      rawStrip.width = W
      rawStrip.height = st.h
      rawStrip.getContext('2d')?.drawImage(image, 0, st.y, W, st.h, 0, 0, W, st.h)
      const resRaw = await worker.recognize(rawStrip)
      collected.push(...extractLinesFromData(resRaw.data as unknown as RawRecognizeData, 0, st.y, 1))
      stepIdx++

      // 1B: Strip preprocessing kontras tinggi & sharpen
      stageLabel = `Pass 1: Kontras tinggi${labelSuffix}…`
      activeStageBase = 5 + (stepIdx / pass1Total) * 55
      activeStageWeight = 55 / pass1Total
      const hiCanvas = preprocessRegionToCanvas(image, 0, st.y, W, st.h, 1)
      const resHi = await worker.recognize(hiCanvas)
      collected.push(...extractLinesFromData(resHi.data as unknown as RawRecognizeData, 0, st.y, 1))
      stepIdx++
    }

    let deduped = dedupeLines(collected, 0.6)
    let blocks = groupLines(deduped)
    const candidates = detectBubbleCandidates(image, 28)

    // Cek apakah semua item sudah punya kecocokan kuat dari Pass 1
    const prelimMap = matchItems(items, deduped, blocks)
    const needPass2 = prelimMap.size < items.length && candidates.length > 0

    // === PASS 2: Deteksi Kandidat Balon & Upscale Crop 2.5x dengan PSM.SINGLE_BLOCK ===
    if (needPass2) {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
      // Prioritaskan kandidat balon yang belum memiliki hasil OCR di dalamnya
      const uncovered = candidates.filter(
        (c) => !deduped.some((l) => boxOverlapRatio(l.box, c.box) > 0.45 && l.text.trim().length >= 3),
      )
      const targets = (uncovered.length > 0 ? uncovered : candidates).slice(0, 18)

      for (let ci = 0; ci < targets.length; ci++) {
        const cand = targets[ci]
        stageLabel = `Pass 2: Memindai detail balon (${ci + 1}/${targets.length})…`
        activeStageBase = 60 + (ci / Math.max(1, targets.length)) * 35
        activeStageWeight = 35 / Math.max(1, targets.length)

        const padX = Math.round(cand.box.w * 0.06) + 4
        const padY = Math.round(cand.box.h * 0.06) + 4
        const cx = Math.max(0, Math.floor(cand.box.x - padX))
        const cy = Math.max(0, Math.floor(cand.box.y - padY))
        const cw = Math.min(W - cx, Math.ceil(cand.box.w + padX * 2))
        const ch = Math.min(H - cy, Math.ceil(cand.box.h + padY * 2))
        if (cw < 16 || ch < 16) continue

        const cropCanvas = preprocessRegionToCanvas(
          image,
          cx,
          cy,
          cw,
          ch,
          CROP_UPSCALE,
          cand.kind === 'dark',
        )
        const resCrop = await worker.recognize(cropCanvas)
        const cropData = resCrop.data as unknown as RawRecognizeData
        const cropLines = extractLinesFromData(cropData, cx, cy, CROP_UPSCALE)
        if (cropLines.length > 0) {
          collected.push(...cropLines)
        } else if (cropData.text && cropData.text.trim()) {
          // Jika Tesseract mengembalikan teks singkat tanpa rincian lines, pasang di tengah kandidat balon
          collected.push({
            text: cropData.text.trim(),
            box: {
              x: cand.box.x + cand.box.w * 0.14,
              y: cand.box.y + cand.box.h * 0.2,
              w: cand.box.w * 0.72,
              h: cand.box.h * 0.6,
            },
          })
        }
      }

      deduped = dedupeLines(collected, 0.6)
      blocks = groupLines(deduped)
    }

    onProgress(97, 'Mencocokkan dialog dengan balon…')
    const map = matchItems(items, deduped, blocks, candidates)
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
        w: Math.min(W - Math.max(0, b.x - padX), b.w + padX * 2),
        h: Math.min(H - Math.max(0, b.y - padY), b.h + padY * 2),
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
    onProgress(100, 'Selesai')
    return { items: out, matched }
  } finally {
    await worker.terminate()
  }
}
