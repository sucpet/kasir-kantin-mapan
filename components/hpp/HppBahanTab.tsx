'use client'
import { useState } from 'react'
import { Ingredient, IngredientCategory, INGREDIENT_CATEGORY, OVERHEAD_LABEL } from '@/lib/hpp'
import type { HppData } from './HppPanel'
import IngredientEditor from './IngredientEditor'
import PriceUpdater from './PriceUpdater'
import { MovingBadge, rpr, fmtQty } from './ui'

export default function HppBahanTab(data: HppData) {
  const { ingredients, recipe, params } = data
  const [editing, setEditing] = useState<Ingredient | 'new' | null>(null)
  const [pricing, setPricing] = useState<Ingredient | null>(null)
  const [q, setQ] = useState('')

  const menuCount = (id: string) => new Set(recipe.filter(r => r.ingredient_id === id).map(r => r.menu_id)).size
  const shown = ingredients.filter(i => i.name.toLowerCase().includes(q.trim().toLowerCase()))
  const byCat = (Object.keys(INGREDIENT_CATEGORY) as IngredientCategory[])
    .map(c => [c, shown.filter(i => i.category === c)] as const).filter(([, list]) => list.length)

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="px-3 py-2.5 bg-white border-b border-[var(--color-border)] flex-shrink-0 flex items-center gap-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="🔍 Cari bahan…"
          className="flex-1 min-w-0 px-3 py-2.5 border-[1.5px] border-[var(--color-border)] rounded-xl text-[length:calc(15px*var(--fs))] outline-none focus:border-[var(--color-primary)] bg-transparent" />
        <button onClick={() => setEditing('new')}
          className="px-4 py-2.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(14px*var(--fs))] font-bold whitespace-nowrap">
          + Bahan baru
        </button>
      </div>
      <p className="px-4 pt-3 text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">
        Habis belanja? Tekan nama bahan, lalu ketik harga barunya.
      </p>

      <div className="flex-1 overflow-y-auto p-3 pb-8">
        {byCat.map(([cat, list]) => (
          <div key={cat} className="mb-4">
            <div className="text-[length:calc(15px*var(--fs))] font-extrabold text-[var(--color-muted)] mb-2">{INGREDIENT_CATEGORY[cat]}</div>
            {list.map(i => {
              const n = menuCount(i.id)
              const used = [
                i.overhead && `tiap gelas ${OVERHEAD_LABEL[i.overhead].toLowerCase()}`,
                i.id === params.sugar_id && 'gula standar',
                n ? `dipakai ${n} menu` : (!i.overhead && i.id !== params.sugar_id ? 'belum dipakai' : ''),
              ].filter(Boolean).join(' · ')
              return (
                <button key={i.id} onClick={() => setPricing(i)}
                  className="w-full text-left bg-white border-[1.5px] border-[var(--color-border)] rounded-xl mb-2 px-4 py-3 hover:border-[var(--color-primary)] active:scale-[0.99] transition-all flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[length:calc(16px*var(--fs))] font-bold">{i.name}</span>
                      <MovingBadge moving={i.moving} />
                    </div>
                    <div className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">{used}</div>
                  </div>
                  <div className="text-right tabular-nums flex-shrink-0">
                    <div className="text-[length:calc(17px*var(--fs))] font-extrabold">{rpr(i.pack_price)}</div>
                    <div className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)]">isi {fmtQty(i.pack_qty)} {i.unit}</div>
                  </div>
                  <span className="text-[length:calc(18px*var(--fs))] text-[var(--color-muted)]">›</span>
                </button>
              )
            })}
          </div>
        ))}
        {shown.length === 0 && <div className="text-center py-8 text-[var(--color-muted)] text-[length:calc(13px*var(--fs))]">Tidak ada bahan.</div>}
      </div>

      {pricing && <PriceUpdater {...data} ingredient={pricing} onClose={() => setPricing(null)} onMore={() => { setEditing(pricing); setPricing(null) }} />}
      {editing && <IngredientEditor {...data} ingredient={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
