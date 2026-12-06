import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { ComicPage } from '../types'

interface Props {
  pages: ComicPage[]
  activeIndex: number
  onGo: (index: number) => void
  onAdd: () => void
}

export default function PageNavBar({ pages, activeIndex, onGo, onAdd }: Props) {
  const [open, setOpen] = useState(false)
  const multi = pages.length > 1
  const btn = 'flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-zinc-200 active:bg-zinc-800 disabled:opacity-30'
  return (
    <div className="relative shrink-0 border-b border-zinc-800 bg-zinc-900">
      <div className="flex items-center justify-between px-2 py-0.5">
        {multi ? (
          <>
            <button className={btn} disabled={activeIndex === 0} onClick={() => onGo(activeIndex - 1)}>
              <ChevronLeft size={16} /> Sebelumnya
            </button>
            <button className="rounded-lg bg-zinc-800 px-3 py-1.5 text-sm font-medium text-indigo-300" onClick={() => setOpen((o) => !o)}>
              Gambar {activeIndex + 1} / {pages.length}
            </button>
            <button className={btn} disabled={activeIndex === pages.length - 1} onClick={() => onGo(activeIndex + 1)}>
              Berikutnya <ChevronRight size={16} />
            </button>
          </>
        ) : (
          <span className="px-2 text-sm text-zinc-400">Gambar 1 / 1</span>
        )}
        <button className={`${btn} text-violet-300`} onClick={onAdd}>
          <Plus size={16} /> Tambah Gambar
        </button>
      </div>
      {open && multi && (
        <div className="absolute left-2 top-full z-30 max-h-64 w-72 overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 p-1 shadow-xl" style={{ touchAction: 'pan-y' }}>
          {pages.map((pg, i) => {
            const placed = pg.items.filter((it) => it.isPlaced).length
            return (
              <button
                key={pg.id}
                onClick={() => {
                  onGo(i)
                  setOpen(false)
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${
                  i === activeIndex ? 'bg-indigo-600 text-white' : 'text-zinc-200 active:bg-zinc-800'
                }`}
              >
                <span className="truncate">
                  Gambar {pg.pageNumber} <span className="text-xs opacity-60">{pg.fileName}</span>
                </span>
                <span className={`ml-2 shrink-0 text-xs ${placed === pg.items.length && pg.items.length > 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {placed}/{pg.items.length} balon
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
