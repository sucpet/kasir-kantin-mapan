'use client'
import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Ingredient, priceImpact, serveLabel } from '@/lib/hpp'
import Modal from '@/components/Modal'
import type { HppData } from './HppPanel'
import { rpr, num, fmtQty } from './ui'

interface Props extends HppData { ingredient: Ingredient; onClose: () => void; onMore: () => void }

const SHOW = 6

// Layar sederhana untuk habis belanja: satu kolom harga, langsung terlihat dampaknya ke untung menu
export default function PriceUpdater({ ingredient, onClose, onMore, ...data }: Props) {
  const [price, setPrice] = useState(String(ingredient.pack_price))
  const [saving, setSaving] = useState(false)

  const next = num(price)
  const changed = next !== null && next > 0 && next !== ingredient.pack_price
  const diff = changed ? next - ingredient.pack_price : 0
  const impact = changed
    ? priceImpact(ingredient.id, next, data.menus, data).sort((a, b) => (a.after.profit ?? Infinity) - (b.after.profit ?? Infinity))
    : []

  async function save() {
    if (!changed) { onClose(); return }
    setSaving(true)
    const ok = await data.patchIngredient(ingredient.id, { pack_price: next })
    if (!ok) { setSaving(false); return }
    await supabase.from('hpp_price_history').insert({ ingredient_id: ingredient.id, price: next, note: 'Harga diubah' })
    data.onToast(`Harga ${ingredient.name} disimpan`)
    onClose()
  }

  return (
    <Modal onClose={onClose}>
      <h2 className="text-[length:calc(18px*var(--fs))] font-extrabold mb-1">🛒 {ingredient.name}</h2>
      <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] mb-4">
        Harga terakhir <b className="text-[var(--color-text)]">{rpr(ingredient.pack_price)}</b> untuk isi {fmtQty(ingredient.pack_qty)} {ingredient.unit}
      </p>

      <label className="block text-[length:calc(14px*var(--fs))] font-bold mb-1.5">Harga beli sekarang</label>
      <div className="flex items-center gap-2 px-4 py-3 mb-4 rounded-xl border-2 border-[var(--color-primary)] bg-[var(--color-surface2)]">
        <span className="text-[length:calc(20px*var(--fs))] font-bold text-[var(--color-muted)]">Rp</span>
        <input autoFocus inputMode="numeric" value={price}
          onFocus={e => e.target.select()}
          onChange={e => setPrice(e.target.value.replace(/[^\d]/g, ''))}
          onKeyDown={e => e.key === 'Enter' && save()}
          className="flex-1 min-w-0 bg-transparent outline-none text-[length:calc(24px*var(--fs))] font-extrabold tabular-nums text-[var(--color-text)]" />
      </div>

      {changed && (
        <div className="rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] p-3 mb-4">
          <div className={`text-[length:calc(15px*var(--fs))] font-extrabold mb-2 ${diff > 0 ? 'text-[var(--color-danger-text)]' : 'text-[var(--color-success-text)]'}`}>
            {diff > 0 ? '▲ Naik' : '▼ Turun'} {rpr(Math.abs(diff))} ({Math.abs(diff / ingredient.pack_price * 100).toFixed(0)}%)
          </div>
          {impact.length === 0 ? (
            <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">Bahan ini belum dipakai di menu mana pun.</p>
          ) : (
            <>
              <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] mb-1.5">Untung per gelas/porsi jadi:</p>
              {impact.slice(0, SHOW).map(({ menu, serve, before, after }) => (
                <div key={`${menu.id}-${serve}`} className="flex items-baseline justify-between gap-2 py-1 border-b border-[var(--color-border)] last:border-0 text-[length:calc(14px*var(--fs))]">
                  <span className="min-w-0 truncate">{menu.name} <span className="text-[var(--color-muted)]">{serveLabel(menu, serve)}</span></span>
                  {after.profit === null ? (
                    <span className="tabular-nums whitespace-nowrap text-[var(--color-muted)]">modal {rpr(before.cost)} → <b className="text-[var(--color-text)]">{rpr(after.cost)}</b></span>
                  ) : (
                    <span className="tabular-nums whitespace-nowrap">
                      <span className="text-[var(--color-muted)]">{rpr(before.profit ?? 0)} → </span>
                      <b className={after.profit < 0 ? 'text-[var(--color-danger-text)]' : 'text-[var(--color-text)]'}>{after.profit < 0 ? 'RUGI ' : ''}{rpr(after.profit)}</b>
                      {after.sell !== before.sell && <span className="block text-right text-[length:calc(12px*var(--fs))] text-[var(--color-accent-text)]">harga jual jadi {rpr(after.sell ?? 0)}</span>}
                    </span>
                  )}
                </div>
              ))}
              {impact.length > SHOW && <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] mt-1.5">+ {impact.length - SHOW} menu lainnya ikut berubah</p>}
            </>
          )}
        </div>
      )}

      <button onClick={save} disabled={saving || (next !== null && next <= 0) || next === null}
        className="w-full py-3.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(16px*var(--fs))] font-extrabold mb-2 disabled:opacity-40">
        {saving ? 'Menyimpan...' : changed ? '💾 Simpan harga baru' : 'Tutup'}
      </button>
      {changed && (
        <button onClick={onClose} className="w-full py-3 rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] text-[length:calc(15px*var(--fs))] font-bold text-[var(--color-muted)] mb-2">
          Batal
        </button>
      )}
      <button onClick={onMore} className="w-full py-2 text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-muted)] underline underline-offset-2">
        Ubah detail lainnya (nama, isi kemasan, satuan…)
      </button>
    </Modal>
  )
}
