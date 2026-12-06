import JSZip from 'jszip'
import { renderPageBlob } from './canvasRender'
import type { DialogueItem, InpaintStroke } from '../types'

const IMG_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i

export const naturalCompare = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

export const sortFilesNatural = (files: File[]): File[] => [...files].sort((a, b) => naturalCompare(a.name, b.name))

const mimeOf = (name: string): string => {
  const e = name.split('.').pop()?.toLowerCase()
  return e === 'jpg' || e === 'jpeg' ? 'image/jpeg' : e === 'webp' ? 'image/webp' : e === 'gif' ? 'image/gif' : e === 'bmp' ? 'image/bmp' : e === 'avif' ? 'image/avif' : 'image/png'
}

/** Ekstrak semua gambar dari berkas .zip/.cbz, terurut natural berdasarkan nama. */
export async function extractImagesFromArchive(file: File): Promise<File[]> {
  const zip = await JSZip.loadAsync(file)
  const entries = Object.values(zip.files).filter((f) => !f.dir && IMG_RE.test(f.name) && !f.name.includes('__MACOSX'))
  entries.sort((a, b) => naturalCompare(a.name, b.name))
  const out: File[] = []
  for (const e of entries) {
    const blob = await e.async('blob')
    const base = e.name.split('/').pop() ?? e.name
    out.push(new File([blob], base, { type: mimeOf(base) }))
  }
  return out
}

/** Kumpulkan gambar dari pilihan file (gambar biasa + arsip), terurut natural. */
export async function collectImages(files: File[]): Promise<File[]> {
  const images: File[] = []
  for (const f of sortFilesNatural(files)) {
    if (/\.(zip|cbz)$/i.test(f.name)) images.push(...(await extractImagesFromArchive(f)))
    else if (f.type.startsWith('image/') || IMG_RE.test(f.name)) images.push(f)
  }
  return images
}

export interface ExportPage {
  img: HTMLImageElement
  items: DialogueItem[]
  strokes: InpaintStroke[]
}

/** Render semua halaman 1:1 lalu paketkan ke satu ZIP (001.png, 002.png, ...). */
export async function buildResultZip(pages: ExportPage[], onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const zip = new JSZip()
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]
    zip.file(`${String(i + 1).padStart(3, '0')}.png`, await renderPageBlob(p.img, p.items, p.strokes))
    onProgress?.(i + 1, pages.length)
  }
  return zip.generateAsync({ type: 'blob' })
}
