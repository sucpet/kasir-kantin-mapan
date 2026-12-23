'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { HppProduct, Voucher, CartLine, simulate, fillSuggestions, servingsPerPack, hpp } from '@/lib/hpp'
import type { HppData } from './HppPanel'
import { inputCls, labelCls, MovingBadge, rpr, pct, num } from './ui'

type Kind = Voucher['kind']
interface SimState { lines: CartLine[]; kind: Kind; min: string; amount: string; pct: string; cap: string; fee: string }

const STORE = 'hpp_sim'
const newKey = () => Math.random().toString(36).slice(2, 10)

export default function HppBelanjaTab({ products, params, patchProduct, onToast }: HppData) {
  const [s, setS] = useState<SimState>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null')
      if (saved?.lines) return saved
    } catch {}
    return { lines: [], kind: 'nominal', min: '50000', amount: '20000', pct: '100', cap: '30000', fee: String(params.app_fee) }
  })
  const [pick, setPick] = useState('')
  const [custom, setCustom] = useState({ name: '', price: '' })

  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(s)) }, [s])

  const voucher: Voucher =
    s.kind === 'nominal' ? { kind: 'nominal', min: num(s.min) ?? 0, amount: num(s.amount) ?? 0 }
    : s.kind === 'persen' ? { kind: 'persen', min: num(s.min) ?? 0, pct: num(s.pct) ?? 0, cap: num(s.cap) ?? 0 }
    : { kind: 'none' }
  const sim = simulate(s.lines, voucher, num(s.fee) ?? 0)
  const byId = new Map(products.map(p => [p.id, p]))
  const suggestions = fillSuggestions(products, sim.gap)

  const update = (patch: Partial<SimState>) => setS(x => ({ ...x, ...patch }))
  const setLine = (key: string, patch: Partial<CartLine>) => update({ lines: s.lines.map(l => l.key === key ? { ...l, ...patch } : l) })

  function addProduct(p: HppProduct) {
    const existing = s.lines.find(l => l.productId === p.id)
    if (existing) setLine(existing.key, { qty: existing.qty + 1 })
    else update({ lines: [...s.lines, { key: newKey(), name: p.name, price: p.pack_price, qty: 1, productId: p.id }] })
  }

  function addCustom() {
    const price = num(custom.price)
    if (!custom.name.trim() || price === null) return
    update({ lines: [...s.lines, { key: newKey(), name: custom.name.trim(), price, qty: 1, productId: null }] })
    setCustom({ name: '', price: '' })
  }

  // Estimasi laba jika semua isi kemasan terjual panas, dengan harga bersih setelah voucher
  function estProfit(productId: string | null, netPerUnit: number, qty: number): number | null {
    const p = productId ? byId.get(productId) : undefined
    if (!p?.sell_hot) return null
    const cost = hpp({ ...p, pack_price: netPerUnit }, params, 'hot')
    return cost === null ? null : servingsPerPack(p, params) * qty * (p.sell_hot - cost)
  }

  async function saveNetPrice(productId: string, net: number, name: string) {
    const price = Math.round(net)
    if (!await patchProduct(productId, { pack_price: price })) return
    await supabase.from('hpp_price_history').insert({ product_id: productId, price, note: 'Harga bersih setelah voucher (simulator)' })
    onToast(`${name}: harga grosir → ${rpr(price)}`)
  }

  const profits = sim.lines.map(l => estProfit(l.productId, l.netPerUnit, l.qty))
  const totalProfit = profits.reduce<number>((a, b) => a + (b ?? 0), 0)
  const sorted = [...products].sort((a, b) => (a.moving === 'fast' ? 0 : a.moving ? 2 : 1) - (b.moving === 'fast' ? 0 : b.moving ? 2 : 1) || a.name.localeCompare(b.name))

  let advice = ''
  if (sim.target !== null && sim.total > 0) {
    if (sim.gap > 0) advice = `Kurang ${rpr(sim.gap)} untuk ${s.kind === 'nominal' ? 'syarat minimal belanja' : 'mencapai plafon voucher'}.`
    else if (sim.gap === 0) advice = '✓ Pas di titik optimal voucher.'
    else advice = s.kind === 'nominal'
      ? `Lewat ${rpr(-sim.gap)} dari syarat minimal — diskon efektif turun jadi ${pct(sim.effectivePct)}.`
      : `Lewat ${rpr(-sim.gap)} dari titik plafon — tambahan belanja tidak dapat potongan lagi.`
  }

  return (
    <div className="flex-1 overflow-y-auto p-3">
      {/* Voucher */}
      <div className="bg-white border border-[var(--color-border)] rounded-xl p-3 mb-3">
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="text-[length:calc(13px*var(--fs))] font-extrabold mr-1">🎟️ Voucher</span>
          {([['nominal', 'Nominal tetap'], ['persen', 'Persen + plafon'], ['none', 'Tanpa voucher']] as [Kind, string][]).map(([k, label]) => (
            <button key={k} onClick={() => update({ kind: k })}
              className={`px-3 py-1 rounded-full text-[length:calc(11px*var(--fs))] font-bold border-[1.5px] ${s.kind === k ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-white' : 'border-[var(--color-border)] text-[var(--color-muted)]'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {s.kind !== 'none' && <div><label className={labelCls}>Min. belanja</label><input inputMode="numeric" value={s.min} onChange={e => update({ min: e.target.value })} className={inputCls} /></div>}
          {s.kind === 'nominal' && <div><label className={labelCls}>Potongan</label><input inputMode="numeric" value={s.amount} onChange={e => update({ amount: e.target.value })} className={inputCls} /></div>}
          {s.kind === 'persen' && <>
            <div><label className={labelCls}>Diskon %</label><input inputMode="decimal" value={s.pct} onChange={e => update({ pct: e.target.value })} className={inputCls} /></div>
            <div><label className={labelCls}>Plafon (0 = tanpa)</label><input inputMode="numeric" value={s.cap} onChange={e => update({ cap: e.target.value })} className={inputCls} /></div>
          </>}
          <div><label className={labelCls}>Biaya layanan</label><input inputMode="numeric" value={s.fee} onChange={e => update({ fee: e.target.value })} className={inputCls} /></div>
        </div>
        {sim.target !== null && (
          <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mt-2">
            Target belanja optimal: <b className="text-[var(--color-text)]">{rpr(sim.target)}</b>
            {s.kind === 'nominal' ? ' (sedekat mungkin di atas syarat minimal)' : ' (Plafon ÷ % diskon)'}
          </p>
        )}
      </div>

      {/* Tambah item */}
      <div className="bg-white border border-[var(--color-border)] rounded-xl p-3 mb-3">
        <div className="text-[length:calc(13px*var(--fs))] font-extrabold mb-2">🧺 Daftar belanja</div>
        <div className="flex gap-1.5 mb-2">
          <select value={pick} onChange={e => setPick(e.target.value)} className={`${inputCls} bg-white`}>
            <option value="">Pilih produk…</option>
            {sorted.map(p => <option key={p.id} value={p.id}>{p.moving === 'fast' ? '⚡ ' : p.moving === 'slow' ? '🐢 ' : ''}{p.name} — {rpr(p.pack_price)}</option>)}
          </select>
          <button onClick={() => { const p = byId.get(pick); if (p) { addProduct(p); setPick('') } }} disabled={!pick}
            className="px-3 rounded-lg bg-[var(--color-primary)] text-white font-bold disabled:opacity-40">+</button>
        </div>
        <div className="flex gap-1.5">
          <input value={custom.name} onChange={e => setCustom(c => ({ ...c, name: e.target.value }))} placeholder="Barang lain (nama)" className={inputCls} />
          <input inputMode="numeric" value={custom.price} onChange={e => setCustom(c => ({ ...c, price: e.target.value }))} placeholder="Harga" className={`${inputCls} !w-28`}
            onKeyDown={e => e.key === 'Enter' && addCustom()} />
          <button onClick={addCustom} disabled={!custom.name.trim() || num(custom.price) === null}
            className="px-3 rounded-lg bg-[var(--color-primary)] text-white font-bold disabled:opacity-40">+</button>
        </div>

        {sim.lines.length === 0 && <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] italic mt-3">Belum ada barang. Harga awal diambil dari harga grosir; ubah sesuai harga di marketplace.</p>}
        {sim.lines.map((l, i) => {
          const prof = profits[i]
          return (
            <div key={l.key} className="border-t border-[var(--color-border)] mt-2 pt-2">
              <div className="flex items-center gap-2">
                <span className="flex-1 min-w-0 truncate text-[length:calc(13px*var(--fs))] font-bold">{l.name}</span>
                <button onClick={() => update({ lines: s.lines.filter(x => x.key !== l.key) })} className="text-[var(--color-danger)] opacity-60 hover:opacity-100">✕</button>
              </div>
              <div className="flex items-center gap-1.5 mt-1">
                <input inputMode="numeric" value={l.price} onChange={e => setLine(l.key, { price: num(e.target.value) ?? 0 })} className={`${inputCls} !w-28 !py-1`} />
                <button onClick={() => setLine(l.key, { qty: Math.max(1, l.qty - 1) })} className="w-8 h-8 rounded-lg bg-[var(--color-surface2)] border border-[var(--color-border)] font-bold">−</button>
                <span className="w-8 text-center font-extrabold tabular-nums">{l.qty}</span>
                <button onClick={() => setLine(l.key, { qty: l.qty + 1 })} className="w-8 h-8 rounded-lg bg-[var(--color-surface2)] border border-[var(--color-border)] font-bold">+</button>
                <span className="ml-auto text-right tabular-nums text-[length:calc(12px*var(--fs))]">{rpr(l.gross)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[length:calc(11px*var(--fs))] tabular-nums text-[var(--color-muted)]">
                <span>Potongan −{rpr(l.discount)}</span>
                <span>Bersih/kemasan <b className="text-[var(--color-text)]">{rpr(l.netPerUnit)}</b></span>
                {prof !== null && <span>Est. laba <b className="text-[var(--color-success-text)]">{rpr(prof)}</b></span>}
                {l.productId && sim.discount > 0 && (
                  <button onClick={() => saveNetPrice(l.productId!, l.netPerUnit, l.name)} className="font-bold text-[var(--color-primary)] hover:underline">
                    Simpan sbg harga grosir
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Ringkasan */}
      {sim.lines.length > 0 && (
        <div className="bg-white border border-[var(--color-border)] rounded-xl p-3 mb-3 text-[length:calc(13px*var(--fs))] tabular-nums">
          {[
            ['Total belanja', rpr(sim.total)],
            ['Potongan voucher', `−${rpr(sim.discount)}`],
            ['Biaya layanan', `+${rpr(sim.fee)}`],
          ].map(([k, v]) => <div key={k} className="flex justify-between py-0.5"><span className="text-[var(--color-muted)]">{k}</span><span>{v}</span></div>)}
          <div className="flex justify-between text-[length:calc(16px*var(--fs))] font-extrabold border-t border-[var(--color-border)] mt-1.5 pt-1.5">
            <span>Bayar</span><span className="text-[var(--color-primary)]">{rpr(sim.pay)}</span>
          </div>
          <div className="flex justify-between py-0.5 text-[length:calc(12px*var(--fs))]"><span className="text-[var(--color-muted)]">Diskon efektif</span><b>{pct(sim.effectivePct)}</b></div>
          {totalProfit > 0 && <div className="flex justify-between py-0.5 text-[length:calc(12px*var(--fs))]"><span className="text-[var(--color-muted)]">Estimasi total laba (semua terjual panas)</span><b className="text-[var(--color-success-text)]">{rpr(totalProfit)}</b></div>}
          {advice && <p className={`mt-2 text-[length:calc(12px*var(--fs))] font-semibold ${sim.gap === 0 ? 'text-[var(--color-success-text)]' : 'text-[var(--color-accent-text)]'}`}>{advice}</p>}
        </div>
      )}

      {suggestions.length > 0 && sim.total > 0 && (
        <div className="bg-white border border-[var(--color-border)] rounded-xl p-3">
          <div className="text-[length:calc(13px*var(--fs))] font-extrabold mb-1">💡 Saran penutup kekurangan {rpr(sim.gap)}</div>
          <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mb-2">Fast-moving didahulukan agar uang cepat berputar.</p>
          {suggestions.map(p => (
            <div key={p.id} className="flex items-center gap-2 py-1">
              <span className="flex-1 min-w-0 truncate text-[length:calc(12px*var(--fs))]">{p.name}</span>
              <MovingBadge moving={p.moving} />
              <span className="tabular-nums text-[length:calc(12px*var(--fs))] font-bold">{rpr(p.pack_price)}</span>
              <button onClick={() => addProduct(p)} className="px-2.5 py-1 rounded-lg bg-[var(--color-primary)] text-white text-[length:calc(11px*var(--fs))] font-bold">+ Tambah</button>
            </div>
          ))}
        </div>
      )}

      {sim.lines.length > 0 && (
        <button onClick={() => update({ lines: [] })} className="w-full mt-3 py-2 text-[length:calc(12px*var(--fs))] font-semibold text-[var(--color-danger)]">Kosongkan daftar</button>
      )}
    </div>
  )
}
