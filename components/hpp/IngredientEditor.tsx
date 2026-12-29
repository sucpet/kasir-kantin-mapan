'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { Ingredient, IngredientCategory, Unit, Overhead, PriceHistory, INGREDIENT_CATEGORY, OVERHEAD_LABEL, UNITS, unitCost, serveLabel, lineQty } from '@/lib/hpp'
import Modal from '@/components/Modal'
import ConfirmModal from '@/components/ConfirmModal'
import type { HppData } from './HppPanel'
import { Field, inputCls, labelCls, primaryBtn, secondaryBtn, rpr, num, fmtQty } from './ui'

interface Props extends HppData { ingredient: Ingredient | null; onClose: () => void }

const str = (n: number | null | undefined) => n === null || n === undefined ? '' : String(n)
const defaultUnit: Record<IngredientCategory, Unit> = { kopi: 'gr', sachet: 'sachet', makanan: 'pcs', pelengkap: 'pcs' }

export default function IngredientEditor({ ingredient, menus, recipe, params, reload, onToast, onClose }: Props) {
  const [form, setForm] = useState({
    name: ingredient?.name ?? '',
    category: (ingredient?.category ?? 'sachet') as IngredientCategory,
    unit: (ingredient?.unit ?? 'sachet') as Unit,
    pack_price: str(ingredient?.pack_price),
    pack_qty: str(ingredient?.pack_qty ?? 10),
    retail_price: str(ingredient?.retail_price),
    overhead: (ingredient?.overhead ?? '') as Overhead | '',
    moving: ingredient?.moving ?? '',
    note: ingredient?.note ?? '',
  })
  const [history, setHistory] = useState<PriceHistory[]>([])
  const [hist, setHist] = useState({ price: '', note: '' })
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!ingredient) return
    supabase.from('hpp_price_history').select('*').eq('ingredient_id', ingredient.id).order('created_at', { ascending: false })
      .then(({ data }) => setHistory((data ?? []).map(h => ({ ...h, price: Number(h.price) }))))
  }, [ingredient])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const usedIn = ingredient ? recipe.filter(r => r.ingredient_id === ingredient.id) : []
  const perUnit = unitCost({ pack_price: num(form.pack_price) ?? 0, pack_qty: num(form.pack_qty) ?? 0 })

  async function save() {
    const pack_price = num(form.pack_price)
    const pack_qty = num(form.pack_qty)
    if (!form.name.trim()) { onToast('Nama wajib diisi'); return }
    if (pack_price === null || !pack_qty) { onToast('Harga & isi kemasan wajib diisi'); return }
    const row = {
      name: form.name.trim(), category: form.category, unit: form.unit, pack_price, pack_qty,
      retail_price: num(form.retail_price),
      overhead: form.overhead === '' ? null : form.overhead,
      moving: form.moving === '' ? null : form.moving,
      note: form.note.trim() || null,
    }
    setSaving(true)
    const res = ingredient
      ? await supabase.from('hpp_ingredients').update(row).eq('id', ingredient.id).select('id').single()
      : await supabase.from('hpp_ingredients').insert(row).select('id').single()
    if (res.error) { setSaving(false); onToast('Gagal menyimpan'); return }
    if (!ingredient || ingredient.pack_price !== pack_price) {
      await supabase.from('hpp_price_history').insert({ ingredient_id: res.data.id, price: pack_price, note: ingredient ? 'Harga diubah' : 'Harga awal' })
    }
    await reload()
    onToast(`${row.name} disimpan`)
    onClose()
  }

  async function addHistory() {
    const price = num(hist.price)
    if (!ingredient || price === null) return
    const { data, error } = await supabase.from('hpp_price_history')
      .insert({ ingredient_id: ingredient.id, price, note: hist.note.trim() || null }).select('*').single()
    if (error) { onToast('Gagal mencatat harga'); return }
    setHistory(h => [{ ...data, price: Number(data.price) }, ...h])
    setHist({ price: '', note: '' })
  }

  async function removeHistory(id: string) {
    const { error } = await supabase.from('hpp_price_history').delete().eq('id', id)
    if (!error) setHistory(h => h.filter(x => x.id !== id))
  }

  async function doDelete() {
    if (!ingredient) return
    const { error } = await supabase.from('hpp_ingredients').delete().eq('id', ingredient.id)
    setConfirmDelete(false)
    if (error) { onToast('Gagal menghapus — bahan masih dipakai di menu'); return }
    await reload()
    onToast(`${ingredient.name} dihapus`)
    onClose()
  }

  return (
    <Modal size="lg" onClose={onClose}>
      <h2 className="text-[length:calc(16px*var(--fs))] font-extrabold text-center mb-4">{ingredient ? '✏️ Detail Bahan' : '➕ Bahan Baru'}</h2>

      <Field label="Nama *"><input value={form.name} onChange={set('name')} placeholder="cth: Kapal Api Silver 350gr" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Kategori">
          <select value={form.category} className={`${inputCls} bg-white`}
            onChange={e => { const c = e.target.value as IngredientCategory; setForm(f => ({ ...f, category: c, unit: ingredient ? f.unit : defaultUnit[c] })) }}>
            {(Object.keys(INGREDIENT_CATEGORY) as IngredientCategory[]).map(c => <option key={c} value={c}>{INGREDIENT_CATEGORY[c]}</option>)}
          </select>
        </Field>
        <Field label="Seberapa cepat habis">
          <select value={form.moving} onChange={set('moving')} className={`${inputCls} bg-white`}>
            <option value="">— Biasa</option>
            <option value="fast">⚡ Cepat habis</option>
            <option value="slow">🐢 Lambat habis</option>
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Harga 1 kemasan *">
          <input inputMode="decimal" value={form.pack_price} onChange={set('pack_price')} placeholder="30139" className={inputCls} />
        </Field>
        <Field label="Isi kemasan *">
          <input inputMode="decimal" value={form.pack_qty} onChange={set('pack_qty')} className={inputCls} />
        </Field>
        <Field label="Satuan">
          <select value={form.unit} onChange={set('unit')} className={`${inputCls} bg-white`}>
            {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Harga eceran (pembanding)" hint="Boleh kosong">
          <input inputMode="decimal" value={form.retail_price} onChange={set('retail_price')} placeholder="—" className={inputCls} />
        </Field>
        <Field label="Dipakai tiap gelas?" hint="Kalau ya, otomatis masuk modal: 1 per gelas">
          <select value={form.overhead} onChange={set('overhead')} className={`${inputCls} bg-white`}>
            <option value="">— Tidak</option>
            {(Object.keys(OVERHEAD_LABEL) as Overhead[]).map(o => <option key={o} value={o}>Ya, tiap gelas {OVERHEAD_LABEL[o].toLowerCase()}</option>)}
          </select>
        </Field>
      </div>
      <div className="rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] p-2.5 mb-3 text-[length:calc(12px*var(--fs))] tabular-nums">
        <div className="flex justify-between">
          <span className="text-[var(--color-muted)]">Biaya per {form.unit}</span>
          <b>Rp {perUnit.toLocaleString('id-ID', { maximumFractionDigits: 2 })}</b>
        </div>
        {num(form.retail_price) !== null && num(form.pack_price) !== null && num(form.retail_price)! > 0 && (
          <div className="flex justify-between text-[length:calc(11px*var(--fs))]">
            <span className="text-[var(--color-muted)]">Hemat vs eceran {rpr(num(form.retail_price)!)}</span>
            <span>{((1 - num(form.pack_price)! / num(form.retail_price)!) * 100).toFixed(1).replace('.', ',')}%</span>
          </div>
        )}
      </div>

      {ingredient && (
        <div className="mb-3">
          <label className={labelCls}>Dipakai di {usedIn.length ? `${new Set(usedIn.map(u => u.menu_id)).size} menu` : ''}</label>
          {usedIn.length === 0 && <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] italic">Belum dipakai di menu mana pun.</p>}
          {usedIn.map((u, i) => {
            const m = menus.find(x => x.id === u.menu_id)
            return m && (
              <div key={u.id ?? i} className="flex justify-between text-[length:calc(12px*var(--fs))] py-0.5">
                <span>{m.name} <span className="text-[var(--color-muted)]">· {serveLabel(m, u.serve)}</span></span>
                <span className="tabular-nums text-[var(--color-muted)]">{fmtQty(lineQty(u, params))} {form.unit}{u.qty === null ? ' (std)' : ''} = <b className="text-[var(--color-text)]">{rpr(perUnit * lineQty(u, params))}</b></span>
              </div>
            )
          })}
        </div>
      )}

      <Field label="Catatan"><textarea value={form.note} onChange={set('note')} rows={2} className={inputCls} /></Field>

      {ingredient && (
        <div className="mb-4">
          <label className={labelCls}>Histori harga kemasan</label>
          <div className="flex gap-1.5 mb-2">
            <input inputMode="decimal" value={hist.price} onChange={e => setHist(h => ({ ...h, price: e.target.value }))} placeholder="Harga" className={`${inputCls} !w-28`} />
            <input value={hist.note} onChange={e => setHist(h => ({ ...h, note: e.target.value }))} placeholder="Catatan (cth: Shopee, isi 30)" className={inputCls} />
            <button onClick={addHistory} disabled={num(hist.price) === null}
              className="px-3 rounded-lg bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold disabled:opacity-40">+</button>
          </div>
          {history.length === 0 && <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] italic">Belum ada catatan harga.</p>}
          {history.map(h => (
            <div key={h.id} className="flex items-center gap-2 py-1 border-b border-[var(--color-border)] last:border-0 text-[length:calc(12px*var(--fs))]">
              <span className="tabular-nums font-bold w-24">{rpr(h.price)}</span>
              <span className="flex-1 min-w-0 truncate text-[var(--color-muted)]">{h.note ?? ''}</span>
              <span className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] whitespace-nowrap">{new Date(h.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: '2-digit' })}</span>
              <button onClick={() => setForm(f => ({ ...f, pack_price: String(h.price) }))} title="Pakai sebagai harga kemasan"
                className="text-[length:calc(10px*var(--fs))] font-bold text-[var(--color-primary)] hover:underline whitespace-nowrap">Pakai</button>
              <button onClick={() => removeHistory(h.id)} className="text-[var(--color-danger-text)] opacity-60 hover:opacity-100">✕</button>
            </div>
          ))}
        </div>
      )}

      <button onClick={save} disabled={saving} className={`${primaryBtn} mb-1.5`}>{saving ? 'Menyimpan...' : '💾 Simpan'}</button>
      {ingredient && (
        <button onClick={() => usedIn.length ? onToast('Hapus dulu dari resep menu yang memakainya') : setConfirmDelete(true)}
          className="w-full py-2.5 rounded-lg text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-danger-text)] mb-1.5">
          🗑️ Hapus bahan
        </button>
      )}
      <button onClick={onClose} className={secondaryBtn}>Batal</button>

      {confirmDelete && ingredient && (
        <ConfirmModal title="Hapus Bahan Baku?" message={`"${ingredient.name}" dan histori harganya akan dihapus.`}
          confirmLabel="Ya, Hapus" danger onConfirm={doDelete} onCancel={() => setConfirmDelete(false)} />
      )}
    </Modal>
  )
}
