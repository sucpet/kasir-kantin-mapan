'use client'
import { useState } from 'react'
import { HppMenu, MenuCategory, Serve, MENU_CATEGORY, menuRow, MenuRow, lineQty } from '@/lib/hpp'
import type { HppData } from './HppPanel'
import MenuEditor from './MenuEditor'
import { Chip, rpr, pct, marginTone, fmtQty } from './ui'

type Filter = 'all' | MenuCategory
type Sort = 'name' | 'margin' | 'profit'

export default function HppMenuTab(data: HppData) {
  const { menus, ingById, params } = data
  const [filter, setFilter] = useState<Filter>('all')
  const [serve, setServe] = useState<Serve>('hot')
  const [sort, setSort] = useState<Sort>('name')
  const [editing, setEditing] = useState<HppMenu | 'new' | null>(null)

  const rows = menus
    .filter(m => filter === 'all' || m.category === filter)
    .map(m => menuRow(m, serve, data))
    .filter((r): r is MenuRow => r !== null)
    .sort((a, b) =>
      sort === 'margin' ? (b.margin ?? -1) - (a.margin ?? -1)
      : sort === 'profit' ? (b.profit ?? -1) - (a.profit ?? -1)
      : a.menu.name.localeCompare(b.menu.name))

  const priced = rows.filter(r => r.margin !== null)
  const avg = (f: (r: MenuRow) => number) => priced.length ? priced.reduce((s, r) => s + f(r), 0) / priced.length : null
  const avgCost = avg(r => r.cost)
  const avgProfit = avg(r => r.profit!)
  const avgMargin = avg(r => r.margin!)

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="px-3 py-2.5 bg-white border-b border-[var(--color-border)] flex-shrink-0 flex flex-col gap-2">
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
          <Chip on={filter === 'all'} onClick={() => setFilter('all')}>Semua</Chip>
          {(Object.keys(MENU_CATEGORY) as MenuCategory[]).filter(c => menus.some(m => m.category === c)).map(c =>
            <Chip key={c} on={filter === c} onClick={() => setFilter(c)}>{MENU_CATEGORY[c]}</Chip>)}
          <span className="flex-1" />
          <button onClick={() => setEditing('new')}
            className="px-3 py-1.5 rounded-lg bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(12px*var(--fs))] font-bold whitespace-nowrap">
            + Menu
          </button>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-full border-[1.5px] border-[var(--color-border)] overflow-hidden">
            {(['hot', 'cold'] as Serve[]).map(s => (
              <button key={s} onClick={() => setServe(s)}
                className={`px-3.5 py-1 text-[length:calc(12px*var(--fs))] font-bold ${serve === s ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-[var(--color-muted)]'}`}>
                {s === 'hot' ? '☕ Panas / Porsi' : '🧊 Dingin'}
              </button>
            ))}
          </div>
          <select value={sort} onChange={e => setSort(e.target.value as Sort)}
            className="px-2.5 py-1 rounded-lg border border-[var(--color-border)] bg-white text-[length:calc(12px*var(--fs))] text-[var(--color-text)]">
            <option value="name">Urut: Nama</option>
            <option value="margin">Urut: Margin tertinggi</option>
            <option value="profit">Urut: Profit tertinggi</option>
          </select>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'Rata-rata HPP', value: avgCost === null ? '—' : rpr(avgCost) },
            { label: 'Rata-rata Profit', value: avgProfit === null ? '—' : rpr(avgProfit) },
            { label: 'Rata-rata Margin', value: pct(avgMargin), tone: marginTone(avgMargin) },
          ].map(s => (
            <div key={s.label} className="rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] px-2.5 py-1.5">
              <div className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] font-semibold">{s.label}</div>
              <div className={`text-[length:calc(14px*var(--fs))] font-extrabold tabular-nums ${s.tone ?? ''}`}>{s.value}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {rows.length === 0 && (
          <div className="text-center py-8 text-[var(--color-muted)] text-[length:calc(13px*var(--fs))]">
            {menus.length === 0 ? 'Belum ada menu. Tambah menu lalu isi bahan bakunya.' : 'Tidak ada menu untuk pilihan ini.'}
          </div>
        )}
        {rows.map(r => (
          <button key={r.menu.id} onClick={() => setEditing(r.menu)}
            className="w-full text-left bg-white border border-[var(--color-border)] rounded-xl mb-2 px-3 py-2.5 hover:border-[var(--color-primary)] transition-colors">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="text-[length:calc(13px*var(--fs))] font-bold truncate">{r.menu.name}</div>
                <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] truncate">
                  {r.lines.length === 0
                    ? <span className="text-[var(--color-danger-text)] font-semibold">⚠ Belum ada bahan baku</span>
                    : [
                        ...r.lines.map(l => { const ing = ingById.get(l.ingredient_id); return ing ? `${ing.name} ${fmtQty(lineQty(l, params))} ${ing.unit}` : '?' }),
                        ...(r.sugar > 0 ? [`Gula ${fmtQty(params.sugar_g)} gr`] : []),
                        ...(r.overhead > 0 ? [`OH ${serve === 'hot' ? 'panas' : 'dingin'}`] : []),
                      ].join(' · ')}
                </div>
              </div>
              <div className={`text-[length:calc(16px*var(--fs))] font-extrabold tabular-nums ${marginTone(r.margin)}`}>{pct(r.margin)}</div>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-1.5 text-[length:calc(11px*var(--fs))] tabular-nums">
              <div><span className="text-[var(--color-muted)]">HPP </span><b>{rpr(r.cost)}</b></div>
              <div><span className="text-[var(--color-muted)]">Jual </span><b>{r.sell ? rpr(r.sell) : '—'}</b>{r.menu.auto_price && serve === 'hot' && <span className="text-[var(--color-muted)]"> (tier)</span>}</div>
              <div><span className="text-[var(--color-muted)]">Profit </span><b>{r.profit === null ? '—' : rpr(r.profit)}</b></div>
            </div>
          </button>
        ))}
      </div>

      {editing && <MenuEditor {...data} menu={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
