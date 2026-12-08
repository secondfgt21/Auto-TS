import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react'
import type { Box, DialogueItem, InpaintStroke } from '../types'
import { ensureFonts, pickPixel, renderScene, sampleDominantColor } from '../utils/canvasRender'
import { detectBubble } from '../utils/bubbleDetect'

export type CanvasTool = 'select' | 'brush' | 'eyedropper' | 'stamp' | 'cleanTap'

export interface ComicCanvasHandle {
  zoomIn: () => void
  zoomOut: () => void
  /** Reset: pas lebar layar, mulai dari paling atas halaman */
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
  onCleanTap: (x: number, y: number) => void
}

interface View {
  scale: number
  x: number
  y: number
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number; moved: boolean; hitId: string | null }
  | { kind: 'move'; id: string; sx: number; sy: number; ix: number; iy: number }
  | { kind: 'resize'; id: string; sx: number; sy: number; iw: number; ih: number }
  | { kind: 'rotate'; id: string; cx: number; cy: number; startAngle: number; startRot: number }
  | { kind: 'brush' }
  | { kind: 'stamp'; sx: number; sy: number; cx: number; cy: number }
  | { kind: 'tap'; sx: number; sy: number; cx: number; cy: number }
  | null

const HANDLE = 28 // piksel layar
const ROT_GAP = 30 // jarak pegangan putar di atas tepi atas kotak (piksel layar)
const MAX_REL = 10 // skala maksimum relatif terhadap fit-lebar
const MIN_REL = 0.5

/** Ubah titik koordinat gambar ke koordinat lokal kotak (memperhitungkan rotasi kotak). */
function toLocalPoint(pt: { x: number; y: number }, box: Box, rotationDeg: number) {
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const rad = (-(rotationDeg || 0) * Math.PI) / 180
  const dx = pt.x - cx
  const dy = pt.y - cy
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }
}

