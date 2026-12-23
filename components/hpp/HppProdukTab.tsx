'use client'
import { useState } from 'react'
import { HppProduct, HppCategory, Serve, CATEGORY_LABEL, rowFor, materialCost } from '@/lib/hpp'
import type { HppData } from './HppPanel'
import ProductEditor from './ProductEditor'
import { Chip, MovingBadge, rpr, pct, marginTone } from './ui'

type Filter = 'all' | HppCategory
type Sort = 'name' | 'margin' | 'profit'

export default function HppProdukTab(data: HppData) {
  const { products, params } = data
  const [filter, setFilter] = useState<Filter>('all')
  const [serve, setServe] = useState<Serve>('hot')
  const [sort, setSort] = useState<Sort>('name')
  const [editing, setEditing] = useState<HppProduct | 'new' | null>(null)

  const rows = products
    .filter(p => filter === 'all' || p.category === filter)
    .map(p => rowFor(p, params, serve))
    .filter(r => r.cost !== null)  // makanan tidak punya versi dingin
    .sort((a, b) =>
      sort === 'margin' ? (b.margin ?? -1) - (a.margin ?? -1)
      : sort === 'profit' ? (b.profit ?? -1) - (a.profit ?? -1)
      : a.prod.name.localeCompare(b.prod.name))

  const priced = rows.filter(r => r.margin !== null)
  const avg = (f: (r: typeof rows[number]) => number) => priced.length ? priced.reduce((s, r) => s + f(r), 0) / priced.length : null
  const avgCost = avg(r => r.cost!)
  const avgProfit = avg(r => r.profit!)
  const avgMargin = avg(r => r.margin!)

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="px-3 py-2.5 bg-white border-b border-[var(--color-border)] flex-shrink-0 flex flex-col gap-2">
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
          <Chip on={filter === 'all'} onClick={() => setFilter('all')}>Semua</Chip>
          {(Object.keys(CATEGORY_LABEL) as HppCategory[]).map(c =>
            <Chip key={c} on={filter === c} onClick={() => setFilter(c)}>{CATEGORY_LABEL[c]}</Chip>)}
          <span className="flex-1" />
          <button onClick={() => setEditing('new')}
            className="px-3 py-1.5 rounded-lg bg-[var(--color-primary)] text-white text-[length:calc(12px*var(--fs))] font-bold whitespace-nowrap">
            + Produk
          </button>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex rounded-full border-[1.5px] border-[var(--color-border)] overflow-hidden">
            {(['hot', 'cold'] as Serve[]).map(s => (
              <button key={s} onClick={() => setServe(s)}
                className={`px-3.5 py-1 text-[length:calc(12px*var(--fs))] font-bold ${serve === s ? 'bg-[var(--color-primary)] text-white' : 'text-[var(--color-muted)]'}`}>
                {s === 'hot' ? '☕ Panas' : '🧊 Dingin'}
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
            {serve === 'cold' && filter === 'makanan' ? 'Makanan tidak punya versi dingin.' : 'Belum ada produk.'}
          </div>
        )}
        {rows.map(r => (
          <button key={r.prod.id} onClick={() => setEditing(r.prod)}
            className="w-full text-left bg-white border border-[var(--color-border)] rounded-xl mb-2 px-3 py-2.5 hover:border-[var(--color-primary)] transition-colors">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[length:calc(13px*var(--fs))] font-bold truncate">{r.prod.name}</span>
                  <MovingBadge moving={r.prod.moving} />
                </div>
                <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">
                  {CATEGORY_LABEL[r.prod.category]} · grosir {rpr(r.prod.pack_price)} · modal {rpr(materialCost(r.prod, params))}/{r.prod.category === 'makanan' ? 'porsi' : 'cup'}
                </div>
              </div>
              <div className={`text-[length:calc(16px*var(--fs))] font-extrabold tabular-nums ${marginTone(r.margin)}`}>{pct(r.margin)}</div>
            </div>
            <div className="grid grid-cols-3 gap-2 mt-1.5 text-[length:calc(11px*var(--fs))] tabular-nums">
              <div><span className="text-[var(--color-muted)]">HPP </span><b>{rpr(r.cost!)}</b></div>
              <div><span className="text-[var(--color-muted)]">Jual </span><b>{r.sell ? rpr(r.sell) : '—'}</b></div>
              <div><span className="text-[var(--color-muted)]">Profit </span><b>{r.profit === null ? '—' : rpr(r.profit)}</b></div>
            </div>
          </button>
        ))}
      </div>

      {editing && <ProductEditor {...data} product={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
