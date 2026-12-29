// Self-check HPP resep & simulasi voucher terhadap angka di dokumen konteks. Jalankan: node scripts/check-hpp.mjs
import assert from 'node:assert/strict'
import { unitCost, sugarCost, overheadCost, tierPrice, menuRow, margin, servesOf, sellPrices, DEFAULT_PARAMS, simulate, voucherTarget, voucherDiscount, fillSuggestions, restockList, parseParams, priceImpact } from '../lib/hpp.ts'

const near = (a, b, tol = 0.001) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`)

// Angka acuan = nilai terhitung di BUSSINESS.xlsx (sheet Master Bahan & Overhead + HPP Minuman)
const ing = (id, category, pack_price, pack_qty, overhead = null) => ({ id, name: id, category, pack_price, pack_qty, overhead })
const ingredients = [
  ing('gula', 'pelengkap', 17500, 1000),
  ing('gelas', 'pelengkap', 275000, 2000, 'hot'),
  ing('plastik', 'pelengkap', 370000, 2000, 'cold'),
  ing('sedotan', 'pelengkap', 11500, 385, 'cold'),
  ing('air', 'pelengkap', 8000, 76, 'both'),
  ing('es', 'pelengkap', 22000, 90, 'cold'),
  ing('sopic', 'kopi', 80000, 1000),
  ing('kapal', 'kopi', 271250 / 9, 350),
  ing('amh', 'sachet', 172000 / 20, 10),
  ing('beng', 'sachet', 249000 / 12, 10),
  ing('indocafe', 'sachet', 162900, 100),
]
const ingById = new Map(ingredients.map(i => [i.id, i]))
const params = { ...DEFAULT_PARAMS, sugar_id: 'gula' }

near(unitCost(ingById.get('sedotan')), 29.87012987, 1e-6)
near(sugarCost(ingById, params), 402.5)                       // Master!C8
near(overheadCost(ingredients, 'hot'), 242.7631579, 1e-6)     // Master!E21
near(overheadCost(ingredients, 'cold'), 564.5777322, 1e-6)    // Master!E22

const menu = (id, category, extra = {}) => ({ id, name: id, category, sell_hot: null, sell_cold: null, add_sugar: false, auto_price: false, ...extra })
const recipe = [
  { menu_id: 'kopi-aceh', serve: 'hot', ingredient_id: 'sopic', qty: null },  // takaran standar 8 gr
  { menu_id: 'kopi-aceh', serve: 'cold', ingredient_id: 'sopic', qty: null },
  { menu_id: 'kapal', serve: 'hot', ingredient_id: 'kapal', qty: null },
  { menu_id: 'kapal', serve: 'cold', ingredient_id: 'kapal', qty: null },
  { menu_id: 'amh', serve: 'hot', ingredient_id: 'amh', qty: 1 },
  { menu_id: 'amh', serve: 'cold', ingredient_id: 'amh', qty: 1 },
  { menu_id: 'beng', serve: 'hot', ingredient_id: 'beng', qty: 1 },
  { menu_id: 'beng', serve: 'cold', ingredient_id: 'beng', qty: 1 },
  { menu_id: 'indocafe', serve: 'hot', ingredient_id: 'indocafe', qty: 1 },
  { menu_id: 'indocafe', serve: 'cold', ingredient_id: 'indocafe', qty: 1 },
]
const ctx = { ingredients, ingById, recipe, params }

// [menu, HPP panas, HPP dingin, jual panas, jual dingin, margin panas] — baris HPP Minuman
const cases = [
  [menu('kopi-aceh', 'kopi', { add_sugar: true, sell_hot: 7000 }), 1285.263158, 1607.077732, 7000, 8000, 0.8163909774],
  [menu('kapal', 'kopi', { add_sugar: true, sell_hot: 5000 }), 1334.152047, 1655.966621, 5000, 6000, 0.7331695906],
  [menu('amh', 'sachet', { auto_price: true }), 1102.763158, 1424.577732, 5000, 6000, 0.7794473684],
  [menu('beng', 'sachet', { auto_price: true }), 2317.763158, 2639.577732, 7000, 8000, 0.6688909774],
  [menu('indocafe', 'sachet', { sell_hot: 5000 }), 1871.763158, 2193.577732, 5000, 6000, 0.6256473684],
]
for (const [m, hHot, hCold, sHot, sCold, mHot] of cases) {
  const hot = menuRow(m, 'hot', ctx), cold = menuRow(m, 'cold', ctx)
  near(hot.cost, hHot, 1e-5); near(cold.cost, hCold, 1e-5)
  assert.equal(hot.sell, sHot, m.id); assert.equal(cold.sell, sCold, m.id)
  near(hot.margin / 100, mHot, 1e-9)
}
near(menuRow(cases[1][0], 'hot', ctx).material, 688.8888889, 1e-6)  // J11: modal bahan tanpa gula & overhead

// Tier sachet (Master bagian D): < 1.500 → 5.000; ≤ 2.000 → 6.000; > 2.000 → 7.000
assert.equal(tierPrice(1499.99, params), 5000)
assert.equal(tierPrice(1500, params), 6000)
assert.equal(tierPrice(2000, params), 6000)
assert.equal(tierPrice(2000.01, params), 7000)
assert.deepEqual(sellPrices({ category: 'kopi', auto_price: false, sell_hot: 6000, sell_cold: 9000 }, 0, params), { hot: 6000, cold: 9000 }, 'harga dingin manual')
assert.deepEqual(sellPrices({ category: 'makanan', auto_price: false, sell_hot: 8000, sell_cold: null }, 0, params), { hot: 8000, cold: null })

// Makanan: tanpa overhead minuman, satu resep
ingById.set('mie', ing('mie', 'makanan', 15100, 5)); ingredients.push(ingById.get('mie'))
const mie = menu('mie', 'makanan', { sell_hot: 8000 })
const mieRow = menuRow(mie, 'hot', { ...ctx, recipe: [{ menu_id: 'mie', serve: 'hot', ingredient_id: 'mie', qty: 1 }] })
assert.equal(mieRow.cost, 3020); assert.equal(mieRow.overhead, 0)
assert.equal(menuRow(mie, 'cold', ctx), null)
assert.deepEqual(servesOf({ category: 'makanan' }), ['hot'])
assert.equal(margin(null, 1000), null)

// Voucher nominal min 50rb potong 20rb
const nom = { kind: 'nominal', min: 50000, amount: 20000 }
assert.equal(voucherDiscount(49999, nom), 0)
assert.equal(voucherDiscount(60000, nom), 20000)
assert.equal(voucherTarget(nom), 50000)
// Persen 100% maks 30rb → target 30rb
const pct = { kind: 'persen', min: 0, pct: 100, cap: 30000 }
assert.equal(voucherTarget(pct), 30000)
assert.equal(voucherDiscount(45000, pct), 30000)
assert.equal(voucherTarget({ kind: 'persen', min: 0, pct: 50, cap: 30000 }), 60000)

const sim = simulate([
  { key: 'a', name: 'A', price: 40000, qty: 1, productId: null },
  { key: 'b', name: 'B', price: 10000, qty: 2, productId: null },
], nom, 1000)
assert.equal(sim.total, 60000)
assert.equal(sim.pay, 41000)
near(sim.effectivePct, 33.33, 0.01)
near(sim.lines[0].discount, 13333.33, 0.01)
near(sim.lines[1].netPerUnit, (20000 - 6666.67 + 333.33) / 2, 0.01)
near(sim.lines.reduce((s, l) => s + l.net, 0), sim.pay, 0.001)
assert.equal(sim.gap, -10000)

const sug = fillSuggestions([
  { name: 'slow-pas', pack_price: 5000, moving: 'slow' },
  { name: 'fast-kecil', pack_price: 2000, moving: 'fast' },
  { name: 'fast-pas', pack_price: 5500, moving: 'fast' },
], 5000)
assert.deepEqual(sug.map(s => s.name), ['fast-pas', 'fast-kecil', 'slow-pas'])
assert.deepEqual(fillSuggestions([{ name: 'x', pack_price: 1, moving: null }], 0), [])

const rs = restockList([
  { name: 'ok', stock: 9, stock_threshold: 2, moving: 'fast' },
  { name: 'low-slow', stock: 1, stock_threshold: 2, moving: 'slow' },
  { name: 'low-fast', stock: 2, stock_threshold: 2, moving: 'fast' },
  { name: 'out-slow', stock: 0, stock_threshold: 2, moving: 'slow' },
  { name: 'untracked', stock: null, stock_threshold: 2, moving: 'fast' },
])
assert.deepEqual(rs.map(r => r.name), ['out-slow', 'low-fast', 'low-slow'])

assert.equal(parseParams('{"coffee_g":10,"app_fee":1500}').app_fee, 1500)
assert.equal(parseParams('{"coffee_g":10,"app_fee":1500}').coffee_g, 10)
assert.equal(parseParams('{"app_fee":"x","sugar_id":"abc"}').app_fee, 1000)
// Dampak harga: Sopi Aceh 80000 → 100000/kg = +20/gr × 8 gr = +160 di Kopi Aceh panas & dingin saja
const menus = cases.map(c => c[0])
const imp = priceImpact('sopic', 100000, menus, ctx)
assert.deepEqual(imp.map(x => `${x.menu.id}:${x.serve}`), ['kopi-aceh:hot', 'kopi-aceh:cold'])
near(imp[0].after.cost - imp[0].before.cost, 160, 1e-6)
// Gelas panas naik: semua menu panas kena, dingin tidak
assert.equal(priceImpact('gelas', 300000, menus, ctx).every(x => x.serve === 'hot'), true)
assert.equal(priceImpact('gelas', 300000, menus, ctx).length, 5)
// Sachet auto_price: modal ABC 860 → 1600/sachet melewati tier 1500 → harga jual 5000 → 6000
const amhUp = priceImpact('amh', 16000, menus, ctx).find(x => x.menu.id === 'amh' && x.serve === 'hot')
assert.equal(amhUp.before.sell, 5000); assert.equal(amhUp.after.sell, 6000)
assert.deepEqual(priceImpact('tidak-ada', 1, menus, ctx), [])

assert.equal(parseParams('{"sugar_id":"abc"}').sugar_id, 'abc')
assert.deepEqual(parseParams('{"tier_prices":[4000,null]}').tier_prices, [4000, 6000, 7000])
assert.deepEqual(parseParams('rusak'), DEFAULT_PARAMS)

console.log('check-hpp OK')
