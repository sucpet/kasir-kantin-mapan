// Logika HPP & simulasi voucher belanja (murni, tanpa Supabase) — dicek di scripts/check-hpp.mjs

export type HppCategory = 'kopi' | 'sachet' | 'makanan'
export type Serve = 'hot' | 'cold'

export interface HppProduct {
  id: string
  name: string
  category: HppCategory
  pack_price: number
  pack_qty: number
  sell_hot: number | null
  sell_cold: number | null
  moving: 'fast' | 'slow' | null
  stock: number | null
  stock_threshold: number
  note: string | null
  created_at: string
}

export interface HppPriceHistory {
  id: string
  product_id: string
  price: number
  note: string | null
  created_at: string
}

export interface HppParams {
  coffee_g: number        // takaran kopi bubuk per cup (gr)
  sugar_g: number         // takaran gula per cup (gr)
  sugar_price_kg: number  // harga gula per kg
  hot_cup: number         // gelas panas per pcs
  water: number           // air galon per cup
  cold_cup: number        // gelas plastik 16oz per pcs
  ice: number             // es batu per cup
  straw: number           // sedotan per pcs
  app_fee: number         // biaya layanan belanja online per transaksi
}

export const DEFAULT_PARAMS: HppParams = {
  coffee_g: 8, sugar_g: 23, sugar_price_kg: 17500,
  hot_cup: 137.5, water: 105.26, cold_cup: 185, ice: 244.44, straw: 29.87,
  app_fee: 1000,
}

export const CATEGORY_LABEL: Record<HppCategory, string> = {
  kopi: 'Kopi Bubuk', sachet: 'Sachet & Renceng', makanan: 'Makanan',
}

export function parseParams(raw: string | null | undefined): HppParams {
  try {
    const p = JSON.parse(raw ?? '{}')
    const out = { ...DEFAULT_PARAMS }
    for (const k of Object.keys(out) as (keyof HppParams)[]) {
      const v = Number(p?.[k])
      if (Number.isFinite(v) && v >= 0) out[k] = v
    }
    return out
  } catch {
    return { ...DEFAULT_PARAMS }
  }
}

export const sugarCost = (p: HppParams) => p.sugar_price_kg / 1000 * p.sugar_g
export const overheadHot = (p: HppParams) => p.hot_cup + p.water
export const overheadCold = (p: HppParams) => p.cold_cup + p.ice + p.straw + p.water

type Costed = Pick<HppProduct, 'category' | 'pack_price' | 'pack_qty'>

// Porsi/cup per kemasan: kopi = gram ÷ takaran; lainnya = isi kemasan
export function servingsPerPack(prod: Pick<HppProduct, 'category' | 'pack_qty'>, p: HppParams): number {
  if (prod.pack_qty <= 0) return 0
  if (prod.category === 'kopi') return p.coffee_g > 0 ? prod.pack_qty / p.coffee_g : 0
  return prod.pack_qty
}

// Modal bahan per cup/porsi
export function materialCost(prod: Costed, p: HppParams): number {
  const n = servingsPerPack(prod, p)
  return n > 0 ? prod.pack_price / n : 0
}

// HPP per cup/porsi; makanan tanpa overhead minuman dan tidak punya versi dingin
export function hpp(prod: Costed, p: HppParams, serve: Serve): number | null {
  const m = materialCost(prod, p)
  if (prod.category === 'makanan') return serve === 'hot' ? m : null
  const sugar = prod.category === 'kopi' ? sugarCost(p) : 0  // sachet sudah premix
  return m + sugar + (serve === 'hot' ? overheadHot(p) : overheadCold(p))
}

export function sellPrice(prod: Pick<HppProduct, 'sell_hot' | 'sell_cold'>, serve: Serve): number | null {
  return serve === 'hot' ? prod.sell_hot : prod.sell_cold
}

// Persen 0–100; null kalau tidak ada harga jual
export function margin(sell: number | null, cost: number | null): number | null {
  if (!sell || sell <= 0 || cost === null) return null
  return (sell - cost) / sell * 100
}

export interface Row { prod: HppProduct; cost: number | null; sell: number | null; profit: number | null; margin: number | null }

export function rowFor(prod: HppProduct, p: HppParams, serve: Serve): Row {
  const cost = hpp(prod, p, serve)
  const sell = sellPrice(prod, serve)
  return { prod, cost, sell, profit: sell && cost !== null ? sell - cost : null, margin: margin(sell, cost) }
}

