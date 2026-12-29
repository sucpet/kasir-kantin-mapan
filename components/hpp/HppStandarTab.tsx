'use client'
import { useState } from 'react'
import { HppParams, Ingredient, Serve, DEFAULT_PARAMS, OVERHEAD_LABEL, unitCost, sugarCost, overheadItems, overheadCost, menuRow } from '@/lib/hpp'
import type { HppData } from './HppPanel'
import IngredientEditor from './IngredientEditor'
import PriceUpdater from './PriceUpdater'
import { inputCls, primaryBtn, secondaryBtn, rpr, pct, marginTone, num, fmtQty } from './ui'

type NumKey = 'coffee_g' | 'sugar_g' | 'cold_markup' | 'tier1_below' | 'tier2_upto' | 'app_fee'
type Form = Record<NumKey | 't1' | 't2' | 't3', string> & { sugar_id: string }

const toForm = (p: HppParams): Form => ({
  coffee_g: String(p.coffee_g), sugar_g: String(p.sugar_g), cold_markup: String(p.cold_markup),
  tier1_below: String(p.tier1_below), tier2_upto: String(p.tier2_upto), app_fee: String(p.app_fee),
  t1: String(p.tier_prices[0]), t2: String(p.tier_prices[1]), t3: String(p.tier_prices[2]),
  sugar_id: p.sugar_id ?? '',
})

const rp2 = (n: number) => `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`

