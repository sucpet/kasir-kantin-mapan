// Logika HPP berbasis resep & simulasi voucher belanja (murni, tanpa Supabase) — dicek di scripts/check-hpp.mjs

export type IngredientCategory = 'kopi' | 'sachet' | 'makanan' | 'pelengkap'
export type MenuCategory = 'kopi' | 'sachet' | 'makanan' | 'lainnya'
export type Unit = 'gr' | 'ml' | 'pcs' | 'sachet' | 'cup'
export type Serve = 'hot' | 'cold'

// Bahan baku: barang yang dibeli (per kemasan)
export interface Ingredient {
  id: string
  name: string
  category: IngredientCategory
  unit: Unit
  pack_price: number
  pack_qty: number   // isi per kemasan dalam satuan unit
  moving: 'fast' | 'slow' | null
  stock: number | null
  stock_threshold: number
  note: string | null
  created_at: string
}

export interface HppMenu {
  id: string
  name: string
  category: MenuCategory
  sell_hot: number | null
  sell_cold: number | null
  note: string | null
  created_at: string
}

export interface RecipeItem {
  id?: string
  menu_id?: string
  serve: Serve
  ingredient_id: string
  qty: number
}

export interface PriceHistory {
  id: string
  ingredient_id: string
  price: number
  note: string | null
  created_at: string
}

export interface HppParams { app_fee: number }  // biaya layanan belanja online per transaksi

export const DEFAULT_PARAMS: HppParams = { app_fee: 1000 }

export const INGREDIENT_CATEGORY: Record<IngredientCategory, string> = {
  kopi: 'Kopi Bubuk', sachet: 'Sachet & Renceng', makanan: 'Makanan', pelengkap: 'Pelengkap & Kemasan',
}
export const MENU_CATEGORY: Record<MenuCategory, string> = {
  kopi: 'Kopi Bubuk', sachet: 'Sachet & Renceng', makanan: 'Makanan', lainnya: 'Lainnya',
}
export const UNITS: Unit[] = ['gr', 'ml', 'pcs', 'sachet', 'cup']

export function parseParams(raw: string | null | undefined): HppParams {
  try {
    const v = Number(JSON.parse(raw ?? '{}')?.app_fee)
    return { app_fee: Number.isFinite(v) && v >= 0 ? v : DEFAULT_PARAMS.app_fee }
  } catch {
    return { ...DEFAULT_PARAMS }
  }
}

// Makanan: satu resep (disimpan sebagai 'hot'), tanpa versi dingin
export const servesOf = (m: Pick<HppMenu, 'category'>): Serve[] => m.category === 'makanan' ? ['hot'] : ['hot', 'cold']
export const serveLabel = (m: Pick<HppMenu, 'category'>, s: Serve) => m.category === 'makanan' ? 'Porsi' : s === 'hot' ? 'Panas' : 'Dingin'

export function unitCost(i: Pick<Ingredient, 'pack_price' | 'pack_qty'>): number {
  return i.pack_qty > 0 ? i.pack_price / i.pack_qty : 0
}

export function lineCost(line: Pick<RecipeItem, 'ingredient_id' | 'qty'>, ings: Map<string, Pick<Ingredient, 'pack_price' | 'pack_qty'>>): number {
  const ing = ings.get(line.ingredient_id)
  return ing ? unitCost(ing) * line.qty : 0
}

export function recipeCost(lines: Pick<RecipeItem, 'ingredient_id' | 'qty'>[], ings: Map<string, Pick<Ingredient, 'pack_price' | 'pack_qty'>>): number {
  return lines.reduce((s, l) => s + lineCost(l, ings), 0)
}

// Persen 0–100; null kalau tidak ada harga jual
export function margin(sell: number | null, cost: number | null): number | null {
  if (!sell || sell <= 0 || cost === null) return null
  return (sell - cost) / sell * 100
}

export interface MenuRow { menu: HppMenu; lines: RecipeItem[]; cost: number; sell: number | null; profit: number | null; margin: number | null }

// null = menu ini tidak punya versi tersebut (tanpa harga jual & tanpa resep)
export function menuRow(menu: HppMenu, serve: Serve, recipe: RecipeItem[], ings: Map<string, Ingredient>): MenuRow | null {
  if (!servesOf(menu).includes(serve)) return null
  const lines = recipe.filter(r => r.serve === serve && (!r.menu_id || r.menu_id === menu.id))
  const sell = serve === 'hot' ? menu.sell_hot : menu.sell_cold
  if (!sell && lines.length === 0) return null
  const cost = recipeCost(lines, ings)
  return { menu, lines, cost, sell, profit: sell ? sell - cost : null, margin: margin(sell, cost) }
}

// ---------- Stok ----------

export type StockLevel = 'none' | 'out' | 'low' | 'ok'

export function stockLevel(i: Pick<Ingredient, 'stock' | 'stock_threshold'>): StockLevel {
  if (i.stock === null) return 'none'
  if (i.stock <= 0) return 'out'
  if (i.stock <= i.stock_threshold) return 'low'
  return 'ok'
}

export const movingRank = (m: Ingredient['moving']) => m === 'fast' ? 0 : m === null ? 1 : 2

// Prioritas restock: habis dulu, lalu menipis; di dalamnya fast-moving dulu
export function restockList<T extends Pick<Ingredient, 'stock' | 'stock_threshold' | 'moving' | 'name'>>(items: T[]): T[] {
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
export function fillSuggestions<T extends Pick<Ingredient, 'pack_price' | 'moving' | 'name'>>(products: T[], gap: number, limit = 5): T[] {
  if (gap <= 0) return []
  return products
    .filter(p => p.pack_price > 0)
    .map(p => ({ p, closes: p.pack_price >= gap ? 0 : 1, dist: Math.abs(p.pack_price - gap) }))
    .sort((a, b) => movingRank(a.p.moving) - movingRank(b.p.moving) || a.closes - b.closes || a.dist - b.dist)
    .slice(0, limit)
    .map(x => x.p)
}