const ComicCanvas = forwardRef<ComicCanvasHandle, Props>(function ComicCanvas(p, ref) {
  const { image, items, strokes, selectedId, showOriginal, tool } = p
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<View>({ scale: 1, x: 0, y: 0 })
  const fitRef = useRef(1)
  const [view, setViewState] = useState<View>(viewRef.current)
  const [boxSize, setBoxSize] = useState({ w: 1, h: 1 })
  const dragRef = useRef<Drag>(null)
  const liveStroke = useRef<InpaintStroke | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const liveRect = useRef<Box | null>(null)
  const pinch = useRef<{ dist: number; mx: number; my: number } | null>(null)
  const velocity = useRef({ vx: 0, vy: 0, t: 0 })
  const raf = useRef(0)
  const [, force] = useState(0)
  const [fontsReady, setFontsReady] = useState(false)

  useEffect(() => {
    let alive = true
    ensureFonts().then(() => alive && setFontsReady(true))
    return () => {
      alive = false
    }
  }, [])

  const scale = view.scale

  /** Batasi geser agar gambar tidak keluar terlalu jauh; pusatkan bila lebih kecil dari layar. */
  const clamp = useCallback(
    (v: View): View => {
      const box = boxRef.current
      if (!box || !image) return v
      const iw = image.naturalWidth * v.scale
      const ih = image.naturalHeight * v.scale
      const bw = box.clientWidth
      const bh = box.clientHeight
      const x = iw <= bw ? (bw - iw) / 2 : Math.min(0, Math.max(bw - iw, v.x))
      const y = ih <= bh ? (bh - ih) / 2 : Math.min(0, Math.max(bh - ih, v.y))
      return { scale: v.scale, x, y }
    },
    [image],
  )

  const applyView = useCallback(
    (v: View) => {
      const c = clamp(v)
      viewRef.current = c
      setViewState(c)
    },
    [clamp],
  )

  const stopInertia = () => {
    if (raf.current) cancelAnimationFrame(raf.current)
    raf.current = 0
  }

  /** Pas lebar layar dan mulai dari paling atas (y = 0). */
  const fitWidth = useCallback(() => {
    const box = boxRef.current
    if (!box || !image) return
    stopInertia()
    const s = box.clientWidth / image.naturalWidth
    fitRef.current = s
    setBoxSize({ w: box.clientWidth, h: box.clientHeight })
    applyView({ scale: s, x: 0, y: 0 })
  }, [image, applyView])

  useLayoutEffect(() => {
    fitWidth()
  }, [fitWidth])

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const ro = new ResizeObserver(() => {
      if (!image) return
      const wasFit = Math.abs(viewRef.current.scale - fitRef.current) < 1e-6
      const s = box.clientWidth / image.naturalWidth
      setBoxSize({ w: box.clientWidth, h: box.clientHeight })
      if (wasFit) {
        fitRef.current = s
        applyView({ scale: s, x: 0, y: viewRef.current.y })
      } else {
        fitRef.current = s
        applyView(viewRef.current)
      }
    })
    ro.observe(box)
    return () => ro.disconnect()
  }, [image, applyView])

  useEffect(() => stopInertia, [])

  const zoomAt = useCallback(
    (factor: number, fx: number, fy: number) => {
      const v = viewRef.current
      const min = fitRef.current * MIN_REL
      const max = fitRef.current * MAX_REL
      const ns = Math.min(max, Math.max(min, v.scale * factor))
      const k = ns / v.scale
      applyView({ scale: ns, x: fx - (fx - v.x) * k, y: fy - (fy - v.y) * k })
    },
    [applyView],
  )

  const zoomCenter = (factor: number) => {
    const box = boxRef.current
    if (box) zoomAt(factor, box.clientWidth / 2, box.clientHeight / 2)
  }

  const scrollToEdge = (edge: 'top' | 'bottom') => {
    const box = boxRef.current
    if (!box || !image) return
    stopInertia()
    const v = viewRef.current
    const ih = image.naturalHeight * v.scale
    applyView({ ...v, y: edge === 'top' ? 0 : box.clientHeight - ih })
  }

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomCenter(1.3),
    zoomOut: () => zoomCenter(1 / 1.3),
    resetView: fitWidth,
  }))

  // Render
  const draw = useCallback(() => {
    const c = canvasRef.current
    if (!c || !image) return
    if (c.width !== image.naturalWidth || c.height !== image.naturalHeight) {
      c.width = image.naturalWidth
      c.height = image.naturalHeight
    }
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
      const { x, y, w, h } = sel.box
      const cx = x + w / 2
      const cy = y + h / 2
      const rot = ((sel.rotation ?? 0) * Math.PI) / 180
      ctx.save()
      ctx.translate(cx, cy)
      if (rot !== 0) ctx.rotate(rot)
      ctx.translate(-cx, -cy)

      ctx.strokeStyle = '#818cf8'
      ctx.lineWidth = 2 / scale
      ctx.setLineDash([6 / scale, 4 / scale])
      ctx.strokeRect(x, y, w, h)
      ctx.setLineDash([])

      // Pegangan resize kanan bawah
      const hs = HANDLE / scale / 1.6
      ctx.fillStyle = '#6366f1'
      ctx.fillRect(x + w - hs / 2, y + h - hs / 2, hs, hs)

      // Pegangan putar melingkar (↻) tepat di atas garis tengah atas kotak
      const gap = ROT_GAP / scale
      const rRadius = (HANDLE * 0.46) / scale
      const hx = cx
      const hy = y - gap
      ctx.strokeStyle = '#818cf8'
      ctx.lineWidth = 2 / scale
      ctx.beginPath()
      ctx.moveTo(cx, y)
      ctx.lineTo(hx, hy + rRadius)
      ctx.stroke()

      ctx.beginPath()
      ctx.arc(hx, hy, rRadius, 0, Math.PI * 2)
      ctx.fillStyle = dragRef.current?.kind === 'rotate' ? '#7c3aed' : '#4f46e5'
      ctx.fill()
      ctx.lineWidth = 1.8 / scale
      ctx.strokeStyle = '#e0e7ff'
      ctx.stroke()

      ctx.fillStyle = '#ffffff'
      ctx.font = `bold ${(14 / scale).toFixed(2)}px sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('↻', hx, hy + 0.5 / scale)

      // Indikator derajat secara live saat diputar atau saat kotak miring
      const deg = Math.round(sel.rotation ?? 0)
      if (dragRef.current?.kind === 'rotate' || deg !== 0) {
        const label = deg > 0 ? `+${deg}°` : `${deg}°`
        const fs = 12 / scale
        ctx.font = `bold ${fs.toFixed(2)}px sans-serif`
        const tw = ctx.measureText(label).width
        const padX = 6 / scale
        const bh = 18 / scale
        const bw = tw + padX * 2
        const bx = hx - bw / 2
        const by = hy - rRadius - bh - 5 / scale
        ctx.fillStyle = 'rgba(24, 24, 27, 0.92)'
        ctx.strokeStyle = '#818cf8'
        ctx.lineWidth = 1.2 / scale
        ctx.beginPath()
        ctx.rect(bx, by, bw, bh)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#e0e7ff'
        ctx.fillText(label, hx, by + bh / 2)
      }

      ctx.restore()
    }
  }, [image, items, strokes, showOriginal, selectedId, tool, scale, fontsReady])

  useEffect(draw, [draw])

  const rel = (cx: number, cy: number) => {
    const r = boxRef.current!.getBoundingClientRect()
    return { x: cx - r.left, y: cy - r.top }
  }

  const toImage = (cx: number, cy: number) => {
    const o = rel(cx, cy)
    const v = viewRef.current
    return { x: (o.x - v.x) / v.scale, y: (o.y - v.y) / v.scale }
  }

  const twoFingers = () => {
    const [a, b] = [...pointers.current.values()]
    const ma = rel(a.x, a.y)
    const mb = rel(b.x, b.y)
    return { dist: Math.hypot(ma.x - mb.x, ma.y - mb.y) || 1, mx: (ma.x + mb.x) / 2, my: (ma.y + mb.y) / 2 }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (!image) return
    stopInertia()
    boxRef.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      pinch.current = twoFingers()
      dragRef.current = null
      liveStroke.current = null
      liveRect.current = null
      return
    }
    if (pointers.current.size > 2) return
    const pt = toImage(e.clientX, e.clientY)
    const v = viewRef.current
    if (tool === 'eyedropper') {
      p.onColorPicked(
        pickPixel(image, Math.max(0, Math.min(image.naturalWidth - 1, pt.x)), Math.max(0, Math.min(image.naturalHeight - 1, pt.y))),
      )
      return
    }
    if (tool === 'cleanTap') {
      dragRef.current = { kind: 'tap', sx: pt.x, sy: pt.y, cx: e.clientX, cy: e.clientY }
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
    // mode pilih
    const sel = items.find((i) => i.id === selectedId && i.isPlaced)
    if (sel) {
      const hs = HANDLE / v.scale
      const b = sel.box
      const loc = toLocalPoint(pt, b, sel.rotation ?? 0)
      const cx = b.x + b.w / 2
      const cy = b.y + b.h / 2
      const rotHandleY = b.y - ROT_GAP / v.scale
      // Cek sentuhan pada handle putar melingkar (↻)
      if (Math.hypot(loc.x - cx, loc.y - rotHandleY) <= hs * 0.85) {
        const startAngle = (Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI
        dragRef.current = { kind: 'rotate', id: sel.id, cx, cy, startAngle, startRot: sel.rotation ?? 0 }
        draw()
        return
      }
      if (
        loc.x >= b.x + b.w - hs &&
        loc.x <= b.x + b.w + hs / 2 &&
        loc.y >= b.y + b.h - hs &&
        loc.y <= b.y + b.h + hs / 2
      ) {
        dragRef.current = { kind: 'resize', id: sel.id, sx: pt.x, sy: pt.y, iw: b.w, ih: b.h }
        return
      }
      if (loc.x >= b.x && loc.x <= b.x + b.w && loc.y >= b.y && loc.y <= b.y + b.h) {
        dragRef.current = { kind: 'move', id: sel.id, sx: pt.x, sy: pt.y, ix: b.x, iy: b.y }
        return
      }
    }
    const hit = [...items]
      .reverse()
      .filter((i) => i.isPlaced)
      .find((i) => {
        const loc = toLocalPoint(pt, i.box, i.rotation ?? 0)
        return loc.x >= i.box.x && loc.x <= i.box.x + i.box.w && loc.y >= i.box.y && loc.y <= i.box.y + i.box.h
      })
    // Satu jari pada area lain = geser gambar; ketukan singkat memilih kotak
    dragRef.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, px: v.x, py: v.y, moved: false, hitId: hit?.id ?? null }
    velocity.current = { vx: 0, vy: 0, t: performance.now() }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2 && pinch.current) {
      const now = twoFingers()
      const prev = pinch.current
      const v = viewRef.current
      const min = fitRef.current * MIN_REL
      const max = fitRef.current * MAX_REL
      const ns = Math.min(max, Math.max(min, v.scale * (now.dist / prev.dist)))
      const k = ns / v.scale
      // titik gambar di bawah titik tengah sebelumnya dikunci ke titik tengah baru (zoom + geser)
      applyView({ scale: ns, x: now.mx - (prev.mx - v.x) * k, y: now.my - (prev.my - v.y) * k })
      pinch.current = now
      return
    }
    const d = dragRef.current
    if (!d) return
    if (d.kind === 'pan') {
      const dx = e.clientX - d.sx
      const dy = e.clientY - d.sy
      if (!d.moved && Math.hypot(dx, dy) > 6) d.moved = true
      if (d.moved) {
        const v = viewRef.current
        const nx = d.px + dx
        const ny = d.py + dy
        const t = performance.now()
        const dt = Math.max(1, t - velocity.current.t)
        const c = clamp({ ...v, x: nx, y: ny })
        velocity.current = { vx: (c.x - v.x) / dt, vy: (c.y - v.y) / dt, t }
        applyView({ ...v, x: nx, y: ny })
      }
    } else if (d.kind === 'brush' && liveStroke.current) {
      liveStroke.current.points.push(toImage(e.clientX, e.clientY))
      draw()
    } else if (d.kind === 'stamp') {
      const pt = toImage(e.clientX, e.clientY)
      liveRect.current = { x: Math.min(pt.x, d.sx), y: Math.min(pt.y, d.sy), w: Math.abs(pt.x - d.sx), h: Math.abs(pt.y - d.sy) }
      draw()
    } else if (d.kind === 'move') {
      const pt = toImage(e.clientX, e.clientY)
      p.onItemsChange(
        items.map((i) => (i.id === d.id ? { ...i, box: { ...i.box, x: d.ix + pt.x - d.sx, y: d.iy + pt.y - d.sy } } : i)),
      )
    } else if (d.kind === 'resize') {
      const pt = toImage(e.clientX, e.clientY)
      p.onItemsChange(
        items.map((i) =>
          i.id === d.id
            ? { ...i, box: { ...i.box, w: Math.max(20, d.iw + pt.x - d.sx), h: Math.max(20, d.ih + pt.y - d.sy) } }
            : i,
        ),
      )
    } else if (d.kind === 'rotate') {
      const pt = toImage(e.clientX, e.clientY)
      const angle = (Math.atan2(pt.y - d.cy, pt.x - d.cx) * 180) / Math.PI
      let deg = d.startRot + (angle - d.startAngle)
      while (deg > 180) deg -= 360
      while (deg < -180) deg += 360
      // Snap otomatis ke 0° jika mendekati ±2°
      const snapped = Math.abs(deg) <= 2 ? 0 : Math.round(deg)
      p.onItemsChange(items.map((i) => (i.id === d.id ? { ...i, rotation: snapped } : i)))
    }
  }

  const startInertia = () => {
    let { vx, vy } = velocity.current
    if (performance.now() - velocity.current.t > 80) return
    if (Math.hypot(vx, vy) < 0.15) return
    let last = performance.now()
    const step = (t: number) => {
      const dt = Math.min(32, t - last)
      last = t
      const v = viewRef.current
      applyView({ ...v, x: v.x + vx * dt, y: v.y + vy * dt })
      const decay = Math.pow(0.94, dt / 16)
      vx *= decay
      vy *= decay
      if (Math.hypot(vx, vy) > 0.02) raf.current = requestAnimationFrame(step)
      else raf.current = 0
    }
    raf.current = requestAnimationFrame(step)
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const wasPinch = pointers.current.size >= 2
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (wasPinch) {
      // lepas satu jari: lanjutkan pan dengan jari yang tersisa tanpa melompat
      const rest = [...pointers.current.values()][0]
      const v = viewRef.current
      dragRef.current = rest
        ? { kind: 'pan', sx: rest.x, sy: rest.y, px: v.x, py: v.y, moved: true, hitId: null }
        : null
      velocity.current = { vx: 0, vy: 0, t: 0 }
      return
    }
    const d = dragRef.current
    if (d?.kind === 'brush' && liveStroke.current) {
      p.onStrokeAdd(liveStroke.current)
      liveStroke.current = null
      force((n) => n + 1)
    } else if (d?.kind === 'stamp' && image) {
      const moved = Math.hypot(e.clientX - d.cx, e.clientY - d.cy)
      const rect = liveRect.current
      liveRect.current = null
      if (moved > 14 && rect && rect.w > 12 && rect.h > 12) {
        p.onStamp(rect, sampleDominantColor(image, rect.x, rect.y, rect.w, rect.h))
      } else {
        const r = detectBubble(image, d.sx, d.sy)
        p.onStamp(r.box, r.color)
      }
      draw()
    } else if (d?.kind === 'tap') {
      if (Math.hypot(e.clientX - d.cx, e.clientY - d.cy) < 14) p.onCleanTap(d.sx, d.sy)
    } else if (d?.kind === 'rotate') {
      dragRef.current = null
      draw()
      return
    } else if (d?.kind === 'pan') {
      if (!d.moved) p.onSelect(d.hitId)
      else startInertia()
    }
    dragRef.current = null
  }

  // Scrollbar vertikal
  const imgH = image ? image.naturalHeight * view.scale : 0
  const overflow = image && imgH > boxSize.h + 1
  const thumbH = overflow ? Math.max(24, (boxSize.h * boxSize.h) / imgH) : 0
  const thumbTop = overflow ? Math.min(boxSize.h - thumbH, (-view.y / (imgH - boxSize.h)) * (boxSize.h - thumbH)) : 0

  const ctl =
    'rounded-full border border-zinc-700 bg-zinc-900/90 p-2.5 text-zinc-100 active:bg-zinc-800'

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
      {overflow && (
        <div className="pointer-events-none absolute right-0.5 top-0 w-1 rounded bg-zinc-800/40" style={{ height: boxSize.h }}>
          <div className="absolute w-1 rounded bg-indigo-400/80" style={{ top: thumbTop, height: thumbH }} />
        </div>
      )}
      {image && (
        <div className="absolute bottom-3 right-3 flex flex-col gap-2" onPointerDown={(e) => e.stopPropagation()}>
          <button aria-label="Ke bagian atas" title="Atas" onClick={() => scrollToEdge('top')} className={ctl}>
            <ChevronUp size={18} />
          </button>
          <button aria-label="Ke bagian bawah" title="Bawah" onClick={() => scrollToEdge('bottom')} className={ctl}>
            <ChevronDown size={18} />
          </button>
          <button aria-label="Perbesar" onClick={() => zoomCenter(1.3)} className={ctl}>
            <Plus size={18} />
          </button>
          <button aria-label="Perkecil" onClick={() => zoomCenter(1 / 1.3)} className={ctl}>
            <Minus size={18} />
          </button>
        </div>
      )}
    </div>
  )
})

export default ComicCanvas
