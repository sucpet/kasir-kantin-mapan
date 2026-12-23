'use client'
import { useState } from 'react'
import { HppParams, DEFAULT_PARAMS, Serve, sugarCost, overheadHot, overheadCold, rowFor } from '@/lib/hpp'
import type { HppData } from './HppPanel'
import { inputCls, primaryBtn, secondaryBtn, rpr, pct, marginTone, num } from './ui'

type Key = keyof HppParams

const GROUPS: { title: string; fields: { key: Key; label: string; unit: string }[] }[] = [
  { title: '⚖️ Takaran & bahan', fields: [
    { key: 'coffee_g', label: 'Kopi bubuk', unit: 'gr/cup' },
    { key: 'sugar_g', label: 'Gula pasir', unit: 'gr/cup' },
    { key: 'sugar_price_kg', label: 'Harga gula', unit: 'Rp/kg' },
  ] },
  { title: '☕ Penyajian panas', fields: [
    { key: 'hot_cup', label: 'Gelas Aqua', unit: 'Rp/pcs' },
    { key: 'water', label: 'Air galon (panas & dingin)', unit: 'Rp/cup' },
  ] },
  { title: '🧊 Penyajian dingin (16oz)', fields: [
    { key: 'cold_cup', label: 'Gelas plastik 16oz', unit: 'Rp/pcs' },
    { key: 'ice', label: 'Es batu kristal', unit: 'Rp/cup' },
    { key: 'straw', label: 'Sedotan steril', unit: 'Rp/pcs' },
  ] },
  { title: '🛒 Belanja online', fields: [
    { key: 'app_fee', label: 'Biaya layanan aplikasi', unit: 'Rp/transaksi' },
  ] },
]

const toForm = (p: HppParams) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])) as Record<Key, string>

export default function HppBiayaTab({ params, products, saveParams, onToast }: HppData) {
  const [form, setForm] = useState(toForm(params))
  const [saving, setSaving] = useState(false)

  const draft = Object.fromEntries((Object.keys(params) as Key[]).map(k => [k, num(form[k]) ?? params[k]])) as unknown as HppParams
  const invalid = (Object.keys(params) as Key[]).some(k => num(form[k]) === null)
  const dirty = (Object.keys(params) as Key[]).some(k => draft[k] !== params[k])

  const avgMargin = (p: HppParams, serve: Serve) => {
    const ms = products.map(x => rowFor(x, p, serve).margin).filter((m): m is number => m !== null)
    return ms.length ? ms.reduce((s, m) => s + m, 0) / ms.length : null
  }

  async function save() {
    setSaving(true)
    if (await saveParams(draft)) onToast('Biaya dasar disimpan — HPP semua menu diperbarui')
    setSaving(false)
  }

  return (
    <div className="flex-1 overflow-y-auto p-3">
      <div className="grid sm:grid-cols-2 gap-3">
        {GROUPS.map(g => (
          <div key={g.title} className="bg-white border border-[var(--color-border)] rounded-xl p-3">
            <div className="text-[length:calc(13px*var(--fs))] font-extrabold mb-2">{g.title}</div>
            {g.fields.map(f => (
              <div key={f.key} className="flex items-center gap-2 mb-2">
                <label className="flex-1 text-[length:calc(12px*var(--fs))]">{f.label}</label>
                <input inputMode="decimal" value={form[f.key]} onChange={e => setForm(s => ({ ...s, [f.key]: e.target.value }))}
                  className={`${inputCls} !w-28 text-right ${num(form[f.key]) === null ? '!border-[var(--color-danger)]' : ''}`} />
                <span className="w-[calc(84px*var(--fs))] text-[length:calc(10px*var(--fs))] text-[var(--color-muted)]">{f.unit}</span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="bg-white border border-[var(--color-border)] rounded-xl p-3 mt-3 text-[length:calc(12px*var(--fs))] tabular-nums">
        <div className="text-[length:calc(13px*var(--fs))] font-extrabold mb-2">📐 Hasil per cup</div>
        {[
          { label: 'Gula / cup (kopi bubuk)', now: sugarCost(params), next: sugarCost(draft) },
          { label: 'Overhead panas', now: overheadHot(params), next: overheadHot(draft) },
          { label: 'Overhead dingin', now: overheadCold(params), next: overheadCold(draft) },
        ].map(r => (
          <div key={r.label} className="flex justify-between py-0.5">
            <span className="text-[var(--color-muted)]">{r.label}</span>
            <span><b>Rp {r.next.toLocaleString('id-ID', { maximumFractionDigits: 2 })}</b>
              {dirty && r.now !== r.next && <span className="text-[var(--color-muted)]"> (dari {rpr(r.now)})</span>}</span>
          </div>
        ))}
        <div className="border-t border-[var(--color-border)] mt-2 pt-2">
          {(['hot', 'cold'] as Serve[]).map(s => {
            const now = avgMargin(params, s), next = avgMargin(draft, s)
            return (
              <div key={s} className="flex justify-between py-0.5">
                <span className="text-[var(--color-muted)]">Rata-rata margin {s === 'hot' ? 'panas' : 'dingin'} ({products.length} produk)</span>
                <span><b className={marginTone(next)}>{pct(next)}</b>
                  {dirty && now !== next && <span className="text-[var(--color-muted)]"> (dari {pct(now)})</span>}</span>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 mt-3">
        <button onClick={save} disabled={saving || invalid || !dirty} className={primaryBtn}>
          {saving ? 'Menyimpan...' : dirty ? '💾 Simpan & perbarui semua HPP' : '✓ Tersimpan'}
        </button>
        <button onClick={() => setForm(toForm(params))} disabled={!dirty} className={`${secondaryBtn} disabled:opacity-40`}>Batalkan perubahan</button>
        <button onClick={() => setForm(toForm(DEFAULT_PARAMS))} className={secondaryBtn}>Isi nilai standar</button>
      </div>
    </div>
  )
}
