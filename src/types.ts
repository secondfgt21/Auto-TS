/** Jenis penanda: '-' balon, '[' kotak, '<' luar, '**' kecil */
export type MarkerType = 'bubble' | 'box' | 'outside' | 'small'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface DialogueItem {
  id: string
  index: number
  markerType: MarkerType
  /** Balon yang dipisahkan `//` berbagi ID grup yang sama */
  connectedGroupId?: number
  originalText: string
  replaceText: string
  /** Kotak dalam piksel gambar asli */
  box: Box
  isPlaced: boolean
  /** Mode Hapus Teks Balon: hanya render tambalan bersih tanpa teks baru */
  cleanOnly?: boolean
  /** ID preset gaya Ainz */
  styleId: string
  /** Penimpaan font ('' = ikut preset) */
  fontId: string
  /** Penimpaan line-height (0 = ikut preset) */
  lineHeight: number
  /** 0 = ukuran otomatis */
  fontSize: number
  align: 'center' | 'left'
  color: string
  /** 'auto' = ikut preset Ainz */
  stroke: 'auto' | 'none' | 'white' | 'black'
  /** Warna tambalan penutup teks lama */
  patchColor: string | null
  /** Kemiringan teks dalam derajat (-45 hingga +45, default 0) */
  rotation: number
}

export interface InpaintStroke {
  points: { x: number; y: number }[]
  size: number
  color: string
}

export interface PageChunk {
  label: string
  number: number
  text: string
}

/** Satu halaman komik beserta data kerjanya sendiri */
export interface ComicPage {
  id: string
  pageNumber: number
  fileName: string
  imageUrl: string
  width: number
  height: number
  items: DialogueItem[]
  strokes: InpaintStroke[]
  isScanned: boolean
}
