// Self-check HPP resep & simulasi voucher terhadap angka di dokumen konteks. Jalankan: node scripts/check-hpp.mjs
import assert from 'node:assert/strict'
import { unitCost, recipeCost, menuRow, margin, servesOf, simulate, voucherTarget, voucherDiscount, fillSuggestions, restockList, parseParams } from '../lib/hpp.ts'

const near = (a, b, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`)

// Bahan baku & resep seperti hasil migrasi 014 — harus mereproduksi tabel 22 menu di dokumen konteks
const ing = (id, pack_price, pack_qty) => ({ id, pack_price, pack_qty })
const ings = new Map([
  ing('gula', 17500, 1000), ing('gelas', 137.5, 1), ing('air', 105.26, 1),
  ing('plastik', 185, 1), ing('es', 244.44, 1), ing('sedotan', 29.87, 1),
].map(i => [i.id, i]))
const hot = main => [main, { ingredient_id: 'gelas', qty: 1 }, { ingredient_id: 'air', qty: 1 }]
const cold = main => [main, { ingredient_id: 'plastik', qty: 1 }, { ingredient_id: 'es', qty: 1 }, { ingredient_id: 'sedotan', qty: 1 }, { ingredient_id: 'air', qty: 1 }]
const gula = { ingredient_id: 'gula', qty: 23 }

near(unitCost({ pack_price: 17500, pack_qty: 1000 }) * 23, 402.5, 0.01)
near(recipeCost(hot({ ingredient_id: 'air', qty: 0 }).slice(1), ings), 242.76, 0.01)
near(recipeCost(cold({ ingredient_id: 'air', qty: 0 }).slice(1), ings), 564.57, 0.02)

// [kategori, harga kemasan, isi, HPP panas, HPP dingin] dari tabel 22 menu
const rows = [
  ['kopi', 80000, 1000, 1285, 1607],
  ['kopi', 30139, 350, 1334, 1656],
  ['kopi', 16000, 138, 1573, 1895],
  ['sachet', 8600, 10, 1103, 1425],
  ['sachet', 47500, 30, 1826, 2148],
  ['sachet', 49375, 24, 2300, 2622],
  ['sachet', 162900, 100, 1872, 2194],
]
for (const [category, pack_price, pack_qty, h, c] of rows) {
  ings.set('x', ing('x', pack_price, pack_qty))
  const main = { ingredient_id: 'x', qty: category === 'kopi' ? 8 : 1 }
  const extra = category === 'kopi' ? [gula] : []
  near(recipeCost([...hot(main), ...extra], ings), h)
  near(recipeCost([...cold(main), ...extra], ings), c)
}

ings.set('sopic', ing('sopic', 80000, 1000))
const menu = { id: 'm', name: 'Sopic Aceh', category: 'kopi', sell_hot: 7000, sell_cold: null }
const recipe = [...hot({ ingredient_id: 'sopic', qty: 8 }), gula].map(r => ({ ...r, serve: 'hot', menu_id: 'm' }))
const r = menuRow(menu, 'hot', recipe, ings)
near(r.margin, 81.6, 0.05)
near(r.profit, 7000 - 1285.26, 0.01)
assert.equal(menuRow(menu, 'cold', recipe, ings), null, 'tanpa harga dingin & resep dingin = tidak ada versi dingin')
assert.equal(menuRow({ ...menu, sell_hot: null }, 'hot', [], ings), null)
assert.equal(menuRow({ ...menu, sell_hot: 5000 }, 'hot', [], ings).cost, 0)
assert.deepEqual(servesOf({ category: 'makanan' }), ['hot'])
assert.equal(menuRow({ ...menu, category: 'makanan', sell_cold: 9000 }, 'cold', [], ings), null)
assert.equal(recipeCost([{ ingredient_id: 'hilang', qty: 5 }], ings), 0)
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
assert.equal(parseParams('{"app_fee":"x"}').app_fee, 1000)
assert.equal(parseParams('rusak').app_fee, 1000)

console.log('check-hpp OK')
