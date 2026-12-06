/**
 * Ringkasan ketentuan typesetter dari `docs/Ainz.json` (ekspor gaya teks "Ainz", 14 gaya).
 *
 * Nilai yang seragam di seluruh gaya Ainz:
 * - Perataan paragraf: tengah (`center`)
 * - Warna teks: hitam (#000000)
 * - Tracking: 0, skala horizontal 100% (kecuali "Ngeri": 90%)
 * - Outline: luar (`outer`), putih, 3px (4px untuk SFX); gaya Audio/Getar/Senang/Ngeri tanpa outline
 * - Leading otomatis: 110% (bervariasi per gaya, lihat `lineHeight`)
 *
 * Dua font pada Ainz.json tidak tersedia di folder `public/fonts` (Beatific Margella & Arnold 2.1);
 * gaya "Senang" dipetakan ke Pascual Ferry dan SFX Arnold dipetakan ke Crudex.
 * "Dalam Hati" memakai CCMightyMouth Italic yang tidak disertakan, sehingga dipakai
 * CCMightyMouth Regular dengan italic sintetis.
 */
import type { DialogueItem, MarkerType } from '../types'

export interface AinzFont {
  id: string
  /** Nama family pada @font-face */
  family: string
  label: string
  file: string
  /** Keterangan singkat gaya huruf untuk pratinjau */
  note: string
}

/** 11 font komik pada folder /fonts/ */
export const AINZ_FONTS: AinzFont[] = [
  { id: 'mightymouth', family: 'CCMightyMouth', label: 'CC Mighty Mouth', file: 'CCMightyMouth Regular.otf', note: 'Dialog umum' },
  { id: 'sezyou', family: 'Sez You', label: 'Sez You', file: 'Sez-You-Regular.otf', note: 'Teriakan' },
  { id: 'rosehip', family: 'SS Rosehip', label: 'SS Rosehip', file: 'SS Rosehip.otf', note: 'Kotak narasi' },
  { id: 'friendfoe', family: 'Friend Or Foe Tall', label: 'Friend Or Foe Tall', file: 'Friend Or Foe Tall.otf', note: 'Sistem' },
  { id: 'orangefizz', family: 'Orange Fizz', label: 'Orange Fizz', file: 'orangefizz.ttf', note: 'Narasi' },
  { id: 'handofsean', family: 'Hand Of Sean', label: 'Hand Of Sean', file: 'Hand Of Sean Regular.ttf', note: 'Teks layar / tulisan tangan' },
  { id: 'downwardfall', family: 'DK Downward Fall', label: 'DK Downward Fall', file: 'DK Downward Fall.otf', note: 'Lainnya' },
  { id: 'ultimatum', family: 'CCUltimatum Italic', label: 'CC Ultimatum Italic', file: 'CCUltimatum Regular Italic.otf', note: 'Audio / suara' },
  { id: 'pascual', family: 'CCPascualFerry', label: 'CC Pascual Ferry', file: 'CCPascualFerry.otf', note: 'Getar / senang' },
  { id: 'boardinghouse', family: 'DK Boarding House III', label: 'DK Boarding House III', file: 'DK Boarding House III.otf', note: 'Ngeri' },
  { id: 'crudex', family: 'Crudex', label: 'Crudex', file: 'Crudex.ttf', note: 'SFX' },
]

export interface AinzPreset {
  id: string
  label: string
  /** Kategori untuk tombol Preset Cepat */
  category: string
  fontId: string
  /** Ukuran font acuan (pt) dari Ainz.json */
  refSize: number
  caps: boolean
  italic: boolean
  bold: boolean
  /** Skala horizontal (1 = 100%) */
  hScale: number
  /** Line-height (kelipatan ukuran font) */
  lineHeight: number
  align: 'center' | 'left'
  /** Tebal outline luar dalam px pada ukuran acuan; 0 = tanpa outline */
  strokePx: number
  strokeColor: 'white' | 'black'
  /** Skala tambahan ukuran hasil auto-fit */
  sizeScale: number
}

const base = {
  italic: false,
  bold: false,
  hScale: 1,
  align: 'center' as const,
  strokePx: 3,
  strokeColor: 'white' as const,
  sizeScale: 1,
  caps: false,
}

