'use client'
import { useState } from 'react'
import { Ingredient, IngredientCategory, INGREDIENT_CATEGORY, OVERHEAD_LABEL, unitCost } from '@/lib/hpp'
import type { HppData } from './HppPanel'
import IngredientEditor from './IngredientEditor'
import { MovingBadge, rpr, fmtQty } from './ui'

export default function HppBahanTab(data: HppData) {
  const { ingredients, recipe, params } = data
  const [editing, setEditing] = useState<Ingredient | 'new' | null>(null)
  const [q, setQ] = useState('')

  const menuCount = (id: string) => new Set(recipe.filter(r => r.ingredient_id === id).map(r => r.menu_id)).size
  const shown = ingredients.filter(i => i.name.toLowerCase().includes(q.trim().toLowerCase()))
  const byCat = (Object.keys(INGREDIENT_CATEGORY) as IngredientCategory[])
    .map(c => [c, shown.filter(i => i.category === c)] as const).filter(([, list]) => list.length)

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="px-3 py-2.5 bg-white border-b border-[var(--color-border)] flex-shrink-0 flex items-center gap-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="🔍 Cari bahan baku…"
          className="flex-1 px-3 py-1.5 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(13px*var(--fs))] outline-none focus:border-[var(--color-primary)] bg-transparent" />
        <button onClick={() => setEditing('new')}
          className="px-3 py-1.5 rounded-lg bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(12px*var(--fs))] font-bold whitespace-nowrap">
          + Bahan
        </button>
      </div>
      <p className="px-3 pt-2 text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">
        Ubah harga bahan di sini — HPP & margin semua menu yang memakainya ikut berubah.
      </p>

      <div className="flex-1 overflow-y-auto p-3">
        {byCat.map(([cat, list]) => (
          <div key={cat} className="mb-4">
            <div className="text-[length:calc(11px*var(--fs))] font-extrabold uppercase tracking-wider text-[var(--color-muted)] mb-2">{INGREDIENT_CATEGORY[cat]}</div>
            {list.map(i => {
              const n = menuCount(i.id)
              return (
                <button key={i.id} onClick={() => setEditing(i)}
                  className="w-full text-left bg-white border border-[var(--color-border)] rounded-xl mb-2 px-3 py-2.5 hover:border-[var(--color-primary)] transition-colors flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[length:calc(13px*var(--fs))] font-bold truncate">{i.name}</span>
                      <MovingBadge moving={i.moving} />
                    </div>
                    <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">
                      {rpr(i.pack_price)} / {fmtQty(i.pack_qty)} {i.unit} · {[
                        i.overhead && `overhead ${OVERHEAD_LABEL[i.overhead].toLowerCase()}`,
                        i.id === params.sugar_id && 'gula standar',
                        n ? `dipakai ${n} menu` : (!i.overhead && i.id !== params.sugar_id ? 'belum dipakai' : ''),
                      ].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-[length:calc(14px*var(--fs))] font-extrabold">Rp {unitCost(i).toLocaleString('id-ID', { maximumFractionDigits: 2 })}</div>
                    <div className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)]">per {i.unit}</div>
                  </div>
                </button>
              )
            })}
          </div>
        ))}
        {shown.length === 0 && <div className="text-center py-8 text-[var(--color-muted)] text-[length:calc(13px*var(--fs))]">Tidak ada bahan.</div>}
      </div>

      {editing && <IngredientEditor {...data} ingredient={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
