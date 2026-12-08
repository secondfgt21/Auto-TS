import { DEFAULT_TEXT_COLOR, MARKER_DEFAULT_PRESET } from '../config/ainzRules'
import type { DialogueItem, MarkerType, PageChunk } from '../types'

export interface ParsedSegment {
  index: number
  markerType: MarkerType
  /** Teks bersih tanpa simbol penanda */
  cleanText: string
  connectedGroupId?: number
  groupPart?: number
  groupTotal?: number
}

/** Pemisah halaman toleran: `=== GAMBAR 1===`, `==GAMBAR 2 ==`, dst. */
const PAGE_RE = /^={2,}\s*GAMBAR\s*(\d+)\s*={2,}$/i

/** Pisahkan input menjadi potongan per halaman bila ada `=== GAMBAR N ===`. */
export function splitPages(input: string): PageChunk[] {
  const lines = input.split(/\r?\n/)
  const chunks: PageChunk[] = []
  let current: PageChunk | null = null
  for (const line of lines) {
    const m = line.trim().match(PAGE_RE)
    if (m) {
      current = { label: `Gambar ${m[1]}`, number: parseInt(m[1], 10), text: '' }
      chunks.push(current)
    } else if (current) {
      current.text += line + '\n'
    }
  }
  return chunks
}

export function detectMarker(line: string): { type: MarkerType; rest: string } {
  const t = line.trim()
  if (t.startsWith('**')) return { type: 'small', rest: t.slice(2) }
  if (t.startsWith('[')) return { type: 'box', rest: t.slice(1) }
  if (t.startsWith('<')) return { type: 'outside', rest: t.slice(1) }
  if (t.startsWith('-')) return { type: 'bubble', rest: t.slice(1) }
  return { type: 'bubble', rest: t }
}

/** Bersihkan sisa simbol penanda, pertahankan tanda baca komik (!? — …). */
export function cleanMarkerSymbols(text: string): string {
  return text
    .replace(/\*\*/g, '')
    .replace(/\/\//g, ' ')
    .replace(/^[\s\-\[<]+/, '')
    .replace(/\]\s*$/, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** Parse skrip berpenanda menjadi daftar segmen berurutan. */
export function parseScript(input: string): ParsedSegment[] {
  const result: ParsedSegment[] = []
  let groupCounter = 0
  for (const rawLine of input.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || PAGE_RE.test(line)) continue
    const { type, rest } = detectMarker(line)
    const parts = rest
      .split('//')
      .map((p) => cleanMarkerSymbols(p))
      .filter((p) => p.length > 0)
    if (parts.length === 0) continue
    if (parts.length === 1) {
      result.push({ index: result.length, markerType: type, cleanText: parts[0] })
    } else {
      groupCounter++
      parts.forEach((p, i) => {
        result.push({
          index: result.length,
          markerType: type,
          cleanText: p,
          connectedGroupId: groupCounter,
          groupPart: i + 1,
          groupTotal: parts.length,
        })
      })
    }
  }
  return result
}

/**
 * Ambil bagian skrip untuk halaman bernomor `pageNumber`.
 * Tanpa header `=== GAMBAR N ===`, seluruh skrip hanya berlaku untuk halaman aktif.
 */
export function scriptForPage(input: string, pageNumber: number, activePageNumber: number): string {
  const chunks = splitPages(input)
  if (chunks.length === 0) return pageNumber === activePageNumber ? input : ''
  return chunks
    .filter((c) => c.number === pageNumber)
    .map((c) => c.text)
    .join('\n')
}

export const hasPageHeaders = (input: string): boolean => splitPages(input).length > 0

/** Ambil teks untuk halaman tertentu (atau seluruh teks bila tanpa pemisah). */
export function getPageText(input: string, pageNumber: number | null): string {
  const pages = splitPages(input)
  if (pages.length === 0 || pageNumber === null) return input
  return pages.find((p) => p.number === pageNumber)?.text ?? ''
}

/** Mode Hapus Teks Balon: hanya Teks Raw, tanpa teks pengganti. */
export function buildCleanDialogue(rawInput: string): DialogueItem[] {
  return buildDialogue(rawInput, '').map((i) => ({ ...i, cleanOnly: true }))
}

/** Pasangkan Teks Asli dan Teks Replace berdasarkan indeks urut menjadi daftar dialog. */
export function buildDialogue(originalInput: string, replaceInput: string): DialogueItem[] {
  const o = parseScript(originalInput)
  const r = parseScript(replaceInput)
  return o.map((seg, i) => ({
    id: `d${i}-${Math.random().toString(36).slice(2, 7)}`,
    index: i,
    markerType: seg.markerType,
    connectedGroupId: seg.connectedGroupId,
    originalText: seg.cleanText,
    replaceText: r[i]?.cleanText ?? '',
    box: { x: 0, y: 0, w: 0, h: 0 },
    isPlaced: false,
    styleId: MARKER_DEFAULT_PRESET[seg.markerType],
    fontId: '',
    lineHeight: 0,
    fontSize: 0,
    align: 'center',
    color: DEFAULT_TEXT_COLOR,
    stroke: 'auto',
    patchColor: null,
    rotation: 0,
  }))
}

export const SAMPLE_ORIGINAL = `=== GAMBAR 1 ===
- you...
[ status window
< 12:00
** uhuk...
- what? // no way!
=== GAMBAR 2 ===
- hello!
< SALE`

export const SAMPLE_REPLACE = `=== GAMBAR 1 ===
- kamu...
[ jendela status
< 12:00
** uhuk...
- apa? // mustahil!
=== GAMBAR 2 ===
- halo!
< DISKON`
