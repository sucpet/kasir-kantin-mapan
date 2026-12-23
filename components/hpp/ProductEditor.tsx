'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { HppProduct, HppCategory, HppPriceHistory, CATEGORY_LABEL, materialCost, hpp, margin } from '@/lib/hpp'
import Modal from '@/components/Modal'
import ConfirmModal from '@/components/ConfirmModal'
import type { HppData } from './HppPanel'
import { Field, inputCls, primaryBtn, secondaryBtn, rpr, pct, marginTone, num } from './ui'

interface Props extends HppData { product: HppProduct | null; onClose: () => void }

const str = (n: number | null | undefined) => n === null || n === undefined ? '' : String(n)

export default function ProductEditor({ product, params, reload, onToast, onClose }: Props) {
  const [form, setForm] = useState({
    name: product?.name ?? '',
    category: (product?.category ?? 'sachet') as HppCategory,
    pack_price: str(product?.pack_price),
    pack_qty: str(product?.pack_qty ?? 10),
    sell_hot: str(product?.sell_hot),
    sell_cold: str(product?.sell_cold),
    moving: product?.moving ?? '',
    note: product?.note ?? '',
  })
  const [history, setHistory] = useState<HppPriceHistory[]>([])
  const [hist, setHist] = useState({ price: '', note: '' })
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!product) return
    supabase.from('hpp_price_history').select('*').eq('product_id', product.id).order('created_at', { ascending: false })
      .then(({ data }) => setHistory((data ?? []).map(h => ({ ...h, price: Number(h.price) }))))
  }, [product])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const isFood = form.category === 'makanan'
  const preview = { category: form.category, pack_price: num(form.pack_price) ?? 0, pack_qty: num(form.pack_qty) ?? 0 }
  const hot = hpp(preview, params, 'hot')
  const cold = hpp(preview, params, 'cold')

  async function save() {
    const pack_price = num(form.pack_price)
    const pack_qty = num(form.pack_qty)
    if (!form.name.trim()) { onToast('Nama wajib diisi'); return }
    if (pack_price === null || !pack_qty) { onToast('Harga grosir & isi kemasan wajib diisi'); return }
    const row = {
      name: form.name.trim(),
      category: form.category,
      pack_price, pack_qty,
      sell_hot: num(form.sell_hot) === null ? null : Math.round(num(form.sell_hot)!),
      sell_cold: isFood || num(form.sell_cold) === null ? null : Math.round(num(form.sell_cold)!),
      moving: form.moving === '' ? null : form.moving,
      note: form.note.trim() || null,
    }
    setSaving(true)
    const res = product
      ? await supabase.from('hpp_products').update(row).eq('id', product.id).select('id').single()
      : await supabase.from('hpp_products').insert(row).select('id').single()
    if (res.error) { setSaving(false); onToast('Gagal menyimpan'); return }
    if (!product || product.pack_price !== pack_price) {
      await supabase.from('hpp_price_history').insert({ product_id: res.data.id, price: pack_price, note: product ? 'Harga grosir diubah' : 'Harga awal' })
    }
    await reload()
    onToast(`${row.name} disimpan`)
    onClose()
  }

  async function addHistory() {
    const price = num(hist.price)
    if (!product || price === null) return
    const { data, error } = await supabase.from('hpp_price_history')
      .insert({ product_id: product.id, price, note: hist.note.trim() || null }).select('*').single()
    if (error) { onToast('Gagal mencatat harga'); return }
    setHistory(h => [{ ...data, price: Number(data.price) }, ...h])
    setHist({ price: '', note: '' })
  }

  async function removeHistory(id: string) {
    const { error } = await supabase.from('hpp_price_history').delete().eq('id', id)
    if (!error) setHistory(h => h.filter(x => x.id !== id))
  }

  async function doDelete() {
    if (!product) return
    const { error } = await supabase.from('hpp_products').delete().eq('id', product.id)
    if (error) { onToast('Gagal menghapus'); return }
    await reload()
    onToast(`${product.name} dihapus`)
    onClose()
  }

  return (
    <Modal onClose={onClose}>
      <h2 className="text-[length:calc(16px*var(--fs))] font-extrabold text-center mb-4">{product ? '✏️ Edit Produk' : '➕ Tambah Produk'}</h2>

      <Field label="Nama *"><input value={form.name} onChange={set('name')} placeholder="cth: Kapal Api Silver 350gr" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Kategori">
          <select value={form.category} onChange={set('category')} className={`${inputCls} bg-white`}>
            {(Object.keys(CATEGORY_LABEL) as HppCategory[]).map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </Field>
        <Field label="Kecepatan laku">
          <select value={form.moving} onChange={set('moving')} className={`${inputCls} bg-white`}>
            <option value="">— Biasa</option>
            <option value="fast">⚡ Fast-moving</option>
            <option value="slow">🐢 Slow-moving</option>
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Harga grosir *" hint="Harga terbaik per kemasan">
          <input inputMode="decimal" value={form.pack_price} onChange={set('pack_price')} placeholder="30139" className={inputCls} />
        </Field>
        <Field label={form.category === 'kopi' ? 'Isi kemasan (gram) *' : 'Isi kemasan (pcs) *'}
          hint={form.category === 'kopi' ? `${params.coffee_g} gr/cup` : 'Jumlah sachet/porsi'}>
          <input inputMode="decimal" value={form.pack_qty} onChange={set('pack_qty')} className={inputCls} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label={isFood ? 'Harga jual' : 'Harga jual panas'}>
          <input inputMode="numeric" value={form.sell_hot} onChange={set('sell_hot')} placeholder="5000" className={inputCls} />
        </Field>
        {!isFood && (
          <Field label="Harga jual dingin">
            <input inputMode="numeric" value={form.sell_cold} onChange={set('sell_cold')} placeholder="6000" className={inputCls} />
          </Field>
        )}
      </div>

      <div className="rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] p-2.5 mb-3 text-[length:calc(12px*var(--fs))] tabular-nums">
        <div className="flex justify-between"><span className="text-[var(--color-muted)]">Modal bahan / {isFood ? 'porsi' : 'cup'}</span><b>{rpr(materialCost(preview, params))}</b></div>
        {[{ label: isFood ? 'HPP' : 'HPP panas', cost: hot, sell: num(form.sell_hot) }, ...(isFood ? [] : [{ label: 'HPP dingin', cost: cold, sell: num(form.sell_cold) }])]
          .map(x => {
            const m = margin(x.sell, x.cost)
            return (
              <div key={x.label} className="flex justify-between">
                <span className="text-[var(--color-muted)]">{x.label}</span>
                <span><b>{x.cost === null ? '—' : rpr(x.cost)}</b> <span className={`font-bold ${marginTone(m)}`}>· {pct(m)}</span></span>
              </div>
            )
          })}
      </div>

      <Field label="Catatan"><textarea value={form.note} onChange={set('note')} rows={2} className={inputCls} /></Field>

      {product && (
        <div className="mb-4">
          <label className="block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-1.5">Histori harga</label>
          <div className="flex gap-1.5 mb-2">
            <input inputMode="decimal" value={hist.price} onChange={e => setHist(h => ({ ...h, price: e.target.value }))} placeholder="Harga" className={`${inputCls} !w-28`} />
            <input value={hist.note} onChange={e => setHist(h => ({ ...h, note: e.target.value }))} placeholder="Catatan (cth: Shopee, isi 30)" className={inputCls} />
            <button onClick={addHistory} disabled={num(hist.price) === null}
              className="px-3 rounded-lg bg-[var(--color-primary)] text-white font-bold disabled:opacity-40">+</button>
          </div>
          {history.length === 0 && <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] italic">Belum ada catatan harga.</p>}
          {history.map(h => (
            <div key={h.id} className="flex items-center gap-2 py-1 border-b border-[var(--color-border)] last:border-0 text-[length:calc(12px*var(--fs))]">
              <span className="tabular-nums font-bold w-24">{rpr(h.price)}</span>
              <span className="flex-1 min-w-0 truncate text-[var(--color-muted)]">{h.note ?? ''}</span>
              <span className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] whitespace-nowrap">{new Date(h.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: '2-digit' })}</span>
              <button onClick={() => setForm(f => ({ ...f, pack_price: String(h.price) }))} title="Pakai sebagai harga grosir"
                className="text-[length:calc(10px*var(--fs))] font-bold text-[var(--color-primary)] hover:underline whitespace-nowrap">Pakai</button>
              <button onClick={() => removeHistory(h.id)} className="text-[var(--color-danger)] opacity-60 hover:opacity-100">✕</button>
            </div>
          ))}
        </div>
      )}

      <button onClick={save} disabled={saving} className={`${primaryBtn} mb-1.5`}>{saving ? 'Menyimpan...' : '💾 Simpan'}</button>
      {product && (
        <button onClick={() => setConfirmDelete(true)}
          className="w-full py-2.5 rounded-lg text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-danger)] mb-1.5">
          🗑️ Hapus produk
        </button>
      )}
      <button onClick={onClose} className={secondaryBtn}>Batal</button>

      {confirmDelete && product && (
        <ConfirmModal title="Hapus Produk?" message={`"${product.name}" dan histori harganya akan dihapus.`}
          confirmLabel="Ya, Hapus" danger onConfirm={doDelete} onCancel={() => setConfirmDelete(false)} />
      )}
    </Modal>
  )
}
