// Logika HPP berbasis resep (terhubung ke Master Bahan & Overhead) & simulasi voucher belanja (murni, tanpa Supabase) — dicek di scripts/check-hpp.mjs

export type IngredientCategory = 'kopi' | 'sachet' | 'makanan' | 'pelengkap'
export type MenuCategory = 'kopi' | 'sachet' | 'makanan' | 'lainnya'
export type Unit = 'gr' | 'ml' | 'pcs' | 'sachet' | 'cup' | 'porsi'
export type Overhead = 'hot' | 'cold' | 'both'
export type Serve = 'hot' | 'cold'

// Bahan baku: barang yang dibeli (per kemasan)
export interface Ingredient {
  id: string
  name: string
  category: IngredientCategory
  unit: Unit
  pack_price: number
  pack_qty: number   // isi per kemasan dalam satuan unit
  overhead: Overhead | null    // komponen overhead penyajian: 1 unit per cup
  retail_price: number | null  // harga eceran per kemasan (pembanding)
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
  sell_cold: number | null     // null = harga panas + selisih dingin
  add_sugar: boolean           // + gula takaran standar
  auto_price: boolean          // harga panas ikut tier modal bahan
  note: string | null
  created_at: string
}

export interface RecipeItem {
  id?: string
  menu_id?: string
  serve: Serve
  ingredient_id: string
  qty: number | null  // null = takaran standar kopi
}

export interface PriceHistory {
  id: string
  ingredient_id: string
  price: number
  note: string | null
  created_at: string
}

// Sheet Master Bahan & Overhead bagian A (takaran) & D (tier harga sachet)
export interface HppParams {
  coffee_g: number          // takaran kopi bubuk per cup (gr)
  sugar_g: number           // takaran gula per cup (gr)
  sugar_id: string | null   // bahan baku yang dipakai sebagai gula
  cold_markup: number       // harga dingin = panas + ini
  tier1_below: number       // modal bahan < ini → tier 1
  tier2_upto: number        // modal bahan ≤ ini → tier 2, selebihnya tier 3
  tier_prices: [number, number, number]  // harga jual panas per tier
  app_fee: number           // biaya layanan belanja online per transaksi
}

export const DEFAULT_PARAMS: HppParams = {
  coffee_g: 8, sugar_g: 23, sugar_id: null, cold_markup: 1000,
  tier1_below: 1500, tier2_upto: 2000, tier_prices: [5000, 6000, 7000], app_fee: 1000,
}

export const OVERHEAD_LABEL: Record<Overhead, string> = { hot: 'Panas', cold: 'Dingin', both: 'Panas & Dingin' }

export const INGREDIENT_CATEGORY: Record<IngredientCategory, string> = {
  kopi: 'Kopi Bubuk', sachet: 'Sachet & Renceng', makanan: 'Makanan', pelengkap: 'Pelengkap & Kemasan',
}
export const MENU_CATEGORY: Record<MenuCategory, string> = {
  kopi: 'Kopi Bubuk', sachet: 'Sachet & Renceng', makanan: 'Makanan', lainnya: 'Lainnya',
}
export const UNITS: Unit[] = ['gr', 'ml', 'pcs', 'sachet', 'cup', 'porsi']

export function parseParams(raw: string | null | undefined): HppParams {
  let p: Record<string, unknown> = {}
  try { p = JSON.parse(raw ?? '{}') ?? {} } catch {}
  const n = (k: keyof HppParams, d: number) => { const v = Number(p[k]); return p[k] !== null && p[k] !== undefined && Number.isFinite(v) && v >= 0 ? v : d }
  const tp = Array.isArray(p.tier_prices) ? p.tier_prices.map(v => v === null || v === '' ? NaN : Number(v)) : []
  const D = DEFAULT_PARAMS
  return {
    coffee_g: n('coffee_g', D.coffee_g),
    sugar_g: n('sugar_g', D.sugar_g),
    sugar_id: typeof p.sugar_id === 'string' ? p.sugar_id : null,
    cold_markup: n('cold_markup', D.cold_markup),
    tier1_below: n('tier1_below', D.tier1_below),
    tier2_upto: n('tier2_upto', D.tier2_upto),
    tier_prices: [0, 1, 2].map(i => Number.isFinite(tp[i]) && tp[i] >= 0 ? tp[i] : D.tier_prices[i]) as [number, number, number],
    app_fee: n('app_fee', D.app_fee),
  }
}

// Makanan: satu resep (disimpan sebagai 'hot'), tanpa versi dingin
export const servesOf = (m: Pick<HppMenu, 'category'>): Serve[] => m.category === 'makanan' ? ['hot'] : ['hot', 'cold']
export const serveLabel = (m: Pick<HppMenu, 'category'>, s: Serve) => m.category === 'makanan' ? 'Porsi' : s === 'hot' ? 'Panas' : 'Dingin'

export function unitCost(i: Pick<Ingredient, 'pack_price' | 'pack_qty'>): number {
  return i.pack_qty > 0 ? i.pack_price / i.pack_qty : 0
}

type Priced = Pick<Ingredient, 'pack_price' | 'pack_qty'>
type IngMap = Map<string, Priced & Partial<Pick<Ingredient, 'category'>>>

