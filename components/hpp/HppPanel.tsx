'use client'
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { HppProduct, HppParams, DEFAULT_PARAMS, parseParams } from '@/lib/hpp'
import HppProdukTab from './HppProdukTab'
import HppBiayaTab from './HppBiayaTab'
import HppBelanjaTab from './HppBelanjaTab'
import HppStokTab from './HppStokTab'
import { Chip } from './ui'

type Sub = 'produk' | 'biaya' | 'belanja' | 'stok'

const SUBS: { id: Sub; label: string }[] = [
  { id: 'produk', label: '📊 Menu & Margin' },
  { id: 'biaya', label: '🧮 Biaya Dasar' },
  { id: 'belanja', label: '🛒 Simulator Belanja' },
  { id: 'stok', label: '📦 Stok Bahan' },
]

export interface HppData {
  products: HppProduct[]
  params: HppParams
  reload: () => Promise<void>
  patchProduct: (id: string, patch: Partial<HppProduct>) => Promise<boolean>
  saveParams: (p: HppParams) => Promise<boolean>
  onToast: (msg: string) => void
}

export default function HppPanel({ onToast }: { onToast: (msg: string) => void }) {
  const [sub, setSub] = useState<Sub>('produk')
  const [products, setProducts] = useState<HppProduct[]>([])
  const [params, setParams] = useState<HppParams>(DEFAULT_PARAMS)
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)

  const apply = useCallback(({ prod, set }: Awaited<ReturnType<typeof fetchAll>>) => {
    if (prod.error) setMissing(true)
    else { setMissing(false); setProducts((prod.data ?? []).map(normalize)) }
    setParams(parseParams(set.data?.value))
    setLoading(false)
  }, [])

  const reload = useCallback(async () => apply(await fetchAll()), [apply])

  useEffect(() => {
    let live = true
    fetchAll().then(r => { if (live) apply(r) })
    return () => { live = false }
  }, [apply])

  async function patchProduct(id: string, patch: Partial<HppProduct>) {
    const { error } = await supabase.from('hpp_products').update(patch).eq('id', id)
    if (error) { onToast('Gagal menyimpan'); return false }
    setProducts(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p))
    return true
  }

  async function saveParams(p: HppParams) {
    const { error } = await supabase.from('settings').upsert({ key: 'hpp_params', value: JSON.stringify(p) })
    if (error) { onToast('Gagal menyimpan biaya'); return false }
    setParams(p)
    return true
  }

  const data: HppData = { products, params, reload, patchProduct, saveParams, onToast }

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="bg-white border-b border-[var(--color-border)] px-3 py-2 flex items-center gap-2 overflow-x-auto scrollbar-hide flex-shrink-0">
        {SUBS.map(s => <Chip key={s.id} on={sub === s.id} onClick={() => setSub(s.id)}>{s.label}</Chip>)}
      </div>
      {loading ? (
        <div className="text-center py-8 text-[var(--color-muted)] text-[length:calc(13px*var(--fs))]">Memuat...</div>
      ) : missing ? (
        <div className="p-6 text-center text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">
          Tabel HPP belum ada. Jalankan <b>supabase/migrations/013_hpp.sql</b> di Supabase SQL Editor, lalu muat ulang.
        </div>
      ) : (
        <div className="flex-1 overflow-hidden flex flex-col">
          {sub === 'produk' && <HppProdukTab {...data} />}
          {sub === 'biaya' && <HppBiayaTab {...data} />}
          {sub === 'belanja' && <HppBelanjaTab {...data} />}
          {sub === 'stok' && <HppStokTab {...data} />}
        </div>
      )}
    </div>
  )
}

async function fetchAll() {
  const [prod, set] = await Promise.all([
    supabase.from('hpp_products').select('*').order('category').order('name'),
    supabase.from('settings').select('value').eq('key', 'hpp_params').maybeSingle(),
  ])
  return { prod, set }
}

// numeric dari Postgres bisa datang sebagai string
function normalize(r: HppProduct): HppProduct {
  return { ...r, pack_price: Number(r.pack_price), pack_qty: Number(r.pack_qty) }
}
