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
  /** 0 = ukuran otomatis */
  fontSize: number
  align: 'center' | 'left'
  color: string
  stroke: 'none' | 'white' | 'black'
  /** Warna tambalan penutup teks lama */
  patchColor: string | null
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
