'use client'
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { MenuItem } from '@/lib/types'
import { sortCategories } from '@/lib/utils'

interface Props {
  onToast: (msg: string) => void
}

export default function StokTab({ onToast }: Props) {
  const [items, setItems] = useState<MenuItem[]>([])
  const [stockEdits, setStockEdits] = useState<Record<string, string>>({})
  const [threshEdits, setThreshEdits] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)

  const fetchItems = useCallback(async () => {
    const { data } = await supabase
      .from('menu_items')
      .select('*')
      .order('category')
      .order('name')
    if (data) setItems(data)
    setLoading(false)
  }, [])

  useEffect(() => { fetchItems() }, [fetchItems])

  async function patchItem(id: string, patch: Partial<MenuItem>) {
    setSaving(prev => ({ ...prev, [id]: true }))
    const { error } = await supabase.from('menu_items').update(patch).eq('id', id)
    if (error) {
      onToast('Gagal menyimpan')
    } else {
      setItems(prev => prev.map(i => i.id === id ? { ...i, ...patch } : i))
    }
    setSaving(prev => ({ ...prev, [id]: false }))
  }

  async function toggleTracking(item: MenuItem) {
    const newStock = item.stock === null ? 0 : null
    await patchItem(item.id, { stock: newStock })
    onToast(newStock === null ? `${item.name}: jumlah tidak dihitung` : `${item.name}: jumlah dihitung, isi stoknya`)
  }

  async function setAvailable(item: MenuItem, available: boolean) {
    if (item.available === available) return
    await patchItem(item.id, { available })
    onToast(`${item.name}: ${available ? 'ada' : 'habis'}`)
  }

  async function quickAdd(item: MenuItem, delta: number) {
    if (item.stock === null) return
    const newStock = Math.max(0, item.stock + delta)
    await patchItem(item.id, { stock: newStock })
    setStockEdits(prev => { const n = { ...prev }; delete n[item.id]; return n })
  }

  function stockInputVal(item: MenuItem): string {
    if (item.id in stockEdits) return stockEdits[item.id]
    return item.stock !== null ? String(item.stock) : ''
  }

  function threshInputVal(item: MenuItem): string {
    if (item.id in threshEdits) return threshEdits[item.id]
    return String(item.stock_threshold)
  }

  async function commitStock(item: MenuItem) {
    if (!(item.id in stockEdits)) return
    const num = parseInt(stockEdits[item.id])
    if (isNaN(num) || num < 0) {
      setStockEdits(prev => { const n = { ...prev }; delete n[item.id]; return n })
      return
    }
    await patchItem(item.id, { stock: num })
    setStockEdits(prev => { const n = { ...prev }; delete n[item.id]; return n })
    onToast(`${item.name}: stok → ${num}`)
  }

  async function commitThreshold(item: MenuItem) {
    if (!(item.id in threshEdits)) return
    const num = parseInt(threshEdits[item.id])
    if (isNaN(num) || num < 0) {
      setThreshEdits(prev => { const n = { ...prev }; delete n[item.id]; return n })
      return
    }
    await patchItem(item.id, { stock_threshold: num })
    setThreshEdits(prev => { const n = { ...prev }; delete n[item.id]; return n })
  }

  const grouped = items.reduce<Record<string, MenuItem[]>>((acc, item) => {
    if (!acc[item.category]) acc[item.category] = []
    acc[item.category].push(item)
    return acc
  }, {})

  const trackedItems = items.filter(i => i.stock !== null)
  const habisCount = trackedItems.filter(i => i.stock === 0 && i.available).length
  const menipisCount = trackedItems.filter(i => i.available && i.stock! > 0 && i.stock! <= i.stock_threshold).length
  const unavailableCount = items.filter(i => !i.available).length

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="px-4 py-3 bg-white border-b border-[var(--color-border)] flex-shrink-0">
        <p className="text-[length:calc(14px*var(--fs))] text-[var(--color-muted)]">
          Tekan <b className="text-[var(--color-text)]">Habis</b> kalau menu sedang tidak bisa dijual — menu itu langsung tidak bisa dipesan di Kasir dan HP pelanggan.
        </p>
        {(unavailableCount > 0 || habisCount > 0 || menipisCount > 0) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[length:calc(14px*var(--fs))] font-bold">
            {unavailableCount + habisCount > 0 && <span className="text-[var(--color-danger-text)]">❌ {unavailableCount + habisCount} habis</span>}
            {menipisCount > 0 && <span className="text-[var(--color-accent-text)]">⚠ {menipisCount} hampir habis</span>}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 pb-8">
        {loading && (
          <div className="text-center py-8 text-[var(--color-muted)] text-[length:calc(15px*var(--fs))]">Memuat...</div>
        )}

        {!loading && sortCategories(Object.keys(grouped)).map(cat => [cat, grouped[cat]] as const).map(([cat, catItems]) => (
          <div key={cat} className="mb-5">
            <div className="text-[length:calc(16px*var(--fs))] font-extrabold text-[var(--color-muted)] mb-2 px-0.5">{cat}</div>
            {catItems.map(item => {
              const busy = !!saving[item.id]
              const countOut = item.stock === 0
              const low = item.stock !== null && item.stock > 0 && item.stock <= item.stock_threshold
              const seg = (on: boolean, active: string) =>
                `flex-1 py-3 text-[length:calc(15px*var(--fs))] font-extrabold transition-colors disabled:opacity-50 ${on ? active : 'text-[var(--color-muted)]'}`
              const step = 'w-11 min-[360px]:w-12 h-12 flex-shrink-0 rounded-xl bg-[var(--color-surface2)] border-[1.5px] border-[var(--color-border)] text-[length:calc(16px*var(--fs))] font-extrabold text-[var(--color-text)] disabled:opacity-40 active:scale-95'
              return (
                <div key={item.id} className="bg-white border-[1.5px] border-[var(--color-border)] rounded-xl mb-2.5 p-3">
                  <div className="flex items-center gap-3 mb-2.5">
                    <div className="flex-1 min-w-0">
                      <div className="text-[length:calc(16px*var(--fs))] font-bold">{item.name}</div>
                      {countOut && item.available && <div className="text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-danger-text)]">Stok 0 — tidak bisa dipesan</div>}
                      {low && <div className="text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-accent-text)]">⚠ Hampir habis, sisa {item.stock}</div>}
                    </div>
                    <div className="flex rounded-xl border-[1.5px] border-[var(--color-border)] overflow-hidden w-[calc(190px*var(--fs))] max-w-[55%] flex-shrink-0">
                      <button onClick={() => setAvailable(item, true)} disabled={busy}
                        className={seg(item.available, 'bg-[var(--color-success)] text-white')}>✅ Ada</button>
                      <button onClick={() => setAvailable(item, false)} disabled={busy}
                        className={seg(!item.available, 'bg-[var(--color-danger)] text-white')}>❌ Habis</button>
                    </div>
                  </div>

                  {item.available && (item.stock === null ? (
                    <button onClick={() => toggleTracking(item)} disabled={busy}
                      className="min-h-11 px-3 rounded-lg border border-[var(--color-border)] text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-muted)]">
                      + Hitung jumlah stok
                    </button>
                  ) : (
                    <div className="border-t border-[var(--color-border)] pt-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 min-[360px]:gap-2">
                        <span className="text-[length:calc(14px*var(--fs))] font-bold text-[var(--color-muted)] mr-auto max-[359px]:basis-full">Sisa</span>
                        <button onClick={() => quickAdd(item, -5)} disabled={busy || item.stock <= 0} className={step}>−5</button>
                        <button onClick={() => quickAdd(item, -1)} disabled={busy || item.stock <= 0} className={step}>−1</button>
                        <input type="number" inputMode="numeric" value={stockInputVal(item)}
                          onChange={e => setStockEdits(prev => ({ ...prev, [item.id]: e.target.value }))}
                          onFocus={e => e.target.select()}
                          onBlur={() => commitStock(item)}
                          onKeyDown={e => e.key === 'Enter' && commitStock(item)}
                          className="w-14 min-[360px]:w-[calc(64px*var(--fs))] flex-1 min-[360px]:flex-none h-12 text-center text-[length:calc(18px*var(--fs))] font-extrabold border-[1.5px] border-[var(--color-border)] rounded-xl outline-none focus:border-[var(--color-primary)] tabular-nums bg-transparent" />
                        <button onClick={() => quickAdd(item, 1)} disabled={busy} className={step}>+1</button>
                        <button onClick={() => quickAdd(item, 5)} disabled={busy} className={step}>+5</button>
                      </div>
                      <div className="flex items-center gap-2 mt-2 text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">
                        <span>Beri tanda ⚠ kalau sisa</span>
                        <input type="number" inputMode="numeric" value={threshInputVal(item)}
                          onChange={e => setThreshEdits(prev => ({ ...prev, [item.id]: e.target.value }))}
                          onFocus={e => e.target.select()}
                          onBlur={() => commitThreshold(item)}
                          onKeyDown={e => e.key === 'Enter' && commitThreshold(item)}
                          className="w-14 h-9 text-center font-bold border border-[var(--color-border)] rounded-lg outline-none focus:border-[var(--color-primary)] tabular-nums bg-transparent" />
                        <span>atau kurang</span>
                        <button onClick={() => toggleTracking(item)} disabled={busy}
                          className="ml-auto min-h-10 px-2 font-semibold underline underline-offset-2">Jangan hitung</button>
                      </div>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