// Takaran baris resep: kosong = takaran standar kopi
export function lineQty(line: Pick<RecipeItem, 'qty'>, p: Pick<HppParams, 'coffee_g'>): number {
  return line.qty ?? p.coffee_g
}

export function lineCost(line: Pick<RecipeItem, 'ingredient_id' | 'qty'>, ings: IngMap, p: Pick<HppParams, 'coffee_g'>): number {
  const ing = ings.get(line.ingredient_id)
  return ing ? unitCost(ing) * lineQty(line, p) : 0
}

export function recipeCost(lines: Pick<RecipeItem, 'ingredient_id' | 'qty'>[], ings: IngMap, p: Pick<HppParams, 'coffee_g'>): number {
  return lines.reduce((s, l) => s + lineCost(l, ings, p), 0)
}

// Biaya gula per cup = (harga gula ÷ isi) × takaran gula
export function sugarCost(ings: IngMap, p: Pick<HppParams, 'sugar_id' | 'sugar_g'>): number {
  const g = p.sugar_id ? ings.get(p.sugar_id) : undefined
  return g ? unitCost(g) * p.sugar_g : 0
}

export const overheadServes = (o: Overhead | null, s: Serve) => o === 'both' || o === s

// OH-HOT / OH-COLD: jumlah biaya per porsi komponen yang peruntukannya cocok
export function overheadItems<T extends Pick<Ingredient, 'overhead'>>(ingredients: T[], s: Serve): T[] {
  return ingredients.filter(i => overheadServes(i.overhead, s))
}
export function overheadCost(ingredients: (Priced & Pick<Ingredient, 'overhead'>)[], s: Serve): number {
  return overheadItems(ingredients, s).reduce((t, i) => t + unitCost(i), 0)
}

// Tier harga jual panas sachet berdasarkan modal bahan per cup
export function tierPrice(material: number, p: Pick<HppParams, 'tier1_below' | 'tier2_upto' | 'tier_prices'>): number {
  return material < p.tier1_below ? p.tier_prices[0] : material <= p.tier2_upto ? p.tier_prices[1] : p.tier_prices[2]
}

// Persen 0–100; null kalau tidak ada harga jual
export function margin(sell: number | null, cost: number | null): number | null {
  if (!sell || sell <= 0 || cost === null) return null
  return (sell - cost) / sell * 100
}

export interface MenuRow {
  menu: HppMenu
  lines: RecipeItem[]
  material: number   // modal bahan (tanpa gula & overhead)
  sugar: number
  overhead: number
  cost: number       // HPP
  sell: number | null
  profit: number | null
  margin: number | null
}

export interface Ctx { ingredients: Ingredient[]; ingById: Map<string, Ingredient>; recipe: RecipeItem[]; params: HppParams }

export function sellPrices(menu: Pick<HppMenu, 'sell_hot' | 'sell_cold' | 'auto_price' | 'category'>, materialHot: number, p: HppParams): Record<Serve, number | null> {
  const hot = menu.auto_price ? tierPrice(materialHot, p) : menu.sell_hot
  const cold = menu.category === 'makanan' ? null : menu.sell_cold ?? (hot ? hot + p.cold_markup : null)
  return { hot, cold }
}

// HPP = modal bahan + gula (jika menu pakai gula) + overhead penyajian (minuman)
export function menuRow(menu: HppMenu, serve: Serve, ctx: Ctx): MenuRow | null {
  if (!servesOf(menu).includes(serve)) return null
  const { ingredients, ingById, recipe, params } = ctx
  const mine = recipe.filter(r => r.menu_id === menu.id)
  const lines = mine.filter(r => r.serve === serve)
  const material = recipeCost(lines, ingById, params)
  const materialHot = serve === 'hot' ? material : recipeCost(mine.filter(r => r.serve === 'hot'), ingById, params)
  const sugar = menu.add_sugar ? sugarCost(ingById, params) : 0
  const overhead = menu.category === 'makanan' ? 0 : overheadCost(ingredients, serve)
  const cost = material + sugar + overhead
  const sell = sellPrices(menu, materialHot, params)[serve]
  return { menu, lines, material, sugar, overhead, cost, sell, profit: sell ? sell - cost : null, margin: margin(sell, cost) }
}

// Dampak ganti harga kemasan satu bahan ke semua menu (resep, gula standar, overhead)
export interface PriceImpact { menu: HppMenu; serve: Serve; before: MenuRow; after: MenuRow }

export function priceImpact(ingredientId: string, newPackPrice: number, menus: HppMenu[], ctx: Ctx): PriceImpact[] {
  const old = ctx.ingById.get(ingredientId)
  if (!old) return []
  const patched = { ...old, pack_price: newPackPrice }
  const ingredients = ctx.ingredients.map(i => i.id === ingredientId ? patched : i)
  const next: Ctx = { ...ctx, ingredients, ingById: new Map(ingredients.map(i => [i.id, i])) }
  const out: PriceImpact[] = []
  for (const menu of menus) for (const serve of servesOf(menu)) {
    const before = menuRow(menu, serve, ctx), after = menuRow(menu, serve, next)
    if (before && after && Math.abs(after.cost - before.cost) > 1e-9) out.push({ menu, serve, before, after })
  }
  return out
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
