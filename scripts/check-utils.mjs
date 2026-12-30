// Self-check logika antrian & pembayaran. Jalankan: node scripts/check-utils.mjs
import assert from 'node:assert/strict'
import { inQueue, isServed, qrisAmount, kembalian, customerStage, isUnclaimed } from '../lib/utils.ts'

const now = '2026-10-12T05:00:00Z'
assert.equal(inQueue({ status: 'open', served_at: null }), true)
assert.equal(inQueue({ status: 'open', served_at: now }), true, 'disajikan tapi belum bayar tetap di antrian')
assert.equal(inQueue({ status: 'paid', served_at: null }), true, 'lunas tapi belum disajikan tetap di antrian')
assert.equal(inQueue({ status: 'paid', served_at: now }), false)
assert.equal(inQueue({ status: 'done', served_at: null }), false, "'done' lama = selesai")
assert.equal(isServed({ status: 'done', served_at: null }), true)
assert.equal(isServed({ status: 'paid', served_at: null }), false)

assert.equal(qrisAmount({ total: 47000, points_to_earn: 37, source: 'customer' }), 47037)
assert.equal(qrisAmount({ total: 47000, points_to_earn: 0, source: 'kasir' }), 47000)

assert.equal(kembalian(47000, 50000 + 20000), 23000)
assert.equal(kembalian(47000, 47000), 0)
assert.ok(kembalian(47000, 20000) < 0, 'uang kurang')

assert.equal(customerStage({ status: 'open', served_at: null, payment_issue_at: null }), 'waiting')
assert.equal(customerStage({ status: 'open', served_at: null, payment_issue_at: now }), 'issue')
assert.equal(customerStage({ status: 'paid', served_at: null, payment_issue_at: now }), 'cooking', 'lunas mengalahkan flag lama')
assert.equal(customerStage({ status: 'paid', served_at: now, payment_issue_at: null }), 'ready')
assert.equal(customerStage({ status: 'done', served_at: null }), 'ready')
// Sudah Bayar (migrasi 016)
assert.equal(customerStage({ status: 'open', served_at: null, customer_paid_at: null }), 'unpaid')
assert.equal(customerStage({ status: 'open', served_at: null, customer_paid_at: now }), 'waiting')
assert.equal(customerStage({ status: 'open', served_at: null }), 'waiting', 'sebelum migrasi: kolom tidak ada')
assert.equal(isUnclaimed({ source: 'customer', status: 'open', customer_paid_at: null }), true)
assert.equal(isUnclaimed({ source: 'customer', status: 'open', customer_paid_at: now }), false)
assert.equal(isUnclaimed({ source: 'kasir', status: 'open', customer_paid_at: null }), false)
assert.equal(isUnclaimed({ source: 'customer', status: 'open' }), false, 'sebelum migrasi')

console.log('utils OK')

