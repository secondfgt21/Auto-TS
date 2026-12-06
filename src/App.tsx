import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Eye, EyeOff, ImagePlus, Maximize } from 'lucide-react'
import ComicCanvas, { type CanvasTool, type ComicCanvasHandle } from './components/ComicCanvas'
import BottomToolbar from './components/BottomToolbar'
import type { Box, DialogueItem, InpaintStroke } from './types'
import { SAMPLE_ORIGINAL, SAMPLE_REPLACE, buildCleanDialogue, buildDialogue, getPageText, parseScript, splitPages } from './utils/scriptParser'
import { downloadHD } from './utils/canvasRender'
import { detectBubble } from './utils/bubbleDetect'
import { scanImage } from './services/localOcrService'

export default function App() {
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [imageSrc, setImageSrc] = useState('')
  const [imageName, setImageName] = useState('chisaweb')
  const [originalText, setOriginalText] = useState('')
  const [replaceText, setReplaceText] = useState('')
  const [mode, setMode] = useState<'replace' | 'clean'>('replace')
  const [page, setPage] = useState<number | null>(null)
  const [items, setItems] = useState<DialogueItem[]>([])
  const [strokes, setStrokes] = useState<InpaintStroke[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const [tool, setTool] = useState<CanvasTool>('select')
  const [brushSize, setBrushSize] = useState(30)
  const [brushColor, setBrushColor] = useState('#ffffff')
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [progressLabel, setProgressLabel] = useState('')
  const [message, setMessage] = useState('')
  const canvasRef = useRef<ComicCanvasHandle>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const pages = useMemo(() => splitPages(originalText), [originalText])
  const activePage = pages.length > 0 ? (page ?? pages[0].number) : null
  const origPageText = getPageText(originalText, activePage)
  const replPageText = getPageText(replaceText, activePage)
  const countOriginal = useMemo(() => parseScript(origPageText).length, [origPageText])
  const countReplace = useMemo(() => parseScript(replPageText).length, [replPageText])

  // Bangun ulang daftar dialog saat skrip/mode berubah, pertahankan posisi terpasang dan item manual.
  useEffect(() => {
    const clean = mode === 'clean'
    setItems((prev) => {
      const built = clean ? buildCleanDialogue(origPageText) : buildDialogue(origPageText, replPageText)
      const merged = built.map((n) => {
        const old = prev[n.index]
        if (
          old &&
          !/^[mt]-/.test(old.id) &&
          !!old.cleanOnly === clean &&
          old.originalText === n.originalText &&
          old.markerType === n.markerType
        ) {
          return { ...n, id: old.id, box: old.box, isPlaced: old.isPlaced, patchColor: old.patchColor, styleId: old.styleId, fontId: old.fontId, lineHeight: old.lineHeight, fontSize: old.fontSize, align: old.align, color: old.color, stroke: old.stroke }
        }
        return n
      })
      const manual = prev.filter((i) => /^[mt]-/.test(i.id) && !!i.cleanOnly === clean)
      return [...merged, ...manual]
    })
  }, [origPageText, replPageText, mode])

  const onUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.onload = () => {
      setImage(img)
      setImageSrc(url)
      setImageName(f.name.replace(/\.[^.]+$/, ''))
      setStrokes([])
      setSelectedId(null)
      setItems((prev) => prev.map((i) => ({ ...i, isPlaced: false })))
      setMessage('Gambar dimuat. Jalankan Auto-Scan atau gunakan Mode Ketuk Balon.')
    }
    img.onerror = () => setMessage('Gagal membuka gambar. Pastikan berkas berupa gambar yang valid.')
    img.src = url
    e.target.value = ''
  }

  const patchItem = (id: string, patch: Partial<DialogueItem>) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))

  const runScan = async () => {
    if (!image) return
    setScanning(true)
    setProgress(0)
    setMessage('')
    try {
      const res = await scanImage(image, imageSrc, items, (pc, st) => {
        setProgress(pc)
        setProgressLabel(st)
      })
      setItems(res.items)
      const rest = res.items.length - res.matched
      setMessage(
        rest === 0
          ? mode === 'clean'
            ? `Selesai: ${res.matched} teks raw dihapus otomatis.`
            : `Selesai: ${res.matched} teks terpasang otomatis.`
          : `Selesai: ${res.matched} ${mode === 'clean' ? 'terhapus' : 'terpasang'}, ${rest} belum terdeteksi. Gunakan ${mode === 'clean' ? 'Mode Ketuk Hapus Balon' : 'Mode Ketuk Balon'} untuk sisanya.`,
      )
    } catch (err) {
      setMessage(`Pemindaian gagal: ${err instanceof Error ? err.message : 'kesalahan tidak diketahui'}`)
    } finally {
      setScanning(false)
    }
  }

  const stamp = (box: Box, color: string) => {
    const next = items.find((i) => !i.isPlaced)
    if (!next) {
      setMessage(mode === 'clean' ? 'Semua balon sudah dibersihkan.' : 'Semua teks sudah terpasang.')
      setTool('select')
      return
    }
    patchItem(next.id, {
      box,
      isPlaced: true,
      patchColor: color,
    })
    setSelectedId(next.id)
    if (items.filter((i) => !i.isPlaced).length <= 1) {
      setTool('select')
      setMessage(mode === 'clean' ? 'Semua balon sudah dibersihkan.' : 'Semua teks sudah terpasang.')
    }
  }

  const cleanTap = (x: number, y: number) => {
    if (!image) return
    const r = detectBubble(image, x, y, 0.02)
    const it: DialogueItem = {
      id: `t-${Date.now()}`,
      index: items.length,
      markerType: 'bubble',
      originalText: '',
      replaceText: '',
      cleanOnly: true,
      box: r.box,
      isPlaced: true,
      styleId: 'biasa',
      fontId: '',
      lineHeight: 0,
      fontSize: 0,
      align: 'center',
      color: '#000000',
      stroke: 'auto',
      patchColor: r.color,
    }
    setItems((prev) => [...prev, it])
    setSelectedId(it.id)
    setMessage('Teks raw pada balon dihapus. Ketuk balon lain atau geser kotak untuk menyesuaikan.')
  }

  const addText = () => {
    if (!image) return
    const w = image.naturalWidth * 0.25
    const h = image.naturalHeight * 0.1
    const it: DialogueItem = {
      id: `m-${Date.now()}`,
      index: items.length,
      markerType: 'bubble',
      originalText: '',
      replaceText: 'Teks baru',
      box: { x: (image.naturalWidth - w) / 2, y: (image.naturalHeight - h) / 2, w, h },
      isPlaced: true,
      styleId: 'biasa',
      fontId: '',
      lineHeight: 0,
      fontSize: 0,
      align: 'center',
      color: '#000000',
      stroke: 'auto',
      patchColor: null,
    }
    setItems((prev) => [...prev, it])
    setSelectedId(it.id)
  }

  const swap = (i: number) =>
    setItems((prev) => {
      const n = [...prev]
      const a = n[i]
      const b = n[i + 1]
      n[i] = { ...a, replaceText: b.replaceText }
      n[i + 1] = { ...b, replaceText: a.replaceText }
      return n
    })

  const iconBtn = 'rounded-lg p-2 text-zinc-300 hover:bg-zinc-800 active:bg-zinc-800 disabled:opacity-40'

  return (
    <div className="flex h-[100dvh] flex-col bg-zinc-950 text-zinc-100" style={{ touchAction: 'none' }}>
      <header className="flex shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900 px-3 py-1.5">
        <h1 className="bg-gradient-to-r from-indigo-400 to-violet-400 bg-clip-text text-base font-bold text-transparent">
          ChisaWeb Studio
        </h1>
        <div className="flex items-center">
          <button aria-label="Unggah Gambar" title="Unggah Gambar" className={iconBtn} onClick={() => fileRef.current?.click()}>
            <ImagePlus size={20} />
          </button>
          <button
            aria-label="Intip Gambar Asli"
            title="Intip Asli"
            className={iconBtn}
            disabled={!image}
            onPointerDown={() => setShowOriginal(true)}
            onPointerUp={() => setShowOriginal(false)}
            onPointerLeave={() => setShowOriginal(false)}
            onClick={() => setShowOriginal((v) => v)}
          >
            {showOriginal ? <EyeOff size={20} className="text-violet-400" /> : <Eye size={20} />}
          </button>
          <button aria-label="Reset Zoom" title="Reset Zoom" className={iconBtn} disabled={!image} onClick={() => canvasRef.current?.resetView()}>
            <Maximize size={20} />
          </button>
          <button
            aria-label="Unduh HD"
            title="Unduh HD"
            className={iconBtn}
            disabled={!image}
            onClick={() => image && downloadHD(image, items, strokes, imageName)}
          >
            <Download size={20} />
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onUpload} />
        </div>
      </header>
      <main className="min-h-0" style={{ flex: '3 1 0' }}>
        <ComicCanvas
          ref={canvasRef}
          image={image}
          items={items}
          strokes={strokes}
          selectedId={selectedId}
          showOriginal={showOriginal}
          tool={tool}
          brushSize={brushSize}
          brushColor={brushColor}
          onSelect={setSelectedId}
          onItemsChange={setItems}
          onStrokeAdd={(s) => setStrokes((p) => [...p, s])}
          onColorPicked={(c) => {
            setBrushColor(c)
            setTool('brush')
          }}
          onStamp={stamp}
          onCleanTap={cleanTap}
        />
      </main>
      <section className="min-h-0" style={{ flex: '1 1 0' }}>
        <BottomToolbar
          mode={mode}
          onModeChange={(m) => {
            setMode(m)
            setTool('select')
          }}
          originalText={originalText}
          replaceText={replaceText}
          onOriginalChange={setOriginalText}
          onReplaceChange={setReplaceText}
          onSample={() => {
            setOriginalText(SAMPLE_ORIGINAL)
            setReplaceText(SAMPLE_REPLACE)
          }}
          pages={pages}
          page={activePage}
          onPageChange={setPage}
          countOriginal={countOriginal}
          countReplace={countReplace}
          onScan={runScan}
          scanning={scanning}
          progress={progress}
          progressLabel={progressLabel}
          hasImage={!!image}
          tool={tool}
          onToolChange={setTool}
          brushSize={brushSize}
          onBrushSize={setBrushSize}
          brushColor={brushColor}
          onBrushColor={setBrushColor}
          onUndo={() => setStrokes((p) => p.slice(0, -1))}
          canUndo={strokes.length > 0}
          items={items}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onItemChange={patchItem}
          onAddText={addText}
          onSwap={swap}
          message={message}
        />
      </section>
    </div>
  )
}
