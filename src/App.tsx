import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Eye, EyeOff, FileArchive, FileImage, ImagePlus, Maximize } from 'lucide-react'
import ComicCanvas, { type CanvasTool, type ComicCanvasHandle } from './components/ComicCanvas'
import BottomToolbar from './components/BottomToolbar'
import PageNavBar from './components/PageNavBar'
import type { Box, ComicPage, DialogueItem, InpaintStroke } from './types'
import {
  SAMPLE_ORIGINAL,
  SAMPLE_REPLACE,
  buildCleanDialogue,
  buildDialogue,
  hasPageHeaders,
  parseScript,
  scriptForPage,
} from './utils/scriptParser'
import { downloadHD, saveBlob } from './utils/canvasRender'
import { buildResultZip, collectImages } from './utils/zipTools'
import { detectBubble } from './utils/bubbleDetect'
import { scanImage } from './services/localOcrService'

const isManual = (i: DialogueItem) => /^[mt]-/.test(i.id)

function loadImage(file: File): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve({ img, url })
    img.onerror = () => reject(new Error(`Gagal membuka gambar "${file.name}".`))
    img.src = url
  })
}

export default function App() {
  const [pages, setPages] = useState<ComicPage[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const imgs = useRef(new Map<string, HTMLImageElement>())
  const activeIdRef = useRef<string | null>(null)
  activeIdRef.current = activeId

  const [originalText, setOriginalText] = useState('')
  const [replaceText, setReplaceText] = useState('')
  const [mode, setMode] = useState<'replace' | 'clean'>('replace')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const [tool, setTool] = useState<CanvasTool>('select')
  const [brushSize, setBrushSize] = useState(30)
  const [brushColor, setBrushColor] = useState('#ffffff')
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [progressLabel, setProgressLabel] = useState('')
  const [message, setMessage] = useState('')
  const [dlOpen, setDlOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const canvasRef = useRef<ComicCanvasHandle>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const appendRef = useRef(false)

  const activeIndex = Math.max(0, pages.findIndex((p) => p.id === activeId))
  const active: ComicPage | undefined = pages[activeIndex]
  const image = active ? (imgs.current.get(active.id) ?? null) : null
  const items = active?.items ?? []
  const strokes = active?.strokes ?? []
  const activeNumber = active?.pageNumber ?? 1
  const pageKey = pages.map((p) => p.id).join('|')

  const origPageText = scriptForPage(originalText, activeNumber, activeNumber)
  const replPageText = scriptForPage(replaceText, activeNumber, activeNumber)
  const countOriginal = useMemo(() => parseScript(origPageText).length, [origPageText])
  const countReplace = useMemo(() => parseScript(replPageText).length, [replPageText])

  const pageSummaries = useMemo(
    () =>
      pages.map((pg) => ({
        number: pg.pageNumber,
        lines: parseScript(scriptForPage(originalText, pg.pageNumber, activeNumber)).length,
        placed: pg.items.filter((i) => i.isPlaced).length,
        scanned: pg.isScanned,
      })),
    [pages, originalText, activeNumber],
  )

  // Sinkronkan skrip ke tiap halaman (header `=== GAMBAR N ===`), pertahankan posisi dan item manual.
  useEffect(() => {
    const clean = mode === 'clean'
    const headers = hasPageHeaders(originalText) || hasPageHeaders(replaceText)
    setPages((prev) => {
      const act = prev.find((p) => p.id === activeIdRef.current)?.pageNumber ?? 1
      return prev.map((pg) => {
        // Tanpa header, skrip hanya berlaku untuk halaman yang sedang aktif
        if (!headers && pg.id !== activeIdRef.current) return pg
        const o = scriptForPage(originalText, pg.pageNumber, act)
        const r = scriptForPage(replaceText, pg.pageNumber, act)
        const built = clean ? buildCleanDialogue(o) : buildDialogue(o, r)
        const old = pg.items.filter((i) => !isManual(i))
        const merged = built.map((n) => {
          const prevItem = old[n.index]
          if (prevItem && !!prevItem.cleanOnly === clean && prevItem.originalText === n.originalText && prevItem.markerType === n.markerType) {
            return {
              ...n,
              id: prevItem.id,
              box: prevItem.box,
              isPlaced: prevItem.isPlaced,
              patchColor: prevItem.patchColor,
              styleId: prevItem.styleId,
              fontId: prevItem.fontId,
              lineHeight: prevItem.lineHeight,
              fontSize: prevItem.fontSize,
              align: prevItem.align,
              color: prevItem.color,
              stroke: prevItem.stroke,
              rotation: prevItem.rotation ?? 0,
            }
          }
          return n
        })
        const manual = pg.items.filter((i) => isManual(i) && !!i.cleanOnly === clean)
        return { ...pg, items: [...merged, ...manual] }
      })
    })
  }, [originalText, replaceText, mode, pageKey])

  const updateActive = (fn: (pg: ComicPage) => ComicPage) =>
    setPages((prev) => prev.map((pg) => (pg.id === activeIdRef.current ? fn(pg) : pg)))
  const setItems = (u: DialogueItem[] | ((p: DialogueItem[]) => DialogueItem[])) =>
    updateActive((pg) => ({ ...pg, items: typeof u === 'function' ? u(pg.items) : u }))
  const setStrokes = (fn: (s: InpaintStroke[]) => InpaintStroke[]) => updateActive((pg) => ({ ...pg, strokes: fn(pg.strokes) }))

  const goPage = (i: number) => {
    const pg = pages[i]
    if (!pg) return
    setActiveId(pg.id)
    setSelectedId(null)
    setDlOpen(false)
    // kanvas otomatis Fit-to-Width dan mulai dari paling atas karena gambar berganti
  }

  const openPicker = (append: boolean) => {
    if (!append && pages.length > 0 && !window.confirm('Ganti semua halaman yang sedang dikerjakan dengan gambar baru?')) return
    appendRef.current = append
    fileRef.current?.click()
  }

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (picked.length === 0) return
    const append = appendRef.current
    setMessage('Membaca gambar…')
    try {
      const files = await collectImages(picked)
      if (files.length === 0) {
        setMessage('Tidak ada gambar yang valid pada pilihan Anda.')
        return
      }
      const base = append ? pages.length : 0
      const created: ComicPage[] = []
      for (let i = 0; i < files.length; i++) {
        const { img, url } = await loadImage(files[i])
        const id = `p${Date.now()}-${base + i}`
        imgs.current.set(id, img)
        created.push({
          id,
          pageNumber: base + i + 1,
          fileName: files[i].name,
          imageUrl: url,
          width: img.naturalWidth,
          height: img.naturalHeight,
          items: [],
          strokes: [],
          isScanned: false,
        })
      }
      if (!append) {
        pages.forEach((p) => URL.revokeObjectURL(p.imageUrl))
        imgs.current.forEach((_, k) => {
          if (!created.some((c) => c.id === k)) imgs.current.delete(k)
        })
      }
      activeIdRef.current = created[0].id
      setPages(append ? [...pages, ...created] : created)
      setActiveId(created[0].id)
      setSelectedId(null)
      setMessage(`${created.length} gambar dimuat. Jalankan proses batch atau gunakan mode ketuk balon.`)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal memuat gambar.')
    }
  }

  const patchItem = (id: string, patch: Partial<DialogueItem>) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))

  const scanPages = async (targets: ComicPage[]) => {
    const list = targets.filter((pg) => pg.items.some((i) => !isManual(i)))
    if (list.length === 0) {
      setMessage('Tidak ada baris teks untuk diproses. Isi kolom teks terlebih dahulu.')
      return
    }
    setScanning(true)
    setProgress(0)
    setMessage('')
    let matched = 0
    let total = 0
    try {
      for (let i = 0; i < list.length; i++) {
        const pg = list[i]
        const img = imgs.current.get(pg.id)
        if (!img) continue
        const script = pg.items.filter((it) => !isManual(it))
        const manual = pg.items.filter(isManual)
        const res = await scanImage(img, pg.imageUrl, script, (pc, st) => {
          setProgress(Math.round(((i + pc / 100) / list.length) * 100))
          setProgressLabel(list.length > 1 ? `Memproses Gambar ${i + 1}/${list.length} —` : st)
        })
        matched += res.matched
        total += res.items.length
        setPages((prev) => prev.map((p) => (p.id === pg.id ? { ...p, items: [...res.items, ...manual], isScanned: true } : p)))
      }
      setProgress(100)
      const rest = total - matched
      const verb = mode === 'clean' ? 'terhapus' : 'terpasang'
      setMessage(
        rest === 0
          ? `Selesai: ${matched} teks ${verb} otomatis.`
          : `Selesai: ${matched} ${verb}, ${rest} belum terdeteksi. Gunakan ${mode === 'clean' ? 'Mode Ketuk Hapus Balon' : 'Mode Ketuk Balon'} untuk sisanya.`,
      )
    } catch (err) {
      setMessage(`Pemindaian gagal: ${err instanceof Error ? err.message : 'kesalahan tidak diketahui'}`)
    } finally {
      setScanning(false)
    }
  }

  const stamp = (box: Box, color: string) => {
    const next = items.find((i) => !i.isPlaced)
    const doneMsg = mode === 'clean' ? 'Semua balon sudah dibersihkan.' : 'Semua teks sudah terpasang.'
    if (!next) {
      setMessage(doneMsg)
      setTool('select')
      return
    }
    patchItem(next.id, { box, isPlaced: true, patchColor: color })
    setSelectedId(next.id)
    if (items.filter((i) => !i.isPlaced).length <= 1) {
      setTool('select')
      setMessage(doneMsg)
    }
  }

  const newItem = (partial: Partial<DialogueItem>): DialogueItem => ({
    id: `m-${Date.now()}`,
    index: items.length,
    markerType: 'bubble',
    originalText: '',
    replaceText: '',
    box: { x: 0, y: 0, w: 0, h: 0 },
    isPlaced: true,
    styleId: 'biasa',
    fontId: '',
    lineHeight: 0,
    fontSize: 0,
    align: 'center',
    color: '#000000',
    stroke: 'auto',
    patchColor: null,
    rotation: 0,
    ...partial,
  })

  const cleanTap = (x: number, y: number) => {
    if (!image) return
    const r = detectBubble(image, x, y, 0.02)
    const it = newItem({ id: `t-${Date.now()}`, cleanOnly: true, box: r.box, patchColor: r.color })
    setItems((prev) => [...prev, it])
    setSelectedId(it.id)
    setMessage('Teks raw pada balon dihapus. Ketuk balon lain atau geser kotak untuk menyesuaikan.')
  }

  const addText = () => {
    if (!image) return
    const w = image.naturalWidth * 0.25
    const h = image.naturalHeight * 0.1
    const it = newItem({
      replaceText: 'Teks baru',
      box: { x: (image.naturalWidth - w) / 2, y: (image.naturalHeight - h) / 2, w, h },
    })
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

  const downloadThis = async () => {
    setDlOpen(false)
    if (!image || !active) return
    setExporting(true)
    try {
      await downloadHD(image, items, strokes, `gambar-${active.pageNumber}.png`)
    } finally {
      setExporting(false)
    }
  }

  const downloadAll = async () => {
    setDlOpen(false)
    setExporting(true)
    try {
      const ready = pages.flatMap((pg) => {
        const img = imgs.current.get(pg.id)
        return img ? [{ img, items: pg.items, strokes: pg.strokes }] : []
      })
      const blob = await buildResultZip(ready, (d, t) => setMessage(`Membuat ZIP: ${d}/${t} halaman…`))
      saveBlob(blob, 'hasil-komik.zip')
      setMessage(`ZIP selesai: ${ready.length} halaman (hasil-komik.zip).`)
    } catch (err) {
      setMessage(`Gagal membuat ZIP: ${err instanceof Error ? err.message : 'kesalahan tidak diketahui'}`)
    } finally {
      setExporting(false)
    }
  }

  const onDownloadClick = () => {
    if (pages.length > 1) setDlOpen((o) => !o)
    else void downloadThis()
  }

  const iconBtn = 'rounded-lg p-2 text-zinc-300 hover:bg-zinc-800 active:bg-zinc-800 disabled:opacity-40'

  return (
    <div className="flex h-[100dvh] flex-col bg-zinc-950 text-zinc-100" style={{ touchAction: 'none' }}>
      <header className="relative flex shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900 px-3 py-1.5">
        <h1 className="bg-gradient-to-r from-indigo-400 to-violet-400 bg-clip-text text-base font-bold text-transparent">
          ChisaWeb Studio
        </h1>
        <div className="flex items-center">
          <button aria-label="Unggah Gambar" title="Unggah Gambar" className={iconBtn} onClick={() => openPicker(false)}>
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
          >
            {showOriginal ? <EyeOff size={20} className="text-violet-400" /> : <Eye size={20} />}
          </button>
          <button aria-label="Reset Zoom" title="Reset Zoom" className={iconBtn} disabled={!image} onClick={() => canvasRef.current?.resetView()}>
            <Maximize size={20} />
          </button>
          <button aria-label="Unduh HD" title="Unduh HD" className={iconBtn} disabled={!image || exporting} onClick={onDownloadClick}>
            <Download size={20} className={exporting ? 'animate-pulse text-violet-400' : ''} />
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept="image/*,.zip,.cbz,application/zip"
            className="hidden"
            onChange={onUpload}
          />
        </div>
        {dlOpen && (
          <div className="absolute right-2 top-full z-40 w-64 rounded-xl border border-zinc-700 bg-zinc-900 p-1 shadow-xl">
            <button onClick={downloadThis} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm active:bg-zinc-800">
              <FileImage size={16} className="text-indigo-300" /> Download Halaman Ini (PNG)
            </button>
            <button onClick={downloadAll} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm active:bg-zinc-800">
              <FileArchive size={16} className="text-violet-300" /> Download Semua Halaman (.ZIP)
            </button>
          </div>
        )}
      </header>
      {pages.length > 0 && <PageNavBar pages={pages} activeIndex={activeIndex} onGo={goPage} onAdd={() => openPicker(true)} />}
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
          pageSummaries={pageSummaries}
          activeIndex={activeIndex}
          pageCount={pages.length}
          onGoPage={goPage}
          countOriginal={countOriginal}
          countReplace={countReplace}
          onScanAll={() => scanPages(pages)}
          onScanPage={() => active && scanPages([active])}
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
