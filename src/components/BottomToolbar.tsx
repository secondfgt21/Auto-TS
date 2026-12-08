import { useState } from 'react'
import { Brush, Eraser, FileText, List, Pipette, ScanText, Sparkles, Stamp, Type, Undo2, Plus } from 'lucide-react'
import { AINZ_FONTS, QUICK_PRESET_IDS, getPreset, resolveStyle } from '../config/ainzRules'
import type { CanvasTool } from './ComicCanvas'
import type { DialogueItem, MarkerType } from '../types'

export interface PageSummary {
  number: number
  lines: number
  placed: number
  scanned: boolean
}

export interface ToolbarProps {
  mode: 'replace' | 'clean'
  onModeChange: (m: 'replace' | 'clean') => void
  originalText: string
  replaceText: string
  onOriginalChange: (v: string) => void
  onReplaceChange: (v: string) => void
  onSample: () => void
  pageSummaries: PageSummary[]
  activeIndex: number
  pageCount: number
  onGoPage: (i: number) => void
  countOriginal: number
  countReplace: number
  onScanAll: () => void
  onScanPage: () => void
  scanning: boolean
  progress: number
  progressLabel: string
  hasImage: boolean
  tool: CanvasTool
  onToolChange: (t: CanvasTool) => void
  brushSize: number
  onBrushSize: (n: number) => void
  brushColor: string
  onBrushColor: (c: string) => void
  onUndo: () => void
  canUndo: boolean
  items: DialogueItem[]
  selectedId: string | null
  onSelect: (id: string | null) => void
  onItemChange: (id: string, patch: Partial<DialogueItem>) => void
  onAddText: () => void
  onSwap: (i: number) => void
  message: string
}

const BADGE: Record<MarkerType, string> = { bubble: 'Balon', box: 'Kotak', outside: 'Luar', small: 'Kecil' }
const TABS = [
  { id: 'input', label: 'Input & Scan', icon: FileText },
  { id: 'brush', label: 'Kuas Hapus', icon: Brush },
  { id: 'edit', label: 'Edit Teks', icon: Type },
  { id: 'qa', label: 'Daftar Dialog', icon: List },
] as const
type TabId = (typeof TABS)[number]['id']

function PageSwitch({ index, count, onGo }: { index: number; count: number; onGo: (i: number) => void }) {
  if (count < 2) return null
  const b = 'rounded-lg bg-zinc-800 px-3 py-2 text-xs active:scale-95 disabled:opacity-30'
  return (
    <div className="flex items-center justify-between gap-2">
      <button className={b} disabled={index === 0} onClick={() => onGo(index - 1)}>
        &lt; Sebelumnya
      </button>
      <span className="text-xs text-zinc-400">
        Gambar {index + 1} / {count}
      </span>
      <button className={b} disabled={index === count - 1} onClick={() => onGo(index + 1)}>
        Berikutnya &gt;
      </button>
    </div>
  )
}

const btn = 'rounded-lg px-3 py-2.5 text-sm font-medium active:scale-95 disabled:opacity-40'

