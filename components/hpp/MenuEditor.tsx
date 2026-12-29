'use client'
import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import { HppMenu, MenuCategory, Serve, IngredientCategory, RecipeItem, MENU_CATEGORY, INGREDIENT_CATEGORY, servesOf, serveLabel, lineCost, recipeCost, sugarCost, overheadCost, overheadItems, sellPrices, tierPrice, margin } from '@/lib/hpp'
import Modal from '@/components/Modal'
import ConfirmModal from '@/components/ConfirmModal'
import type { HppData } from './HppPanel'
import { Field, inputCls, labelCls, primaryBtn, secondaryBtn, rpr, pct, marginTone, num, fmtQty } from './ui'

interface Props extends HppData { menu: HppMenu | null; onClose: () => void }
interface Line { key: string; ingredient_id: string; qty: string; std: boolean }  // std = takaran standar kopi

const newKey = () => Math.random().toString(36).slice(2, 10)
const str = (n: number | null | undefined) => n === null || n === undefined ? '' : String(n)
const rp2 = (n: number) => `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`

export default function MenuEditor({ menu, menus, recipe, ingredients, ingById, params, reload, onToast, onClose }: Props) {
  const [form, setForm] = useState({
    name: menu?.name ?? '',
    category: (menu?.category ?? 'sachet') as MenuCategory,
    sell_hot: str(menu?.sell_hot),
    sell_cold: str(menu?.sell_cold),
    add_sugar: menu?.add_sugar ?? false,
    auto_price: menu?.auto_price ?? !menu,
    note: menu?.note ?? '',
  })
  const linesOf = (menuId: string | undefined, s: Serve): Line[] =>
    recipe.filter(r => r.menu_id === menuId && r.serve === s)
      .map(r => ({ key: newKey(), ingredient_id: r.ingredient_id, qty: r.qty === null ? '' : String(r.qty), std: r.qty === null }))
  const [lines, setLines] = useState<Record<Serve, Line[]>>({ hot: linesOf(menu?.id, 'hot'), cold: linesOf(menu?.id, 'cold') })
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const serves = servesOf(form)
  const isFood = form.category === 'makanan'
  const setLine = (s: Serve, key: string, patch: Partial<Line>) =>
    setLines(x => ({ ...x, [s]: x[s].map(l => l.key === key ? { ...l, ...patch } : l) }))

  function copyFrom(s: Serve, source: string) {
    if (!source) return
    const [menuId, from] = source.split(':') as [string, Serve]
    const copied = menuId === 'self' ? lines[from].map(l => ({ ...l, key: newKey() })) : linesOf(menuId, from)
    setLines(x => ({ ...x, [s]: copied }))
  }

  // Takaran standar hanya untuk bahan kategori kopi
  const isStd = (l: Line) => l.std && ingById.get(l.ingredient_id)?.category === 'kopi'
  // Baris form → baris resep (std = qty kosong)
  const toRecipe = (s: Serve): Pick<RecipeItem, 'ingredient_id' | 'qty'>[] =>
    lines[s].filter(l => l.ingredient_id).map(l => ({ ingredient_id: l.ingredient_id, qty: isStd(l) ? null : num(l.qty) ?? 0 }))
  const materialHot = recipeCost(toRecipe('hot'), ingById, params)
  const sell = sellPrices({
    category: form.category, auto_price: form.auto_price && !isFood,
    sell_hot: num(form.sell_hot), sell_cold: num(form.sell_cold),
  }, materialHot, params)
  const sugar = form.add_sugar ? sugarCost(ingById, params) : 0

  const cats = (Object.keys(INGREDIENT_CATEGORY) as IngredientCategory[]).filter(c => ingredients.some(i => i.category === c))

  async function save() {
    if (!form.name.trim()) { onToast('Nama menu wajib diisi'); return }
    const filled = serves.flatMap(s => lines[s].filter(l => l.ingredient_id).map(l => ({ s, l })))
    if (filled.some(({ l }) => !isStd(l) && !num(l.qty))) { onToast('Isi takaran semua bahan (lebih dari 0)'); return }
    const active = filled.map(({ s, l }) => ({ serve: s, ingredient_id: l.ingredient_id, qty: isStd(l) ? null : num(l.qty) }))
    const row = {
      name: form.name.trim(),
      category: form.category,
      sell_hot: num(form.sell_hot) === null ? null : Math.round(num(form.sell_hot)!),
      sell_cold: isFood || num(form.sell_cold) === null ? null : Math.round(num(form.sell_cold)!),
      add_sugar: !isFood && form.add_sugar,
      auto_price: !isFood && form.auto_price,
      note: form.note.trim() || null,
    }
    setSaving(true)
    const res = menu
      ? await supabase.from('hpp_menus').update(row).eq('id', menu.id).select('id').single()
      : await supabase.from('hpp_menus').insert(row).select('id').single()
    if (res.error) { setSaving(false); onToast('Gagal menyimpan menu'); return }
    const menuId = res.data.id as string
    // Resep baru disimpan dulu, baru resep lama dihapus — kalau gagal, resep lama tetap ada
    const oldIds = recipe.filter(r => r.menu_id === menuId).map(r => r.id!)
    if (active.length) {
      const ins = await supabase.from('hpp_recipe_items').insert(active.map(l => ({ ...l, menu_id: menuId })))
      if (ins.error) { setSaving(false); onToast('Gagal menyimpan bahan baku'); await reload(); return }
    }
    if (oldIds.length) await supabase.from('hpp_recipe_items').delete().in('id', oldIds)
    await reload()
    onToast(`${row.name} disimpan`)
    onClose()
  }

  async function doDelete() {
    if (!menu) return
    const { error } = await supabase.from('hpp_menus').delete().eq('id', menu.id)
    if (error) { onToast('Gagal menghapus'); return }
    await reload()
    onToast(`${menu.name} dihapus`)
    onClose()
  }

  return (
    <Modal size="lg" onClose={onClose}>
      <h2 className="text-[length:calc(16px*var(--fs))] font-extrabold text-center mb-4">{menu ? '✏️ Edit Menu HPP' : '➕ Tambah Menu HPP'}</h2>

      <Field label="Nama menu *"><input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="cth: Kopi Aceh" className={inputCls} /></Field>
      <Field label="Kategori">
        <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value as MenuCategory }))} className={`${inputCls} bg-white`}>
          {(Object.keys(MENU_CATEGORY) as MenuCategory[]).map(c => <option key={c} value={c}>{MENU_CATEGORY[c]}</option>)}
        </select>
      </Field>

      {!isFood && (
        <div className="rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] p-2.5 mb-3 flex flex-col gap-1.5 text-[length:calc(12px*var(--fs))]">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.add_sugar} onChange={e => setForm(f => ({ ...f, add_sugar: e.target.checked }))} />
            <span className="flex-1">+ Gula standar ({fmtQty(params.sugar_g)} gr)</span>
            <span className="tabular-nums text-[var(--color-muted)]">{rp2(sugarCost(ingById, params))}</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.auto_price} onChange={e => setForm(f => ({ ...f, auto_price: e.target.checked }))} />
            <span className="flex-1">Harga panas otomatis (tier modal bahan)</span>
            <span className="tabular-nums text-[var(--color-muted)]">{rpr(tierPrice(materialHot, params))}</span>
          </label>
        </div>
      )}

      {serves.map(s => {
        const sellKey = s === 'hot' ? 'sell_hot' : 'sell_cold'
        const material = recipeCost(toRecipe(s), ingById, params)
        const overhead = isFood ? 0 : overheadCost(ingredients, s)
        const cost = material + sugar + overhead
        const price = sell[s]
        const m = margin(price, cost)
        const others = menus.filter(x => x.id !== menu?.id && recipe.some(r => r.menu_id === x.id && r.serve === s))
        const priceLocked = s === 'hot' && form.auto_price && !isFood
        return (
          <div key={s} className="rounded-xl border border-[var(--color-border)] p-2.5 mb-3">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[length:calc(14px*var(--fs))] font-extrabold flex-1">{s === 'hot' ? (isFood ? '🍜' : '☕') : '🧊'} {serveLabel(form, s)}</span>
              <span className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">Harga jual</span>
              <input inputMode="numeric" disabled={priceLocked}
                value={priceLocked ? String(price ?? '') : form[sellKey]}
                onChange={e => setForm(f => ({ ...f, [sellKey]: e.target.value }))}
                placeholder={s === 'cold' && sell.hot ? `${sell.hot + params.cold_markup}` : '—'}
                className={`${inputCls} !w-24 !py-1 text-right disabled:opacity-60`} />
            </div>
            {s === 'cold' && !form.sell_cold && sell.hot !== null && (
              <p className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] -mt-1 mb-2 text-right">Kosong = panas + {rpr(params.cold_markup)}</p>
            )}

            <label className={labelCls}>Bahan baku</label>
            {lines[s].length === 0 && <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] italic mb-1.5">Belum ada bahan.</p>}
            {lines[s].map(l => {
              const ing = ingById.get(l.ingredient_id)
              const canStd = ing?.category === 'kopi'
              const std = isStd(l)
              return (
                <div key={l.key} className="flex items-center gap-1.5 mb-1.5">
                  <select value={l.ingredient_id}
                    onChange={e => { const next = ingById.get(e.target.value); setLine(s, l.key, { ingredient_id: e.target.value, std: next?.category === 'kopi' && (l.std || !l.qty || l.qty === '1') }) }}
                    className={`${inputCls} !py-1 bg-white min-w-0 flex-1`}>
                    <option value="">Pilih bahan…</option>
                    {cats.map(c => (
                      <optgroup key={c} label={INGREDIENT_CATEGORY[c]}>
                        {ingredients.filter(i => i.category === c).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </optgroup>
                    ))}
                  </select>
                  {canStd && (
                    <button onClick={() => setLine(s, l.key, { std: !l.std, qty: l.std ? String(params.coffee_g) : l.qty })} title="Takaran standar kopi"
                      className={`px-1.5 py-1 rounded-md text-[length:calc(10px*var(--fs))] font-bold border ${std ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-on-primary)]' : 'border-[var(--color-border)] text-[var(--color-muted)]'}`}>
                      Std
                    </button>
                  )}
                  <input inputMode="decimal" disabled={std} value={std ? String(params.coffee_g) : l.qty} onChange={e => setLine(s, l.key, { qty: e.target.value })}
                    className={`${inputCls} !w-16 !py-1 text-right disabled:opacity-60`} />
                  <span className="w-[calc(36px*var(--fs))] text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">{ing?.unit ?? ''}</span>
                  <span className="w-[calc(56px*var(--fs))] text-right text-[length:calc(11px*var(--fs))] tabular-nums">
                    {ing ? rpr(lineCost({ ingredient_id: l.ingredient_id, qty: std ? null : num(l.qty) ?? 0 }, ingById, params)) : ''}
                  </span>
                  <button onClick={() => setLines(x => ({ ...x, [s]: x[s].filter(y => y.key !== l.key) }))} className="text-[var(--color-danger-text)] opacity-60 hover:opacity-100 px-0.5">✕</button>
                </div>
              )
            })}
            <div className="flex items-center gap-2 mt-1">
              <button onClick={() => setLines(x => ({ ...x, [s]: [...x[s], { key: newKey(), ingredient_id: '', qty: '1', std: false }] }))}
                className="text-[length:calc(12px*var(--fs))] font-bold text-[var(--color-primary)] hover:underline">+ Bahan</button>
              <select value="" onChange={e => copyFrom(s, e.target.value)}
                className="ml-auto max-w-[60%] px-2 py-1 rounded-lg border border-[var(--color-border)] bg-white text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">
                <option value="">📋 Salin bahan dari…</option>
                {s === 'cold' && lines.hot.length > 0 && <option value="self:hot">Resep Panas menu ini</option>}
                {others.map(x => <option key={x.id} value={`${x.id}:${s}`}>{x.name}</option>)}
              </select>
            </div>

            <div className="mt-2 pt-2 border-t border-[var(--color-border)] text-[length:calc(11px*var(--fs))] tabular-nums text-[var(--color-muted)]">
              <div className="flex justify-between"><span>Modal bahan</span><span>{rp2(material)}</span></div>
              {sugar > 0 && <div className="flex justify-between"><span>Gula {fmtQty(params.sugar_g)} gr</span><span>{rp2(sugar)}</span></div>}
              {!isFood && (
                <div className="flex justify-between gap-2">
                  <span className="truncate">Overhead {s === 'hot' ? 'panas' : 'dingin'} ({overheadItems(ingredients, s).map(i => i.name).join(' + ') || '—'})</span>
                  <span>{rp2(overhead)}</span>
                </div>
              )}
              <div className="flex justify-between text-[length:calc(12px*var(--fs))] text-[var(--color-text)] mt-1">
                <span>HPP <b>{rpr(cost)}</b>{price ? ` · Profit ${rpr(price - cost)}` : ''}</span>
                <b className={marginTone(m)}>{pct(m)}</b>
              </div>
            </div>
          </div>
        )
      })}

      <Field label="Catatan"><textarea value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} rows={2} className={inputCls} /></Field>

      <button onClick={save} disabled={saving} className={`${primaryBtn} mb-1.5`}>{saving ? 'Menyimpan...' : '💾 Simpan'}</button>
      {menu && (
        <button onClick={() => setConfirmDelete(true)} className="w-full py-2.5 rounded-lg text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-danger-text)] mb-1.5">
          🗑️ Hapus menu
        </button>
      )}
      <button onClick={onClose} className={secondaryBtn}>Batal</button>

      {confirmDelete && menu && (
        <ConfirmModal title="Hapus Menu?" message={`"${menu.name}" dan resepnya akan dihapus. Bahan baku tidak ikut terhapus.`}
          confirmLabel="Ya, Hapus" danger onConfirm={doDelete} onCancel={() => setConfirmDelete(false)} />
      )}
    </Modal>
  )
}