export default function HppStandarTab(data: HppData) {
  const { params, ingredients, ingById, menus, recipe, saveParams, onToast } = data
  const [form, setForm] = useState<Form>(toForm(params))
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<Ingredient | null>(null)
  const [pricing, setPricing] = useState<Ingredient | null>(null)

  const keys: (keyof Form)[] = ['coffee_g', 'sugar_g', 'cold_markup', 'tier1_below', 'tier2_upto', 'app_fee', 't1', 't2', 't3']
  const invalid = keys.some(k => num(form[k]) === null)
  const draft: HppParams = invalid ? params : {
    coffee_g: num(form.coffee_g)!, sugar_g: num(form.sugar_g)!, sugar_id: form.sugar_id || null,
    cold_markup: num(form.cold_markup)!, tier1_below: num(form.tier1_below)!, tier2_upto: num(form.tier2_upto)!,
    tier_prices: [num(form.t1)!, num(form.t2)!, num(form.t3)!], app_fee: num(form.app_fee)!,
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(params)

  const avgMargin = (p: HppParams, s: Serve) => {
    const ms = menus.map(m => menuRow(m, s, { ingredients, ingById, recipe, params: p })?.margin).filter((m): m is number => m !== null && m !== undefined)
    return ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : null
  }

  async function save() {
    setSaving(true)
    if (await saveParams(draft)) onToast('Standar disimpan — HPP semua menu diperbarui')
    setSaving(false)
  }

  const field = (k: keyof Form, label: string, unit: string) => (
    <div className="flex items-center gap-2 mb-2">
      <label className="flex-1 text-[length:calc(12px*var(--fs))]">{label}</label>
      <input inputMode="decimal" value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))}
        className={`${inputCls} !w-24 !py-1 text-right ${num(form[k]) === null ? '!border-[var(--color-danger)]' : ''}`} />
      <span className="w-[calc(64px*var(--fs))] text-[length:calc(10px*var(--fs))] text-[var(--color-muted)]">{unit}</span>
    </div>
  )
  const card = 'bg-white border border-[var(--color-border)] rounded-xl p-3'
  const title = 'text-[length:calc(16px*var(--fs))] font-extrabold mb-2'
  const components = ingredients.filter(i => i.overhead)

  return (
    <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <div className={card}>
          <div className={title}>A. Takaran & bahan tambahan</div>
          {field('coffee_g', 'Takaran kopi bubuk', 'gr / cup')}
          {field('sugar_g', 'Takaran gula', 'gr / cup')}
          <div className="flex items-center gap-2 mb-2">
            <label className="flex-1 text-[length:calc(12px*var(--fs))]">Bahan gula</label>
            <select value={form.sugar_id} onChange={e => setForm(f => ({ ...f, sugar_id: e.target.value }))}
              className={`${inputCls} !w-[calc(150px*var(--fs))] !py-1 bg-white`}>
              <option value="">— Belum dipilih</option>
              {ingredients.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </div>
          <div className="flex justify-between text-[length:calc(12px*var(--fs))] border-t border-[var(--color-border)] pt-2 tabular-nums">
            <span className="text-[var(--color-muted)]">Biaya gula / cup</span>
            <b>{rp2(sugarCost(ingById, draft))}</b>
          </div>
        </div>

        <div className={card}>
          <div className={title}>D. Harga jual otomatis (tier sachet)</div>
          <div className="flex items-center gap-1.5 mb-2 text-[length:calc(12px*var(--fs))]">
            <span className="flex-1">Modal bahan &lt;</span>
            <input inputMode="numeric" value={form.tier1_below} onChange={e => setForm(f => ({ ...f, tier1_below: e.target.value }))} className={`${inputCls} !w-20 !py-1 text-right`} />
            <span>→</span>
            <input inputMode="numeric" value={form.t1} onChange={e => setForm(f => ({ ...f, t1: e.target.value }))} className={`${inputCls} !w-20 !py-1 text-right`} />
          </div>
          <div className="flex items-center gap-1.5 mb-2 text-[length:calc(12px*var(--fs))]">
            <span className="flex-1">Modal bahan ≤</span>
            <input inputMode="numeric" value={form.tier2_upto} onChange={e => setForm(f => ({ ...f, tier2_upto: e.target.value }))} className={`${inputCls} !w-20 !py-1 text-right`} />
            <span>→</span>
            <input inputMode="numeric" value={form.t2} onChange={e => setForm(f => ({ ...f, t2: e.target.value }))} className={`${inputCls} !w-20 !py-1 text-right`} />
          </div>
          <div className="flex items-center gap-1.5 mb-2 text-[length:calc(12px*var(--fs))]">
            <span className="flex-1">Di atasnya</span>
            <span>→</span>
            <input inputMode="numeric" value={form.t3} onChange={e => setForm(f => ({ ...f, t3: e.target.value }))} className={`${inputCls} !w-20 !py-1 text-right`} />
          </div>
          {field('cold_markup', 'Harga dingin = panas +', 'Rp')}
          {field('app_fee', 'Biaya layanan belanja online', 'Rp / transaksi')}
          <p className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)]">Tier dipakai menu yang centang “Harga otomatis”. Harga dingin yang dikosongkan = panas + selisih.</p>
        </div>
      </div>

      <div className={card}>
        <div className={title}>B. Gelas, air, es & sedotan</div>
        <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] mb-2.5">
          Barang ini otomatis dihitung 1 per gelas. Tekan <b className="text-[var(--color-text)]">Ubah harga</b> kalau harganya berubah.
        </p>
        {components.length === 0 && <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">Belum ada. Di Harga Bahan, buka detail bahan (gelas, air, es, sedotan) lalu pilih “Dipakai tiap gelas? → Ya”.</p>}
        {components.map(i => (
          <div key={i.id} className="flex items-center gap-3 mb-2 px-3 py-2.5 rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)]">
            <div className="flex-1 min-w-0">
              <div className="text-[length:calc(15px*var(--fs))] font-bold">{i.name}</div>
              <div className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] tabular-nums">
                {rpr(i.pack_price)} isi {fmtQty(i.pack_qty)} {i.unit} · <b className="text-[var(--color-text)]">{rp2(unitCost(i))}</b> per gelas · {OVERHEAD_LABEL[i.overhead!].toLowerCase()}
              </div>
            </div>
            <button onClick={() => setPricing(i)}
              className="flex-shrink-0 px-4 py-2.5 rounded-xl border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] text-[length:calc(14px*var(--fs))] font-bold whitespace-nowrap">
              ✏️ Ubah harga
            </button>
          </div>
        ))}
      </div>

      <div className={card}>
        <div className={title}>C. Ringkasan overhead per cup</div>
        {(['hot', 'cold'] as Serve[]).map(s => (
          <div key={s} className="flex items-start justify-between gap-2 py-1 text-[length:calc(12px*var(--fs))] tabular-nums">
            <div>
              <b>{s === 'hot' ? 'OH-HOT · Panas' : 'OH-COLD · Dingin'}</b>
              <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">{overheadItems(ingredients, s).map(i => i.name).join(' + ') || '—'}</div>
            </div>
            <b className="text-[length:calc(14px*var(--fs))]">{rp2(overheadCost(ingredients, s))}</b>
          </div>
        ))}
        <div className="border-t border-[var(--color-border)] mt-2 pt-2 text-[length:calc(12px*var(--fs))] tabular-nums">
          {(['hot', 'cold'] as Serve[]).map(s => {
            const now = avgMargin(params, s), next = avgMargin(draft, s)
            return (
              <div key={s} className="flex justify-between py-0.5">
                <span className="text-[var(--color-muted)]">Rata-rata margin {s === 'hot' ? 'panas' : 'dingin'}</span>
                <span><b className={marginTone(next)}>{pct(next)}</b>{dirty && now !== next && <span className="text-[var(--color-muted)]"> (dari {pct(now)})</span>}</span>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <button onClick={save} disabled={saving || invalid || !dirty} className={primaryBtn}>
          {saving ? 'Menyimpan...' : dirty ? '💾 Simpan & perbarui semua HPP' : '✓ Tersimpan'}
        </button>
        <button onClick={() => setForm(toForm(params))} disabled={!dirty} className={`${secondaryBtn} disabled:opacity-40`}>Batalkan perubahan</button>
        <button onClick={() => setForm(toForm({ ...DEFAULT_PARAMS, sugar_id: form.sugar_id || null }))} className={secondaryBtn}>Isi nilai standar</button>
      </div>

      {pricing && <PriceUpdater {...data} ingredient={pricing} onClose={() => setPricing(null)} onMore={() => { setEditing(pricing); setPricing(null) }} />}
      {editing && <IngredientEditor {...data} ingredient={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