export default function BottomToolbar(p: ToolbarProps) {
  const [tab, setTab] = useState<TabId>('input')
  const sel = p.items.find((i) => i.id === p.selectedId)
  const match = p.countOriginal === p.countReplace
  const clean = p.mode === 'clean'
  const unplaced = p.items.filter((i) => !i.isPlaced).length

  return (
    <div className="flex h-full flex-col border-t border-zinc-800 bg-zinc-900 text-zinc-100">
      <div className="flex shrink-0 border-b border-zinc-800">
        {TABS.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${
                tab === t.id ? 'border-b-2 border-indigo-500 text-indigo-300' : 'text-zinc-400'
              }`}
            >
              <Icon size={18} />
              {t.label}
            </button>
          )
        })}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3" style={{ touchAction: 'pan-y' }}>
        {tab === 'input' && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-950 p-1 text-xs">
              {([['replace', 'Ganti Teks (Clean + Typeset)'], ['clean', 'Hapus Teks Balon (Clean Raw)']] as const).map(([m, l]) => (
                <button
                  key={m}
                  onClick={() => p.onModeChange(m)}
                  className={`rounded-md px-2 py-2 leading-tight ${p.mode === m ? 'bg-indigo-600 text-white' : 'text-zinc-400'}`}
                >
                  {l}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>
                <b className="text-zinc-200">-</b> balon · <b className="text-zinc-200">[</b> kotak ·{' '}
                <b className="text-zinc-200">&lt;</b> luar · <b className="text-zinc-200">**</b> kecil ·{' '}
                <b className="text-zinc-200">//</b> dempet
              </span>
              <button onClick={p.onSample} className="shrink-0 rounded-md border border-zinc-700 px-2 py-1 text-indigo-300">
                Isi Contoh
              </button>
            </div>
            {p.pageSummaries.length > 0 && (
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-[11px] text-zinc-400">
                {p.pageSummaries.map((pg, i) => (
                  <button
                    key={pg.number}
                    onClick={() => p.onGoPage(i)}
                    className={`mr-2 inline-block py-0.5 ${i === p.activeIndex ? 'font-semibold text-indigo-300' : ''}`}
                  >
                    Gambar {pg.number}: {pg.lines} baris
                    {pg.scanned ? ` ✓${pg.placed}` : ''}
                    {i < p.pageSummaries.length - 1 ? ' |' : ''}
                  </button>
                ))}
              </div>
            )}
            <div className={`grid gap-2 ${clean ? 'grid-cols-1' : 'grid-cols-2'}`}>
              <label className="text-xs text-zinc-400">
                {clean ? 'Teks Raw (di Gambar)' : 'Teks Asli (dengan Penanda)'}
                <textarea
                  value={p.originalText}
                  onChange={(e) => p.onOriginalChange(e.target.value)}
                  placeholder={'- halo\n[ narasi\n< teks layar'}
                  className="mt-1 h-28 w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-sm text-zinc-100 outline-none focus:border-indigo-500"
                />
              </label>
              {!clean && <label className="text-xs text-zinc-400">
                Teks Replace (dengan Penanda)
                <textarea
                  value={p.replaceText}
                  onChange={(e) => p.onReplaceChange(e.target.value)}
                  placeholder={'- halo\n[ narasi\n< teks layar'}
                  className="mt-1 h-28 w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-sm text-zinc-100 outline-none focus:border-indigo-500"
                />
              </label>}
            </div>
            <div
              className={`rounded-lg px-3 py-1.5 text-xs ${
                match || clean ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-300'
              }`}
            >
              {clean
                ? `${p.countOriginal} segmen teks raw siap dihapus`
                : match
                ? `Cocok: ${p.countOriginal} segmen di kedua kolom`
                : `Selisih: Teks Asli ${p.countOriginal} segmen, Teks Replace ${p.countReplace} segmen`}
            </div>
            {p.scanning && (
              <div>
                <div className="mb-1 text-xs text-zinc-400">
                  {p.progressLabel} {p.progress}%
                </div>
                <div className="h-2 overflow-hidden rounded bg-zinc-800">
                  <div className="h-full bg-indigo-500 transition-all" style={{ width: `${p.progress}%` }} />
                </div>
              </div>
            )}
            {p.message && <div className="text-xs text-violet-300">{p.message}</div>}
            <button
              onClick={p.onScanAll}
              disabled={!p.hasImage || p.scanning}
              className={`${btn} flex w-full items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-500`}
            >
              <ScanText size={16} /> {clean ? 'Hapus Teks Semua Gambar (Batch Offline)' : 'Proses Semua Gambar (Batch Offline)'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={p.onScanPage}
                disabled={!p.hasImage || p.scanning || p.countOriginal === 0}
                className={`${btn} bg-zinc-800 text-xs`}
              >
                Proses Halaman Ini Saja
              </button>
              {clean ? (
                <button
                  onClick={() => p.onToolChange(p.tool === 'cleanTap' ? 'select' : 'cleanTap')}
                  disabled={!p.hasImage}
                  className={`${btn} flex items-center justify-center gap-1.5 text-xs ${p.tool === 'cleanTap' ? 'bg-violet-600' : 'bg-zinc-800'}`}
                >
                  <Eraser size={16} /> {p.tool === 'cleanTap' ? 'Ketuk balon untuk hapus…' : 'Mode Ketuk Hapus Balon'}
                </button>
              ) : (
                <button
                  onClick={() => p.onToolChange(p.tool === 'stamp' ? 'select' : 'stamp')}
                  disabled={!p.hasImage || p.items.length === 0}
                  className={`${btn} flex items-center justify-center gap-1.5 text-xs ${p.tool === 'stamp' ? 'bg-violet-600' : 'bg-zinc-800'}`}
                >
                  <Stamp size={16} /> {p.tool === 'stamp' ? `Ketuk Balon (${unplaced} antre)` : 'Mode Ketuk Balon'}
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'brush' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => p.onToolChange(p.tool === 'brush' ? 'select' : 'brush')}
                className={`${btn} flex items-center justify-center gap-1 ${p.tool === 'brush' ? 'bg-indigo-600' : 'bg-zinc-800'}`}
              >
                <Brush size={16} /> Kuas
              </button>
              <button
                onClick={() => p.onToolChange(p.tool === 'eyedropper' ? 'select' : 'eyedropper')}
                className={`${btn} flex items-center justify-center gap-1 ${p.tool === 'eyedropper' ? 'bg-indigo-600' : 'bg-zinc-800'}`}
              >
                <Pipette size={16} /> Pipet
              </button>
              <button onClick={p.onUndo} disabled={!p.canUndo} className={`${btn} flex items-center justify-center gap-1 bg-zinc-800`}>
                <Undo2 size={16} /> Urungkan
              </button>
            </div>
            <label className="block text-xs text-zinc-400">
              Ukuran kuas: {p.brushSize}px
              <input
                type="range"
                min={4}
                max={150}
                value={p.brushSize}
                onChange={(e) => p.onBrushSize(parseInt(e.target.value, 10))}
                className="w-full accent-indigo-500"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              Warna kuas
              <input type="color" value={toHex(p.brushColor)} onChange={(e) => p.onBrushColor(e.target.value)} className="h-8 w-12 rounded bg-transparent" />
              <span className="text-zinc-500">atau gunakan Pipet pada gambar</span>
            </label>
          </div>
        )}

        {tab === 'edit' && (
          <div className="space-y-2">
            <button onClick={p.onAddText} disabled={!p.hasImage} className={`${btn} flex w-full items-center justify-center gap-1 bg-zinc-800`}>
              <Plus size={16} /> Tambah Teks
            </button>
            {!sel ? (
              <p className="text-sm text-zinc-500">Ketuk kotak teks di kanvas untuk memilihnya.</p>
            ) : (
              <>
                <textarea
                  value={sel.replaceText}
                  onChange={(e) => p.onItemChange(sel.id, { replaceText: e.target.value })}
                  placeholder="Isi teks balon"
                  className="h-20 w-full resize-none rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-sm outline-none focus:border-indigo-500"
                />
                <div>
                  <div className="mb-1 text-xs text-zinc-400">Preset Cepat (gaya Ainz)</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {QUICK_PRESET_IDS.map((id) => {
                      const pr = getPreset(id)
                      const fam = AINZ_FONTS.find((f) => f.id === pr.fontId)?.family
                      return (
                        <button
                          key={id}
                          onClick={() => p.onItemChange(sel.id, { styleId: id, fontId: '', lineHeight: 0, stroke: 'auto', fontSize: 0 })}
                          className={`rounded-lg px-1 py-2 text-[11px] leading-tight active:scale-95 ${
                            sel.styleId === id ? 'bg-indigo-600' : 'bg-zinc-800'
                          }`}
                          style={{ fontFamily: `"${fam}", sans-serif`, fontStyle: pr.italic ? 'italic' : 'normal' }}
                        >
                          {pr.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-xs text-zinc-400">Font Komik (11 Font Ainz)</div>
                  <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto" style={{ touchAction: 'pan-y' }}>
                    {AINZ_FONTS.map((f) => {
                      const active = (sel.fontId || getPreset(sel.styleId).fontId) === f.id
                      return (
                        <button
                          key={f.id}
                          onClick={() => p.onItemChange(sel.id, { fontId: f.id })}
                          className={`rounded-lg px-2 py-1.5 text-left active:scale-95 ${active ? 'bg-indigo-600' : 'bg-zinc-800'}`}
                        >
                          <div className="truncate text-base leading-tight" style={{ fontFamily: `"${f.family}", sans-serif` }}>
                            Aku Bisa! 123
                          </div>
                          <div className="truncate text-[10px] text-zinc-300">
                            {f.label} · {f.note}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
                <label className="block text-xs text-zinc-400">
                  Spasi baris: {(sel.lineHeight || resolveStyle(sel).lineHeight).toFixed(2)}
                  {sel.lineHeight === 0 ? ' (standar Ainz)' : ''}
                  <input
                    type="range"
                    min={0.7}
                    max={2}
                    step={0.05}
                    value={sel.lineHeight || resolveStyle(sel).lineHeight}
                    onChange={(e) => p.onItemChange(sel.id, { lineHeight: parseFloat(e.target.value) })}
                    className="w-full accent-indigo-500"
                  />
                  <button
                    onClick={() => p.onItemChange(sel.id, { lineHeight: 0 })}
                    className="mt-1 rounded border border-zinc-700 px-2 py-1 text-[11px] text-indigo-300"
                  >
                    Kembalikan ke standar Ainz
                  </button>
                </label>
                <label className="block text-xs text-zinc-400">
                  Ukuran font: {sel.fontSize === 0 ? 'Otomatis' : `${sel.fontSize}px`}
                  <input
                    type="range"
                    min={0}
                    max={150}
                    value={sel.fontSize}
                    onChange={(e) => p.onItemChange(sel.id, { fontSize: parseInt(e.target.value, 10) })}
                    className="w-full accent-indigo-500"
                  />
                </label>
                <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-950 p-2">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>Kemiringan / Rotasi</span>
                    <span className="font-semibold text-indigo-300">
                      {(sel.rotation ?? 0) > 0 ? `+${sel.rotation}°` : `${sel.rotation ?? 0}°`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    step={1}
                    value={Math.max(-45, Math.min(45, Math.round(sel.rotation ?? 0)))}
                    onChange={(e) => p.onItemChange(sel.id, { rotation: parseInt(e.target.value, 10) })}
                    className="w-full accent-indigo-500"
                  />
                  <div className="grid grid-cols-5 gap-1">
                    {(
                      [
                        [-5, '-5°'],
                        [-1, '-1°'],
                        [0, '0° (Lurus)'],
                        [1, '+1°'],
                        [5, '+5°'],
                      ] as const
                    ).map(([delta, label]) => (
                      <button
                        key={label}
                        onClick={() =>
                          p.onItemChange(sel.id, {
                            rotation:
                              delta === 0 ? 0 : Math.max(-180, Math.min(180, Math.round((sel.rotation ?? 0) + delta))),
                          })
                        }
                        className={`rounded-md px-1 py-1.5 text-[11px] font-medium active:scale-95 ${
                          delta === 0 && (sel.rotation ?? 0) === 0 ? 'bg-indigo-600 text-white' : 'bg-zinc-800 text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['center', 'left'] as const).map((a) => (
                    <button
                      key={a}
                      onClick={() => p.onItemChange(sel.id, { align: a })}
                      className={`${btn} ${sel.align === a ? 'bg-indigo-600' : 'bg-zinc-800'}`}
                    >
                      {a === 'center' ? 'Rata Tengah' : 'Rata Kiri'}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  Warna teks
                  <input type="color" value={toHex(sel.color)} onChange={(e) => p.onItemChange(sel.id, { color: e.target.value })} className="h-8 w-12 rounded bg-transparent" />
                  Warna tambalan
                  <input
                    type="color"
                    value={toHex(sel.patchColor ?? '#ffffff')}
                    onChange={(e) => p.onItemChange(sel.id, { patchColor: e.target.value })}
                    className="h-8 w-12 rounded bg-transparent"
                  />
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {([['auto', 'Ikuti Preset'], ['none', 'Tanpa Outline'], ['white', 'Outline Putih'], ['black', 'Outline Hitam']] as const).map(([v, l]) => (
                    <button
                      key={v}
                      onClick={() => p.onItemChange(sel.id, { stroke: v })}
                      className={`${btn} px-1 text-xs ${sel.stroke === v ? 'bg-indigo-600' : 'bg-zinc-800'}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'qa' && (
          <div className="space-y-2">
            <PageSwitch index={p.activeIndex} count={p.pageCount} onGo={p.onGoPage} />
            {p.items.length === 0 && <p className="text-sm text-zinc-500">Belum ada dialog. Isi teks di tab Input & Scan.</p>}
            {p.items.map((it, i) => (
              <div
                key={it.id}
                onClick={() => p.onSelect(it.id)}
                className={`rounded-lg border p-2 ${it.id === p.selectedId ? 'border-indigo-500' : 'border-zinc-800'} bg-zinc-950`}
              >
                <div className="mb-1 flex flex-wrap items-center gap-1 text-[10px]">
                  <span className="text-zinc-500">#{i + 1}</span>
                  <span className="rounded bg-indigo-900 px-1.5 py-0.5 text-indigo-200">{BADGE[it.markerType]}</span>
                  {it.cleanOnly && <span className="rounded bg-rose-900 px-1.5 py-0.5 text-rose-200">Hapus</span>}
                  {it.connectedGroupId !== undefined && <span className="rounded bg-violet-900 px-1.5 py-0.5 text-violet-200">Dempet</span>}
                  <span className={`rounded px-1.5 py-0.5 ${it.isPlaced ? 'bg-emerald-900 text-emerald-200' : 'bg-amber-900 text-amber-200'}`}>
                    {it.isPlaced ? 'Terpasang' : 'Belum'}
                  </span>
                  {i < p.items.length - 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        p.onSwap(i)
                      }}
                      className="ml-auto rounded border border-zinc-700 px-1.5 py-0.5 text-zinc-300"
                    >
                      Tukar ↓
                    </button>
                  )}
                </div>
                <div className="text-xs text-zinc-500">{it.originalText}</div>
                <div className="flex items-center gap-1">
                  <Sparkles size={12} className="shrink-0 text-violet-400" />
                  <input
                    value={it.replaceText}
                    onChange={(e) => p.onItemChange(it.id, { replaceText: e.target.value })}
                    className="w-full rounded bg-zinc-900 px-2 py-1 text-sm outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
              </div>
            ))}
            <PageSwitch index={p.activeIndex} count={p.pageCount} onGo={p.onGoPage} />
          </div>
        )}
      </div>
    </div>
  )
}

function toHex(c: string): string {
  if (c.startsWith('#') && c.length === 7) return c
  const m = c.match(/\d+/g)
  if (!m || m.length < 3) return '#ffffff'
  return '#' + m.slice(0, 3).map((n) => parseInt(n, 10).toString(16).padStart(2, '0')).join('')
}
