'use client'
import { useState } from 'react'
import { Ingredient, INGREDIENT_CATEGORY, IngredientCategory, stockLevel, restockList } from '@/lib/hpp'
import type { HppData } from './HppPanel'
import { MovingBadge, Chip, rpr } from './ui'

type Filter = 'all' | 'tracked' | 'fast' | 'slow'

export default function HppStokTab({ ingredients, patchIngredient }: HppData) {
  const [filter, setFilter] = useState<Filter>('all')
  const [edits, setEdits] = useState<Record<string, string>>({})

  const restock = restockList(ingredients)
  const shown = ingredients.filter(p =>
    filter === 'tracked' ? p.stock !== null : filter === 'fast' ? p.moving === 'fast' : filter === 'slow' ? p.moving === 'slow' : true)
  const byCat = (Object.keys(INGREDIENT_CATEGORY) as IngredientCategory[])
    .map(c => [c, shown.filter(p => p.category === c)] as const).filter(([, list]) => list.length)

  async function setStock(p: Ingredient, value: number | null) {
    await patchIngredient(p.id, { stock: value === null ? null : Math.max(0, value) })
    setEdits(e => { const n = { ...e }; delete n[p.id]; return n })
  }

  function commit(p: Ingredient, field: 'stock' | 'stock_threshold') {
    const key = `${p.id}:${field}`
    if (!(key in edits)) return
    const n = parseInt(edits[key])
    if (!isNaN(n) && n >= 0) patchIngredient(p.id, { [field]: n })
    setEdits(e => { const x = { ...e }; delete x[key]; return x })
  }

  const numInput = (p: Ingredient, field: 'stock' | 'stock_threshold', cls: string) => {
    const key = `${p.id}:${field}`
    return (
      <input type="number" inputMode="numeric" value={key in edits ? edits[key] : String(p[field] ?? '')}
        onChange={e => setEdits(x => ({ ...x, [key]: e.target.value }))}
        onBlur={() => commit(p, field)} onKeyDown={e => e.key === 'Enter' && commit(p, field)}
        className={`text-center border-[1.5px] border-[var(--color-border)] rounded-lg outline-none focus:border-[var(--color-primary)] tabular-nums bg-transparent ${cls}`} />
    )
  }

  const level = (p: Ingredient) => {
    const l = stockLevel(p)
    if (l === 'none') return <span className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">—</span>
    const cls = l === 'out' ? 'bg-[var(--color-danger-light)] text-[var(--color-danger-text)]'
      : l === 'low' ? 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)]'
      : 'bg-[var(--color-success-light)] text-[var(--color-success-text)]'
    return <span className={`px-2 py-0.5 rounded-full text-[length:calc(11px*var(--fs))] font-bold ${cls}`}>{l === 'out' ? 'Habis' : l === 'low' ? `⚠ ${p.stock}` : p.stock}</span>
  }

  const smallBtn = 'px-2.5 py-1 text-[length:calc(11px*var(--fs))] font-bold rounded-lg bg-[var(--color-surface2)] border border-[var(--color-border)] text-[var(--color-muted)] disabled:opacity-40'

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="px-3 py-2.5 bg-white border-b border-[var(--color-border)] flex-shrink-0">
        <div className="text-[length:calc(13px*var(--fs))] font-extrabold mb-1.5">🛍️ Prioritas restock</div>
        {restock.length === 0 ? (
          <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)]">
            {ingredients.some(p => p.stock !== null) ? '✓ Semua stok bahan aman' : 'Aktifkan pantau stok di bawah untuk melihat prioritas belanja.'}
          </p>
        ) : (
          <ol className="flex flex-col gap-1">
            {restock.map((p, i) => (
              <li key={p.id} className="flex items-center gap-2 text-[length:calc(12px*var(--fs))]">
                <span className="w-5 text-[var(--color-muted)] tabular-nums">{i + 1}.</span>
                <span className="flex-1 min-w-0 truncate font-semibold">{p.name}</span>
                <MovingBadge moving={p.moving} />
                {level(p)}
              </li>
            ))}
          </ol>
        )}
        <div className="flex gap-2 mt-2.5 overflow-x-auto scrollbar-hide">
          {([['all', 'Semua'], ['tracked', 'Dipantau'], ['fast', '⚡ Fast'], ['slow', '🐢 Slow']] as [Filter, string][]).map(([f, label]) =>
            <Chip key={f} on={filter === f} onClick={() => setFilter(f)}>{label}</Chip>)}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {byCat.map(([cat, list]) => (
          <div key={cat} className="mb-4">
            <div className="text-[length:calc(11px*var(--fs))] font-extrabold uppercase tracking-wider text-[var(--color-muted)] mb-2">{INGREDIENT_CATEGORY[cat]}</div>
            {list.map(p => (
              <div key={p.id} className="bg-white border border-[var(--color-border)] rounded-xl mb-2 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-[length:calc(13px*var(--fs))] font-bold truncate">{p.name}</div>
                    <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">{rpr(p.pack_price)} / kemasan</div>
                  </div>
                  {level(p)}
                  <button onClick={() => setStock(p, p.stock === null ? 0 : null)}
                    title={p.stock === null ? 'Pantau stok' : 'Berhenti pantau'}
                    className={`relative w-10 h-[22px] rounded-full transition-colors flex-shrink-0 border-0 ${p.stock !== null ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-border)]'}`}>
                    <span className={`absolute left-0.5 top-[2px] w-[18px] h-[18px] bg-white rounded-full shadow-sm transition-transform ${p.stock !== null ? 'translate-x-[18px]' : ''}`} />
                  </button>
                </div>
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  {(['fast', null, 'slow'] as Ingredient['moving'][]).map(m => (
                    <button key={String(m)} onClick={() => patchIngredient(p.id, { moving: m })}
                      className={`px-2 py-0.5 rounded-full text-[length:calc(10px*var(--fs))] font-bold border ${p.moving === m ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-on-primary)]' : 'border-[var(--color-border)] text-[var(--color-muted)]'}`}>
                      {m === 'fast' ? '⚡ Fast' : m === 'slow' ? '🐢 Slow' : 'Biasa'}
                    </button>
                  ))}
                  {p.stock !== null && (
                    <div className="flex items-center gap-1.5 ml-auto">
                      <button onClick={() => setStock(p, p.stock! - 1)} disabled={p.stock <= 0} className={smallBtn}>−1</button>
                      {numInput(p, 'stock', 'w-14 py-1 text-[length:calc(13px*var(--fs))] font-extrabold')}
                      <button onClick={() => setStock(p, p.stock! + 1)} className={smallBtn}>+1</button>
                      <span className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] ml-1">Batas ⚠</span>
                      {numInput(p, 'stock_threshold', 'w-11 py-0.5 text-[length:calc(11px*var(--fs))] font-bold')}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
