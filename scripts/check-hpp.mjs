// Self-check HPP & simulasi voucher terhadap angka di dokumen konteks. Jalankan: node scripts/check-hpp.mjs
import assert from 'node:assert/strict'
import { DEFAULT_PARAMS as P, hpp, materialCost, margin, overheadHot, overheadCold, sugarCost, simulate, voucherTarget, voucherDiscount, fillSuggestions, restockList, parseParams } from '../lib/hpp.ts'

const near = (a, b, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`)

near(sugarCost(P), 402.5, 0.01)
near(overheadHot(P), 242.76, 0.01)
near(overheadCold(P), 564.57, 0.02)

// [kategori, harga kemasan, isi, modal, HPP panas, HPP dingin] dari tabel 22 menu
const rows = [
  ['kopi', 80000, 1000, 640, 1285, 1607],
  ['kopi', 30139, 350, 689, 1334, 1656],
  ['kopi', 16000, 138, 928, 1573, 1895],
  ['sachet', 8600, 10, 860, 1103, 1425],
  ['sachet', 47500, 30, 1583, 1826, 2148],
  ['sachet', 49375, 24, 2057, 2300, 2622],
  ['sachet', 162900, 100, 1629, 1872, 2194],
]
for (const [category, pack_price, pack_qty, m, h, c] of rows) {
  const prod = { category, pack_price, pack_qty }
  near(materialCost(prod, P), m)
  near(hpp(prod, P, 'hot'), h)
  near(hpp(prod, P, 'cold'), c)
}
near(margin(7000, hpp({ category: 'kopi', pack_price: 80000, pack_qty: 1000 }, P, 'hot')), 81.6, 0.05)
assert.equal(hpp({ category: 'makanan', pack_price: 15100, pack_qty: 5 }, P, 'hot'), 3020)
assert.equal(hpp({ category: 'makanan', pack_price: 15100, pack_qty: 5 }, P, 'cold'), null)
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

assert.equal(parseParams('{"coffee_g":10,"ice":"x"}').coffee_g, 10)
assert.equal(parseParams('{"coffee_g":10,"ice":"x"}').ice, P.ice)
assert.equal(parseParams('rusak').app_fee, 1000)

console.log('check-hpp OK')
