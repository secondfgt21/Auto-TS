import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { Box, DialogueItem, InpaintStroke } from '../types'
import { ensureFonts, pickPixel, renderScene, sampleDominantColor } from '../utils/canvasRender'
import { detectBubble } from '../utils/bubbleDetect'

export type CanvasTool = 'select' | 'brush' | 'eyedropper' | 'stamp'

export interface ComicCanvasHandle {
  zoomIn: () => void
  zoomOut: () => void
  resetView: () => void
}

interface Props {
  image: HTMLImageElement | null
  items: DialogueItem[]
  strokes: InpaintStroke[]
  selectedId: string | null
  showOriginal: boolean
  tool: CanvasTool
  brushSize: number
  brushColor: string
  onSelect: (id: string | null) => void
  onItemsChange: (items: DialogueItem[]) => void
  onStrokeAdd: (s: InpaintStroke) => void
  onColorPicked: (color: string) => void
  onStamp: (box: Box, color: string) => void
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number }
  | { kind: 'move'; id: string; sx: number; sy: number; ix: number; iy: number }
  | { kind: 'resize'; id: string; sx: number; sy: number; iw: number; ih: number }
  | { kind: 'brush' }
  | { kind: 'stamp'; sx: number; sy: number; cx: number; cy: number }
  | null

const HANDLE = 28 // piksel layar