export const AINZ_PRESETS: AinzPreset[] = [
  { ...base, id: 'biasa', label: 'Dialog Utama', category: 'Dialog', fontId: 'mightymouth', refSize: 22, lineHeight: 1.1 },
  { ...base, id: 'dalamhati', label: 'Pikiran / Italic', category: 'Pikiran', fontId: 'mightymouth', refSize: 22, lineHeight: 1.1, italic: true },
  { ...base, id: 'teriak', label: 'Teriakan', category: 'Teriakan', fontId: 'sezyou', refSize: 35, lineHeight: 1.1 },
  { ...base, id: 'kotak', label: 'Narasi / Kotak', category: 'Narasi', fontId: 'rosehip', refSize: 25, lineHeight: 1.2 },
  { ...base, id: 'sistem', label: 'Sistem', category: 'Sistem', fontId: 'friendfoe', refSize: 50, lineHeight: 0.9, caps: true },
  { ...base, id: 'narasi', label: 'Narasi Panjang', category: 'Narasi', fontId: 'orangefizz', refSize: 45, lineHeight: 1.2 },
  { ...base, id: 'st', label: 'Teks Layar / Luar', category: 'Luar', fontId: 'handofsean', refSize: 30, lineHeight: 1.3 },
  { ...base, id: 'lain', label: 'Lainnya', category: 'Lainnya', fontId: 'downwardfall', refSize: 25, lineHeight: 1.1 },
  { ...base, id: 'audio', label: 'Audio / Suara', category: 'SFX', fontId: 'ultimatum', refSize: 35, lineHeight: 1.15, caps: true, strokePx: 0 },
  { ...base, id: 'getar', label: 'Getar / Senang', category: 'SFX', fontId: 'pascual', refSize: 35, lineHeight: 1.1, bold: true, strokePx: 0 },
  { ...base, id: 'ngeri', label: 'Ngeri', category: 'SFX', fontId: 'boardinghouse', refSize: 35, lineHeight: 1.1, caps: true, italic: true, hScale: 0.9, strokePx: 0 },
  { ...base, id: 'sfx', label: 'SFX', category: 'SFX', fontId: 'crudex', refSize: 44, lineHeight: 1.1, strokePx: 4 },
  { ...base, id: 'kecil', label: 'Teks Kecil', category: 'Kecil', fontId: 'mightymouth', refSize: 22, lineHeight: 1.1, sizeScale: 0.7 },
]

/** Preset cepat yang ditampilkan di tab Edit Teks */
export const QUICK_PRESET_IDS = ['biasa', 'kotak', 'dalamhati', 'teriak', 'sfx', 'kecil', 'sistem', 'st']

/** Gaya bawaan berdasarkan penanda scanlation */
export const MARKER_DEFAULT_PRESET: Record<MarkerType, string> = {
  bubble: 'biasa', // `-`
  box: 'kotak', // `[`
  outside: 'st', // `<`
  small: 'kecil', // `**`
}

/** Jarak tepi balon: teks dibatasi 92% lebar/tinggi kotak. */
export const EDGE_FILL = 0.92
export const MIN_FONT = 6
export const DEFAULT_TEXT_COLOR = '#000000'

export const getPreset = (id: string): AinzPreset => AINZ_PRESETS.find((p) => p.id === id) ?? AINZ_PRESETS[0]
export const getFont = (id: string): AinzFont => AINZ_FONTS.find((f) => f.id === id) ?? AINZ_FONTS[0]

export interface ResolvedStyle {
  family: string
  caps: boolean
  italic: boolean
  bold: boolean
  hScale: number
  lineHeight: number
  /** Tebal outline relatif terhadap ukuran font (em), 0 = tanpa outline */
  strokeEm: number
  strokeColor: 'white' | 'black'
  sizeScale: number
  refSize: number
}

/** Gabungkan preset Ainz dengan penimpaan manual pada item. */
export function resolveStyle(item: Pick<DialogueItem, 'styleId' | 'fontId' | 'lineHeight' | 'stroke'>): ResolvedStyle {
  const p = getPreset(item.styleId)
  const font = getFont(item.fontId || p.fontId)
  // Outline luar Photoshop (px) dikonversi ke lebar garis kanvas (di tengah tepi) relatif ukuran font.
  const presetEm = p.strokePx > 0 ? (p.strokePx / p.refSize) * 1.6 : 0
  let strokeEm = presetEm
  let strokeColor = p.strokeColor
  if (item.stroke === 'none') strokeEm = 0
  else if (item.stroke === 'white' || item.stroke === 'black') {
    strokeEm = presetEm || 0.18
    strokeColor = item.stroke
  }
  return {
    family: font.family,
    caps: p.caps,
    italic: p.italic,
    bold: p.bold,
    hScale: p.hScale,
    lineHeight: item.lineHeight > 0 ? item.lineHeight : p.lineHeight,
    strokeEm,
    strokeColor,
    sizeScale: p.sizeScale,
    refSize: p.refSize,
  }
}
