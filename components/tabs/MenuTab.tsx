'use client'
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { MenuItem, MenuOption } from '@/lib/types'
import { rp, sortCategories } from '@/lib/utils'
import Modal from '@/components/Modal'
import ConfirmModal from '@/components/ConfirmModal'

interface MenuTabProps {
  onToast: (msg: string) => void
}

type FormOpt = { name: string; choices: string[]; prices: Record<string, number>; multi: boolean; optional: boolean; newChoice: string; newPrice: string }

export default function MenuTab({ onToast }: MenuTabProps) {
  const [items, setItems] = useState<MenuItem[]>([])
  const [activeCat, setActiveCat] = useState('Semua')
  const [categories, setCategories] = useState<string[]>([])
  const [editorItem, setEditorItem] = useState<MenuItem | null | 'new'>('new')
  const [showEditor, setShowEditor] = useState(false)
  const [form, setForm] = useState({ name: '', price: '', category: '', newCat: '', imageUrl: '' })
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState('')
  const [formOpts, setFormOpts] = useState<FormOpt[]>([])
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [priceItem, setPriceItem] = useState<MenuItem | null>(null)
  const [priceVal, setPriceVal] = useState('')
  const [showOpts, setShowOpts] = useState(false)

  const fetchItems = useCallback(async () => {
    const { data } = await supabase.from('menu_items').select('*').order('category').order('name')
    if (data) {
      setItems(data)
      setCategories(sortCategories([...new Set(data.map((i: MenuItem) => i.category))]))
    }
  }, [])

  useEffect(() => { fetchItems() }, [fetchItems])

  function openNew() {
    setEditorItem('new')
    setForm({ name: '', price: '', category: categories.length > 0 ? categories[0] : '__new__', newCat: '', imageUrl: '' })
    setImageFile(null)
    setImagePreview('')
    setFormOpts([])
    setShowOpts(false)
    setShowEditor(true)
  }

  function openEdit(item: MenuItem) {
    setEditorItem(item)
    setForm({ name: item.name, price: String(item.price), category: item.category, newCat: '', imageUrl: item.image_url ?? '' })
    setImageFile(null)
    setImagePreview(item.image_url ?? '')
    setFormOpts((item.options ?? []).map(o => ({ ...o, prices: o.prices ?? {}, multi: !!o.multi, optional: o.optional ?? !!o.multi, newChoice: '', newPrice: '' })))
    setShowOpts((item.options ?? []).length > 0)
    setShowEditor(true)
  }

  function handleImagePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setImageFile(file)
    setImagePreview(URL.createObjectURL(file))
  }

  function removeImage() {
    setImageFile(null)
    setImagePreview('')
    setForm(f => ({ ...f, imageUrl: '' }))
  }

  function openPrice(item: MenuItem) {
    setPriceItem(item)
    setPriceVal(String(item.price))
  }

  async function savePrice() {
    if (!priceItem) return
    const price = parseInt(priceVal)
    if (!price || price <= 0) { onToast('Harga harus lebih dari 0'); return }
    if (price !== priceItem.price) {
      const { error } = await supabase.from('menu_items').update({ price }).eq('id', priceItem.id)
      if (error) { onToast('Gagal menyimpan'); return }
      setItems(prev => prev.map(i => i.id === priceItem.id ? { ...i, price } : i))
      onToast(`Harga ${priceItem.name} jadi ${rp(price)}`)
    }
    setPriceItem(null)
  }

  async function doDeleteItem() {
    if (!deleteId) return
    await supabase.from('menu_items').delete().eq('id', deleteId)
    setItems(prev => prev.filter(i => i.id !== deleteId))
    setDeleteId(null)
    setShowEditor(false)
    onToast('Menu dihapus')
  }

  function addOptGroup() {
    setFormOpts(prev => [...prev, { name: '', choices: [], prices: {}, multi: false, optional: false, newChoice: '', newPrice: '' }])
  }

  function updateGroupName(idx: number, name: string) {
    setFormOpts(prev => prev.map((g, i) => i === idx ? { ...g, name } : g))
  }

  function updateGroup(idx: number, patch: Partial<FormOpt>) {
    setFormOpts(prev => prev.map((g, i) => i === idx ? { ...g, ...patch } : g))
  }

  function addChoice(idx: number) {
    const g = formOpts[idx]
    const val = g?.newChoice.trim()
    if (!val || g.choices.includes(val)) return
    const price = parseInt(g.newPrice) || 0
    updateGroup(idx, { choices: [...g.choices, val], prices: price > 0 ? { ...g.prices, [val]: price } : g.prices, newChoice: '', newPrice: '' })
  }

  function removeChoice(gIdx: number, cIdx: number) {
    setFormOpts(prev => prev.map((g, i) => i === gIdx ? { ...g, choices: g.choices.filter((_, j) => j !== cIdx) } : g))
  }

  function removeGroup(idx: number) {
    setFormOpts(prev => prev.filter((_, i) => i !== idx))
  }

  async function saveItem() {
    const name = form.name.trim()
    const price = parseInt(form.price)
    const cat = form.category === '__new__' ? form.newCat.trim() : form.category
    if (!name) { onToast('Nama wajib diisi'); return }
    if (!price || price <= 0) { onToast('Harga harus lebih dari 0'); return }
    if (!cat) { onToast('Kategori wajib diisi'); return }

    const options: MenuOption[] = formOpts
      .filter(g => g.name.trim() && g.choices.length > 0)
      .map(g => {
        const prices = Object.fromEntries(g.choices.filter(c => g.prices[c] > 0).map(c => [c, g.prices[c]]))
        return { name: g.name.trim(), choices: g.choices, ...(Object.keys(prices).length && { prices }), multi: g.multi, optional: g.optional }
      })

    setSaving(true)

    let finalImageUrl: string | null = form.imageUrl || null
    if (imageFile) {
      const ext = imageFile.name.split('.').pop() ?? 'jpg'
      const path = `public/${crypto.randomUUID()}.${ext}`
      const { error: upErr } = await supabase.storage
        .from('menu-images')
        .upload(path, imageFile, { contentType: imageFile.type })
      if (upErr) {
        onToast('Gagal upload foto')
        setSaving(false)
        return
      }
      finalImageUrl = supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl
    }

    if (editorItem === 'new' || editorItem === null) {
      const { error } = await supabase.from('menu_items').insert({ name, price, category: cat, available: true, options, image_url: finalImageUrl })
      if (error) { onToast('Gagal menyimpan'); setSaving(false); return }
      onToast('Menu ditambahkan!')
    } else {
      const { error } = await supabase.from('menu_items').update({ name, price, category: cat, options, image_url: finalImageUrl }).eq('id', editorItem.id)
      if (error) { onToast('Gagal menyimpan'); setSaving(false); return }
      onToast('Menu diperbarui!')
    }
    await fetchItems()
    setShowEditor(false)
    setSaving(false)
  }

  // Semua: dikelompokkan per kategori (Makanan, Tambahan, Cemilan, Minuman, …)
  const sections = (activeCat === 'Semua' ? categories : [activeCat])
    .map(cat => ({ cat, list: items.filter(i => i.category === cat) }))
    .filter(sec => sec.list.length > 0)

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="bg-white border-b border-[var(--color-border)] px-4 py-3 flex items-center gap-3 flex-shrink-0">
        <span className="flex-1 text-[length:calc(14px*var(--fs))] text-[var(--color-muted)]">Tekan menu untuk ubah harga.</span>
        <button onClick={openNew} className="px-4 py-2.5 text-[length:calc(14px*var(--fs))] font-bold bg-[var(--color-primary)] text-[var(--color-on-primary)] rounded-xl hover:bg-[var(--color-primary-mid)] transition-colors whitespace-nowrap">
          + Menu baru
        </button>
      </div>

      <div className="bg-white border-b border-[var(--color-border)] px-3 py-2 flex-shrink-0">
        <div className="flex gap-2 overflow-x-auto scrollbar-hide">
          {['Semua', ...categories].map(c => (
            <button key={c} onClick={() => setActiveCat(c)}
              className={`px-4 py-2 rounded-full text-[length:calc(14px*var(--fs))] font-bold whitespace-nowrap flex-shrink-0 border-[1.5px] transition-all
                ${activeCat === c ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-on-primary)]' : 'bg-white border-[var(--color-border)] text-[var(--color-muted)]'}`}>
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
        {sections.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 gap-2 text-[var(--color-muted)]">
            <span className="text-4xl">🍽️</span>
            <span className="text-[length:calc(16px*var(--fs))] font-bold text-[var(--color-text)]">Belum ada menu</span>
            <span className="text-[length:calc(14px*var(--fs))]">Tekan &quot;+ Menu baru&quot; untuk mulai</span>
          </div>
        )}
        {sections.map(({ cat, list }) => (
          <section key={cat} className="flex flex-col gap-2 mb-3 last:mb-0">
            {activeCat === 'Semua' && (
              <h3 className="flex items-baseline gap-2 px-0.5 mt-1 text-[length:calc(16px*var(--fs))] font-extrabold">
                {cat}
                <span className="text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-muted)]">{list.length} menu</span>
              </h3>
            )}
            {list.map(item => (
              <button key={item.id} onClick={() => openPrice(item)}
                className="w-full text-left bg-white border-[1.5px] border-[var(--color-border)] rounded-xl px-4 py-3 flex items-center gap-3 hover:border-[var(--color-primary)] active:scale-[0.99] transition-all">
                {item.image_url ? (
                  <img src={item.image_url} alt="" className="w-12 h-12 rounded-lg object-cover flex-shrink-0 border border-[var(--color-border)]" />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-[var(--color-surface2)] border border-[var(--color-border)] flex items-center justify-center text-[length:calc(18px*var(--fs))] flex-shrink-0">🍽️</div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-[length:calc(16px*var(--fs))] font-bold">{item.name}</div>
                  <div className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">
                    {(item.options ?? []).length > 0 && `Pilihan: ${(item.options ?? []).map(o => o.name).join(', ')}`}
                    {!item.available && <span className="font-bold text-[var(--color-danger-text)]">{(item.options ?? []).length > 0 ? ' · ' : ''}Habis</span>}
                  </div>
                </div>
                <div className="flex-shrink-0 whitespace-nowrap text-[length:calc(17px*var(--fs))] font-extrabold tabular-nums">{rp(item.price)}</div>
                <span className="text-[length:calc(18px*var(--fs))] text-[var(--color-muted)]">›</span>
              </button>
            ))}
          </section>
        ))}
      </div>

      {priceItem && (
        <Modal onClose={() => setPriceItem(null)}>
          <h2 className="text-[length:calc(18px*var(--fs))] font-extrabold mb-1">🍽️ {priceItem.name}</h2>
          <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] mb-4">Harga sekarang <b className="text-[var(--color-text)]">{rp(priceItem.price)}</b></p>
          <label className="block text-[length:calc(14px*var(--fs))] font-bold mb-1.5">Harga jual baru</label>
          <div className="flex items-center gap-2 px-4 py-3 mb-4 rounded-xl border-2 border-[var(--color-primary)] bg-[var(--color-surface2)]">
            <span className="text-[length:calc(20px*var(--fs))] font-bold text-[var(--color-muted)]">Rp</span>
            <input autoFocus inputMode="numeric" value={priceVal}
              onFocus={e => e.target.select()}
              onChange={e => setPriceVal(e.target.value.replace(/\D/g, ''))}
              onKeyDown={e => e.key === 'Enter' && savePrice()}
              className="flex-1 min-w-0 bg-transparent outline-none text-[length:calc(24px*var(--fs))] font-extrabold tabular-nums text-[var(--color-text)]" />
          </div>
          <button onClick={savePrice} disabled={!parseInt(priceVal)}
            className="w-full py-3.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(16px*var(--fs))] font-extrabold mb-2 disabled:opacity-40">
            {parseInt(priceVal) === priceItem.price ? 'Tutup' : '💾 Simpan harga'}
          </button>
          <button onClick={() => { openEdit(priceItem); setPriceItem(null) }}
            className="w-full py-2 text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-muted)] underline underline-offset-2">
            Ubah detail lainnya (nama, foto, kategori, pilihan…)
          </button>
        </Modal>
      )}

      {showEditor && (
        <Modal onClose={() => setShowEditor(false)}>
          <h2 className="text-[length:calc(16px*var(--fs))] font-extrabold text-center mb-4">
            {editorItem === 'new' ? '➕ Menu Baru' : '✏️ Ubah Menu'}
          </h2>
          <div className="mb-3">
            <label className="block text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-muted)] mb-1">Nama menu *</label>
            <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="cth: Ayam Goreng"
              className="w-full px-3 py-2.5 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(15px*var(--fs))] outline-none focus:border-[var(--color-primary)]" />
          </div>
          <div className="mb-3">
            <label className="block text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-muted)] mb-1">Harga jual *</label>
            <input type="number" inputMode="numeric" value={form.price} onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
              placeholder="cth: 15000"
              className="w-full px-3 py-2.5 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(15px*var(--fs))] outline-none focus:border-[var(--color-primary)]" />
          </div>
          <div className="mb-3">
            <label className="block text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-muted)] mb-1">Kategori</label>
            <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
              className="w-full px-3 py-2.5 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(15px*var(--fs))] outline-none focus:border-[var(--color-primary)] bg-white cursor-pointer">
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
              <option value="__new__">+ Kategori baru...</option>
            </select>
          </div>
          {form.category === '__new__' && (
            <div className="mb-3">
              <label className="block text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-muted)] mb-1">Nama kategori baru</label>
              <input value={form.newCat} onChange={e => setForm(f => ({ ...f, newCat: e.target.value }))}
                placeholder="cth: Dessert"
                className="w-full px-3 py-2.5 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(15px*var(--fs))] outline-none focus:border-[var(--color-primary)]" />
            </div>
          )}

          {/* Foto menu */}
          <div className="mb-3">
            <label className="block text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-muted)] mb-1">Foto (boleh kosong)</label>
            {imagePreview ? (
              <div className="relative">
                <img src={imagePreview} alt="" className="w-full h-32 object-cover rounded-xl border border-[var(--color-border)]" />
                <button
                  type="button"
                  onClick={removeImage}
                  className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/50 text-white text-[length:calc(11px*var(--fs))] flex items-center justify-center hover:bg-black/70 transition-colors"
                >
                  ✕
                </button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center w-full h-24 border-[1.5px] border-dashed border-[var(--color-border)] rounded-xl cursor-pointer hover:border-[var(--color-primary)] transition-colors bg-[var(--color-surface2)]">
                <span className="text-2xl mb-1">📷</span>
                <span className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] font-medium">Klik untuk pilih foto</span>
                <input type="file" accept="image/*" className="hidden" onChange={handleImagePick} />
              </label>
            )}
          </div>

          {/* Pilihan / Varian */}
          {!showOpts ? (
            <button onClick={() => setShowOpts(true)}
              className="w-full mb-4 py-2.5 rounded-xl border-[1.5px] border-dashed border-[var(--color-border)] text-[length:calc(14px*var(--fs))] font-semibold text-[var(--color-muted)]">
              + Pilihan / varian (cth: level pedas, topping)
            </button>
          ) : (
          <div className="mb-4">
            <div className="flex items-center justify-between mb-2">
              <label className="text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-muted)]">Pilihan / varian</label>
              <button onClick={addOptGroup} className="text-[length:calc(11px*var(--fs))] font-bold text-[var(--color-primary)] hover:underline">
                + Tambah Pilihan
              </button>
            </div>
            {formOpts.length === 0 && (
              <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] italic">cth: Potongan → Paha, Dada</p>
            )}
            {formOpts.map((group, gi) => (
              <div key={gi} className="mb-2 p-2.5 bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-lg">
                <div className="flex items-center gap-2 mb-2">
                  <input
                    value={group.name}
                    onChange={e => updateGroupName(gi, e.target.value)}
                    placeholder="Nama pilihan (cth: Potongan)"
                    className="flex-1 px-2.5 py-1.5 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(12px*var(--fs))] outline-none focus:border-[var(--color-primary)] bg-white"
                  />
                  <button onClick={() => removeGroup(gi)} className="text-[var(--color-danger-text)] text-[length:calc(13px*var(--fs))] px-1.5 hover:opacity-70">✕</button>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 mb-2 text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={group.optional} onChange={e => updateGroup(gi, { optional: e.target.checked })} />
                    Tidak wajib
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={group.multi} onChange={e => updateGroup(gi, { multi: e.target.checked })} />
                    Boleh pilih lebih dari 1
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {group.choices.map((c, ci) => (
                    <span key={ci} className="flex items-center gap-1 px-2 py-0.5 bg-[var(--color-primary-light)] text-[var(--color-primary)] text-[length:calc(11px*var(--fs))] font-semibold rounded-full border border-[var(--color-primary)]/20">
                      {c}{group.prices[c] > 0 && ` +${group.prices[c].toLocaleString('id-ID')}`}
                      <button onClick={() => removeChoice(gi, ci)} className="opacity-60 hover:opacity-100 text-[length:calc(10px*var(--fs))] leading-none">✕</button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input
                    value={group.newChoice}
                    onChange={e => updateGroup(gi, { newChoice: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addChoice(gi) } }}
                    placeholder="Tambah pilihan..."
                    className="flex-1 min-w-0 px-2.5 py-1.5 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(12px*var(--fs))] outline-none focus:border-[var(--color-primary)] bg-white"
                  />
                  <input
                    value={group.newPrice}
                    onChange={e => updateGroup(gi, { newPrice: e.target.value.replace(/\D/g, '') })}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addChoice(gi) } }}
                    inputMode="numeric"
                    placeholder="+ Harga"
                    className="w-[calc(80px*var(--fs))] px-2.5 py-1.5 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(12px*var(--fs))] outline-none focus:border-[var(--color-primary)] bg-white"
                  />
                  <button onClick={() => addChoice(gi)} className="px-2.5 py-1.5 text-[length:calc(12px*var(--fs))] font-bold bg-[var(--color-primary)] text-[var(--color-on-primary)] rounded-lg hover:bg-[var(--color-primary-mid)] transition-colors">
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
          )}

          <button onClick={saveItem} disabled={saving}
            className="w-full py-3.5 rounded-xl text-[length:calc(16px*var(--fs))] font-extrabold bg-[var(--color-primary)] text-[var(--color-on-primary)] mb-2 disabled:opacity-50 hover:bg-[var(--color-primary-mid)] transition-colors">
            {saving ? 'Menyimpan...' : '💾 Simpan'}
          </button>
          <button onClick={() => setShowEditor(false)}
            className="w-full py-3 rounded-xl text-[length:calc(15px*var(--fs))] font-bold bg-[var(--color-surface2)] border border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors">
            Batal
          </button>
          {editorItem && editorItem !== 'new' && (
            <button onClick={() => setDeleteId(editorItem.id)}
              className="w-full mt-4 py-3 rounded-xl border-[1.5px] border-[var(--color-danger)] text-[length:calc(14px*var(--fs))] font-bold text-[var(--color-danger-text)]">
              🗑️ Hapus menu ini
            </button>
          )}
        </Modal>
      )}

      {deleteId && (
        <ConfirmModal
          title="Hapus Menu?"
          message={`"${items.find(i => i.id === deleteId)?.name}" akan dihapus dan tidak bisa dikembalikan. Kalau hanya sedang tidak dijual, tandai Habis di Stok Menu saja.`}
          confirmLabel="Ya, Hapus"
          danger
          onConfirm={doDeleteItem}
          onCancel={() => setDeleteId(null)}
        />
      )}
    </div>
  )
}