const ComicCanvas = forwardRef<ComicCanvasHandle, Props>(function ComicCanvas(p, ref) {
  const { image, items, strokes, selectedId, showOriginal, tool } = p
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const [fit, setFit] = useState(1)
  const dragRef = useRef<Drag>(null)
  const liveStroke = useRef<InpaintStroke | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const liveRect = useRef<Box | null>(null)
  const pinch = useRef<{ dist: number; zoom: number } | null>(null)
  const [, force] = useState(0)
  const [fontsReady, setFontsReady] = useState(false)

  useEffect(() => {
    let alive = true
    ensureFonts().then(() => alive && setFontsReady(true))
    return () => {
      alive = false
    }
  }, [])

  const scale = fit * view.zoom

  const centerView = useCallback(() => {
    const box = boxRef.current
    if (!box || !image) return
    const f = Math.min(box.clientWidth / image.naturalWidth, box.clientHeight / image.naturalHeight)
    setFit(f)
    setView({
      zoom: 1,
      x: (box.clientWidth - image.naturalWidth * f) / 2,
      y: (box.clientHeight - image.naturalHeight * f) / 2,
    })
  }, [image])

  useLayoutEffect(() => {
    centerView()
  }, [centerView])

  useEffect(() => {
    const ro = new ResizeObserver(() => centerView())
    if (boxRef.current) ro.observe(boxRef.current)
    return () => ro.disconnect()
  }, [centerView])

  const zoomBy = useCallback(
    (factor: number) => {
      const box = boxRef.current
      if (!box) return
      setView((v) => {
        const nz = Math.min(8, Math.max(0.5, v.zoom * factor))
        const k = nz / v.zoom
        const cx = box.clientWidth / 2
        const cy = box.clientHeight / 2
        return { zoom: nz, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
      })
    },
    [],
  )

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomBy(1.3),
    zoomOut: () => zoomBy(1 / 1.3),
    resetView: centerView,
  }))

  // Render
  const draw = useCallback(() => {
    const c = canvasRef.current
    if (!c || !image) return
    c.width = image.naturalWidth
    c.height = image.naturalHeight
    const ctx = c.getContext('2d')
    if (!ctx) return
    const all = liveStroke.current ? [...strokes, liveStroke.current] : strokes
    renderScene(ctx, image, fontsReady ? items : items.map((i) => ({ ...i, replaceText: '' })), all, showOriginal)
    if (liveRect.current) {
      ctx.strokeStyle = '#a78bfa'
      ctx.lineWidth = 2 / scale
      ctx.strokeRect(liveRect.current.x, liveRect.current.y, liveRect.current.w, liveRect.current.h)
    }
    const sel = !showOriginal && tool === 'select' ? items.find((i) => i.id === selectedId && i.isPlaced) : undefined
    if (sel) {
      const lw = 2 / scale
      ctx.strokeStyle = '#818cf8'
      ctx.lineWidth = lw
      ctx.setLineDash([6 / scale, 4 / scale])
      ctx.strokeRect(sel.box.x, sel.box.y, sel.box.w, sel.box.h)
      ctx.setLineDash([])
      const hs = HANDLE / scale / 1.6
      ctx.fillStyle = '#6366f1'
      ctx.fillRect(sel.box.x + sel.box.w - hs / 2, sel.box.y + sel.box.h - hs / 2, hs, hs)
    }
  }, [image, items, strokes, showOriginal, selectedId, tool, scale, fontsReady])

  useEffect(draw, [draw])

  const toImage = (cx: number, cy: number) => {
    const r = boxRef.current!.getBoundingClientRect()
    return { x: (cx - r.left - view.x) / scale, y: (cy - r.top - view.y) / scale }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (!image) return
    boxRef.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom }
      dragRef.current = null
      liveStroke.current = null
      return
    }
    const pt = toImage(e.clientX, e.clientY)
    if (tool === 'eyedropper') {
      p.onColorPicked(pickPixel(image, Math.max(0, Math.min(image.naturalWidth - 1, pt.x)), Math.max(0, Math.min(image.naturalHeight - 1, pt.y))))
      return
    }
    if (tool === 'stamp') {
      dragRef.current = { kind: 'stamp', sx: pt.x, sy: pt.y, cx: e.clientX, cy: e.clientY }
      return
    }
    if (tool === 'brush') {
      liveStroke.current = { points: [pt], size: p.brushSize, color: p.brushColor }
      dragRef.current = { kind: 'brush' }
      draw()
      return
    }
    // select
    const sel = items.find((i) => i.id === selectedId && i.isPlaced)
    if (sel) {
      const hs = HANDLE / scale
      if (pt.x >= sel.box.x + sel.box.w - hs && pt.x <= sel.box.x + sel.box.w + hs / 2 && pt.y >= sel.box.y + sel.box.h - hs && pt.y <= sel.box.y + sel.box.h + hs / 2) {
        dragRef.current = { kind: 'resize', id: sel.id, sx: pt.x, sy: pt.y, iw: sel.box.w, ih: sel.box.h }
        return
      }
    }
    const hit = [...items].reverse().filter((i) => i.isPlaced).find((i) => pt.x >= i.box.x && pt.x <= i.box.x + i.box.w && pt.y >= i.box.y && pt.y <= i.box.y + i.box.h)
    if (hit) {
      p.onSelect(hit.id)
      dragRef.current = { kind: 'move', id: hit.id, sx: pt.x, sy: pt.y, ix: hit.box.x, iy: hit.box.y }
    } else {
      p.onSelect(null)
      dragRef.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, px: view.x, py: view.y }
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      const nz = Math.min(8, Math.max(0.5, pinch.current.zoom * (d / pinch.current.dist)))
      setView((v) => ({ ...v, zoom: nz }))
      return
    }
    const d = dragRef.current
    if (!d) return
    if (d.kind === 'pan') {
      setView((v) => ({ ...v, x: d.px + e.clientX - d.sx, y: d.py + e.clientY - d.sy }))
    } else if (d.kind === 'brush' && liveStroke.current) {
      liveStroke.current.points.push(toImage(e.clientX, e.clientY))
      draw()
    } else if (d.kind === 'stamp') {
      const pt = toImage(e.clientX, e.clientY)
      liveRect.current = { x: Math.min(pt.x, d.sx), y: Math.min(pt.y, d.sy), w: Math.abs(pt.x - d.sx), h: Math.abs(pt.y - d.sy) }
      draw()
    } else if (d.kind === 'move') {
      const pt = toImage(e.clientX, e.clientY)
      p.onItemsChange(items.map((i) => (i.id === d.id ? { ...i, box: { ...i.box, x: d.ix + pt.x - d.sx, y: d.iy + pt.y - d.sy } } : i)))
    } else if (d.kind === 'resize') {
      const pt = toImage(e.clientX, e.clientY)
      p.onItemsChange(
        items.map((i) =>
          i.id === d.id ? { ...i, box: { ...i.box, w: Math.max(20, d.iw + pt.x - d.sx), h: Math.max(20, d.ih + pt.y - d.sy) } } : i,
        ),
      )
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (dragRef.current?.kind === 'brush' && liveStroke.current) {
      p.onStrokeAdd(liveStroke.current)
      liveStroke.current = null
      force((n) => n + 1)
    }
    const dr = dragRef.current
    if (dr?.kind === 'stamp' && image) {
      const moved = Math.hypot(e.clientX - dr.cx, e.clientY - dr.cy)
      const rect = liveRect.current
      liveRect.current = null
      if (moved > 14 && rect && rect.w > 12 && rect.h > 12) {
        p.onStamp(rect, sampleDominantColor(image, rect.x, rect.y, rect.w, rect.h))
      } else {
        const r = detectBubble(image, dr.sx, dr.sy)
        p.onStamp(r.box, r.color)
      }
      draw()
    }
    dragRef.current = null
  }

  return (
    <div
      ref={boxRef}
      className="relative h-full w-full overflow-hidden bg-zinc-950"
      style={{ touchAction: 'none', cursor: tool === 'select' ? 'grab' : 'crosshair' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {image ? (
        <canvas
          ref={canvasRef}
          className="absolute left-0 top-0 origin-top-left shadow-lg"
          style={{
            width: image.naturalWidth,
            height: image.naturalHeight,
            transform: `translate(${view.x}px, ${view.y}px) scale(${scale})`,
          }}
        />
      ) : (
        <div className="flex h-full items-center justify-center p-6 text-center text-sm text-zinc-500">
          Belum ada gambar. Ketuk ikon unggah di bar atas untuk memilih halaman komik.
        </div>
      )}
      {image && (
        <div className="absolute bottom-3 right-3 flex flex-col gap-2" onPointerDown={(e) => e.stopPropagation()}>
          <button
            aria-label="Perbesar"
            onClick={() => zoomBy(1.3)}
            className="rounded-full border border-zinc-700 bg-zinc-900/90 p-3 text-zinc-100 active:bg-zinc-800"
          >
            <Plus size={18} />
          </button>
          <button
            aria-label="Perkecil"
            onClick={() => zoomBy(1 / 1.3)}
            className="rounded-full border border-zinc-700 bg-zinc-900/90 p-3 text-zinc-100 active:bg-zinc-800"
          >
            <Minus size={18} />
          </button>
        </div>
      )}
    </div>
  )
})

export default ComicCanvas
