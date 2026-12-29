'use client'
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { Ingredient, HppMenu, RecipeItem, HppParams, DEFAULT_PARAMS, parseParams, Ctx } from '@/lib/hpp'
import HppMenuTab from './HppMenuTab'
import HppBahanTab from './HppBahanTab'
import HppStandarTab from './HppStandarTab'
import HppBelanjaTab from './HppBelanjaTab'
import HppStokTab from './HppStokTab'

export type HppView = 'menu' | 'standar' | 'bahan' | 'belanja' | 'stok'

export interface HppData extends Ctx {
  menus: HppMenu[]
  reload: () => Promise<void>
  patchIngredient: (id: string, patch: Partial<Ingredient>) => Promise<boolean>
  saveParams: (p: HppParams) => Promise<boolean>
  onToast: (msg: string) => void
}

// Satu layar HPP; navigasi antarlayar ada di KelolaPanel
export default function HppPanel({ view, onToast }: { view: HppView; onToast: (msg: string) => void }) {
  const [ingredients, setIngredients] = useState<Ingredient[]>([])
  const [menus, setMenus] = useState<HppMenu[]>([])
  const [recipe, setRecipe] = useState<RecipeItem[]>([])
  const [params, setParams] = useState<HppParams>(DEFAULT_PARAMS)
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)

  const apply = useCallback(({ ing, men, rec, set }: Awaited<ReturnType<typeof fetchAll>>) => {
    // kolom overhead datang dari migrasi 015
    if (ing.error || men.error || rec.error || (ing.data?.length && !('overhead' in ing.data[0]))) setMissing(true)
    else {
      setMissing(false)
      setIngredients((ing.data ?? []).map(i => ({ ...i, pack_price: Number(i.pack_price), pack_qty: Number(i.pack_qty), retail_price: i.retail_price === null ? null : Number(i.retail_price) })))
      setMenus(men.data ?? [])
      setRecipe((rec.data ?? []).map(r => ({ ...r, qty: r.qty === null ? null : Number(r.qty) })))
    }
    setParams(parseParams(set.data?.value))
    setLoading(false)
  }, [])

  const reload = useCallback(async () => apply(await fetchAll()), [apply])

  useEffect(() => {
    let live = true
    fetchAll().then(r => { if (live) apply(r) })
    return () => { live = false }
  }, [apply])

  async function patchIngredient(id: string, patch: Partial<Ingredient>) {
    const { error } = await supabase.from('hpp_ingredients').update(patch).eq('id', id)
    if (error) { onToast('Gagal menyimpan'); return false }
    setIngredients(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p))
    return true
  }

  async function saveParams(p: HppParams) {
    const { error } = await supabase.from('settings').upsert({ key: 'hpp_params', value: JSON.stringify(p) })
    if (error) { onToast('Gagal menyimpan standar'); return false }
    setParams(p)
    return true
  }

  const ingById = new Map(ingredients.map(i => [i.id, i]))
  const data: HppData = { ingredients, ingById, menus, recipe, params, reload, patchIngredient, saveParams, onToast }

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {loading ? (
        <div className="text-center py-8 text-[var(--color-muted)] text-[length:calc(13px*var(--fs))]">Memuat...</div>
      ) : missing ? (
        <div className="p-6 text-center text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">
          Tabel HPP belum lengkap. Jalankan <b>supabase/migrations/015_hpp_master.sql</b> di Supabase SQL Editor, lalu muat ulang.
        </div>
      ) : (
        <div className="flex-1 overflow-hidden flex flex-col">
          {view === 'menu' && <HppMenuTab {...data} />}
          {view === 'standar' && <HppStandarTab {...data} />}
          {view === 'bahan' && <HppBahanTab {...data} />}
          {view === 'belanja' && <HppBelanjaTab {...data} />}
          {view === 'stok' && <HppStokTab {...data} />}
        </div>
      )}
    </div>
  )
}

async function fetchAll() {
  const [ing, men, rec, set] = await Promise.all([
    supabase.from('hpp_ingredients').select('*').order('category').order('name'),
    supabase.from('hpp_menus').select('*').order('category').order('name'),
    supabase.from('hpp_recipe_items').select('*'),
    supabase.from('settings').select('value').eq('key', 'hpp_params').maybeSingle(),
  ])
  return { ing, men, rec, set }
}