// ---------- Stok ----------

export type StockLevel = 'none' | 'out' | 'low' | 'ok'

export function stockLevel(prod: Pick<HppProduct, 'stock' | 'stock_threshold'>): StockLevel {
  if (prod.stock === null) return 'none'
  if (prod.stock <= 0) return 'out'
  if (prod.stock <= prod.stock_threshold) return 'low'
  return 'ok'
}

const movingRank = (m: HppProduct['moving']) => m === 'fast' ? 0 : m === null ? 1 : 2

// Prioritas restock: habis dulu, lalu menipis; di dalamnya fast-moving dulu
export function restockList<T extends Pick<HppProduct, 'stock' | 'stock_threshold' | 'moving' | 'name'>>(items: T[]): T[] {
  const lvl = (i: T) => stockLevel(i) === 'out' ? 0 : 1
  return items
    .filter(i => stockLevel(i) === 'out' || stockLevel(i) === 'low')
    .sort((a, b) => lvl(a) - lvl(b) || movingRank(a.moving) - movingRank(b.moving) || a.name.localeCompare(b.name))
}

// ---------- Simulator voucher ----------

export type Voucher =
  | { kind: 'none' }
  | { kind: 'nominal'; min: number; amount: number }
  | { kind: 'persen'; min: number; pct: number; cap: number }  // cap 0 = tanpa plafon

export interface CartLine { key: string; name: string; price: number; qty: number; productId: string | null }

export function voucherDiscount(total: number, v: Voucher): number {
  if (v.kind === 'none' || total <= 0 || total < v.min) return 0
  if (v.kind === 'nominal') return Math.min(v.amount, total)
  const raw = total * v.pct / 100
  return Math.min(v.cap > 0 ? Math.min(raw, v.cap) : raw, total)
}

// Total belanja paling efisien: nominal = tepat syarat minimal; persen = titik plafon (Plafon ÷ %)
export function voucherTarget(v: Voucher): number | null {
  if (v.kind === 'none') return null
  if (v.kind === 'nominal') return v.min
  if (v.cap > 0 && v.pct > 0) return Math.max(v.min, v.cap / (v.pct / 100))
  return v.min > 0 ? v.min : null
}

export interface LineResult extends CartLine { gross: number; discount: number; fee: number; net: number; netPerUnit: number }

export interface Simulation {
  total: number
  discount: number
  fee: number
  pay: number
  effectivePct: number   // potongan ÷ total belanja
  target: number | null
  gap: number            // >0 = kurang dari target, <0 = lewat target
  lines: LineResult[]
}

export function simulate(lines: CartLine[], v: Voucher, fee: number): Simulation {
  const valid = lines.filter(l => l.qty > 0 && l.price >= 0)
  const total = valid.reduce((s, l) => s + l.price * l.qty, 0)
  const discount = voucherDiscount(total, v)
  const appliedFee = total > 0 ? fee : 0
  const target = voucherTarget(v)
  return {
    total, discount, fee: appliedFee,
    pay: total - discount + appliedFee,
    effectivePct: total > 0 ? discount / total * 100 : 0,
    target,
    gap: target === null ? 0 : target - total,
    lines: valid.map(l => {
      const gross = l.price * l.qty
      const share = total > 0 ? gross / total : 0
      const d = share * discount   // potongan proporsional
      const f = share * appliedFee  // biaya layanan dibagi rata sesuai porsi
      const net = gross - d + f
      return { ...l, gross, discount: d, fee: f, net, netPerUnit: net / l.qty }
    }),
  }
}

// Saran penutup kekurangan menuju target: fast-moving dulu, lalu yang langsung menutup kekurangan dengan sisa paling kecil
export function fillSuggestions<T extends Pick<HppProduct, 'pack_price' | 'moving' | 'name'>>(products: T[], gap: number, limit = 5): T[] {
  if (gap <= 0) return []
  return products
    .filter(p => p.pack_price > 0)
    .map(p => ({ p, closes: p.pack_price >= gap ? 0 : 1, dist: Math.abs(p.pack_price - gap) }))
    .sort((a, b) => movingRank(a.p.moving) - movingRank(b.p.moving) || a.closes - b.closes || a.dist - b.dist)
    .slice(0, limit)
    .map(x => x.p)
}