// Pilihan menu + harga tambahan
{
  const { togglePick, pickedComplete, pickedLine } = await import('../lib/utils.ts')
  const groups = [
    { name: 'Level', choices: ['Sedang', 'Pedas'] },
    { name: 'Tambahan', choices: ['+ Nasi', '+ Tahu'], prices: { '+ Nasi': 3000, '+ Tahu': 2000 }, multi: true },
  ]
  let p = {}
  assert.equal(pickedComplete(groups, p), false, 'Level wajib')
  p = togglePick(p, groups[0], 'Sedang'); p = togglePick(p, groups[0], 'Pedas')
  assert.deepEqual(p.Level, ['Pedas'], 'grup biasa: satu pilihan')
  assert.equal(pickedComplete(groups, p), true, 'Tambahan tidak wajib')
  p = togglePick(p, groups[1], '+ Tahu'); p = togglePick(p, groups[1], '+ Nasi')
  const line = pickedLine({ name: 'Ayam', price: 15000 }, groups, p)
  assert.equal(line.price, 20000)
  assert.equal(line.name, 'Ayam (Pedas, + Nasi, + Tahu)', 'urutan ikut menu, bukan urutan ketuk')
  p = togglePick(p, groups[1], '+ Nasi')
  assert.equal(pickedLine({ name: 'Ayam', price: 15000 }, groups, p).price, 17000, 'ketuk lagi = batal')
  const { isOptional } = await import('../lib/utils.ts')
  assert.equal(isOptional(groups[1]), true, 'data lama multi tanpa optional = opsional')
  const one = { name: 'Minum', choices: ['Teh', 'Jeruk'], optional: true }
  let q = togglePick({}, one, 'Teh'); q = togglePick(q, one, 'Jeruk')
  assert.deepEqual(q.Minum, ['Jeruk'], 'opsional maks 1')
  assert.deepEqual(togglePick(q, one, 'Jeruk').Minum, [], 'opsional: ketuk lagi = batal')
  assert.deepEqual(togglePick(p, groups[0], 'Pedas').Level, ['Pedas'], 'wajib: ketuk lagi tetap terpilih')
  const wajibMulti = { name: 'Lauk', choices: ['A', 'B'], multi: true, optional: false }
  assert.equal(pickedComplete([wajibMulti], {}), false, 'wajib + boleh banyak tetap harus pilih')
  // Jumlah per pilihan (grup multi): + Tahu x2
  const { setPickCount, pickCount } = await import('../lib/utils.ts')
  let t = togglePick({ Level: ['Sedang'] }, groups[1], '+ Tahu')
  t = setPickCount(t, groups[1], '+ Tahu', 2)
  t = setPickCount(t, groups[1], '+ Nasi', 1)
  assert.equal(pickCount(t, groups[1], '+ Tahu'), 2)
  const tl = pickedLine({ name: 'Ayam', price: 15000 }, groups, t)
  assert.equal(tl.name, 'Ayam (Sedang, + Nasi, 2x Tahu)')
  assert.equal(tl.price, 15000 + 3000 + 2 * 2000)
  assert.equal(tl.opts.filter(o => o.c === '+ Tahu').length, 2, 'server menjumlahkan tiap entri opts')
  assert.notEqual(tl.key, pickedLine({ name: 'Ayam', price: 15000 }, groups, setPickCount(t, groups[1], '+ Tahu', 1)).key, 'jumlah beda = baris keranjang beda')
  assert.equal(pickCount(setPickCount(t, groups[1], '+ Tahu', 0), groups[1], '+ Tahu'), 0, '0 = batal')
  assert.equal(pickCount(setPickCount(t, groups[1], '+ Tahu', 99), groups[1], '+ Tahu'), 20, 'maks 20')
  assert.equal(togglePick(t, groups[1], '+ Tahu')['Tambahan'].includes('+ Tahu'), false, 'ketuk pilihan terpilih = batal semua')
  console.log('options OK')
}

{
  const { isSoldOut, stockRoom, fitCartToStock } = await import('../lib/utils.ts')
  const menu = [
    { id: 'a', name: 'Ayam', available: true, stock: 3 },
    { id: 'b', name: 'Teh', available: true, stock: null },
    { id: 'c', name: 'Kopi', available: false, stock: null },
    { id: 'd', name: 'Tahu', available: true, stock: 0 },
  ]
  assert.deepEqual(menu.map(isSoldOut), [false, false, true, true])
  const cart = [
    { cartKey: 'a1', menuId: 'a', name: 'Ayam (Pedas)', qty: 2 },
    { cartKey: 'a2', menuId: 'a', name: 'Ayam (Sedang)', qty: 2 },
    { cartKey: 'b', menuId: 'b', name: 'Teh', qty: 9 },
    { cartKey: 'c', menuId: 'c', name: 'Kopi', qty: 1 },
    { cartKey: 'x', menuId: 'x', name: 'Dihapus', qty: 1 },
  ]
  assert.equal(stockRoom(menu[0], cart), 0, 'stok 3, di keranjang 4')
  assert.equal(stockRoom(menu[0], cart, 'a2'), 1, 'kecuali baris yang sedang diubah')
  assert.equal(stockRoom(menu[1], cart), Infinity)
  assert.equal(stockRoom(menu[3], []), 0)
  const f = fitCartToStock(cart, menu)
  assert.deepEqual(f.cart.map(c => [c.cartKey, c.qty]), [['a1', 2], ['a2', 1], ['b', 9]])
  assert.deepEqual(f.removed, ['Kopi', 'Dihapus'])
  assert.deepEqual(f.reduced, ['Ayam (Sedang)'])
  assert.equal(fitCartToStock(cart.slice(2, 3), menu).cart[0], cart[2], 'tidak berubah = objek sama')
  console.log('stock OK')
}
