// Self-check format struk. Jalankan: node scripts/check-receipt.mjs
import assert from 'node:assert/strict'
import { receiptLines, receiptText, receiptHtml, fmtReceiptDate, WIDTH } from '../lib/receipt.ts'

const ts = new Date(2026, 11, 29, 14, 5, 3).toISOString()   // 29 Des 2026 14:05:03 waktu lokal
const order = {
  queue_no: 1, created_at: ts, customer_name: 'Budi', dining_type: 'makan_ditempat',
  status: 'paid', total: 17000, paid_amount: 20000, payment_method: 'Tunai',
  order_items: [
    { name: 'Kopi Aceh', qty: 2, price: 7000, note: 'gula sedikit' },
    { name: 'Indomie Goreng Telur Spesial Pakai Sawi dan Cabe Rawit', qty: 1, price: 3000, note: null },
  ],
}
assert.equal(fmtReceiptDate(ts), '29-12-2026 14:05:03')

const rows = receiptText(receiptLines(order)).split('\n')
for (const r of rows) assert.ok(r.length <= WIDTH, `baris > ${WIDTH}: "${r}"`)
const centered = (r, s) => r === ' '.repeat(Math.floor((WIDTH - s.length) / 2)) + s
assert.ok(centered(rows[0], '#1'))                      // nomor antrian di tengah, tanpa KANTIN MAPAN
assert.ok(!rows.join('\n').includes('KANTIN MAPAN'))
assert.equal(rows[1], 'Tanggal : 29-12-2026 14:05:03')
assert.equal(rows[2], 'Nama    : Budi')
assert.equal(rows[3], 'Jenis   : Makan Di Tempat')
assert.equal(rows[4], '-'.repeat(WIDTH))
assert.equal(rows[5], '2x KOPI ACEH')
assert.equal(rows[6], '  * gula sedikit')
assert.ok(rows[7].startsWith('  @Rp 7.000') && rows[7].endsWith('Rp 14.000') && rows[7].length === WIDTH)
// nama panjang dilipat; baris lanjutan menjorok sejajar nama (3 kolom setelah "1x ")
const iMie = rows.indexOf('1x INDOMIE GORENG TELUR SPESIAL')
assert.ok(iMie > 0, rows.join('\n'))
assert.ok(rows[iMie + 1].startsWith('   PAKAI SAWI'), rows[iMie + 1])
assert.ok(rows.find(r => r.startsWith('TOTAL')).endsWith('Rp 17.000'))
assert.ok(centered(rows.at(-1), 'Terima Kasih :)'))

// Nama kosong/"Tamu" & jenis kosong → barisnya tidak ada; dibungkus
const tamu = receiptText(receiptLines({ ...order, customer_name: 'Tamu', dining_type: 'dibungkus' }))
assert.ok(!tamu.includes('Nama') && tamu.includes('Jenis   : Dibungkus'))
const kosong = receiptText(receiptLines({ ...order, customer_name: '', dining_type: null }))
assert.ok(!kosong.includes('Nama') && !kosong.includes('Jenis'))

// jumlah pilihan di dalam nama tetap "2x" setelah dikapitalkan
assert.ok(receiptText(receiptLines({ ...order, order_items: [{ name: 'Ayam (2x Tahu)', qty: 1, price: 19000 }] })).includes('1x AYAM (2x TAHU)'))
// /order sudah bayar (belum dikonfirmasi kasir)
assert.ok(receiptText(receiptLines({ ...order, status: 'open', payment_method: 'QRIS', customer_paid_at: ts })).includes('** SUDAH BAYAR (QRIS) **'))
// belum bayar
const open = receiptText(receiptLines({ ...order, status: 'open' }))
assert.ok(open.includes('** BELUM DIBAYAR **') && !open.includes('Kembali'))

// html: nomor besar, logo, escape
assert.ok(receiptHtml(receiptLines(order)).startsWith('<div class="r-big">#1</div>'))
assert.ok(receiptHtml([], 'https://x/a.png').startsWith('<img class="r-logo" src="https://x/a.png"'))
assert.ok(receiptHtml([{ t: 'left', s: '<b>' }]).includes('&lt;b&gt;'))
console.log('check-receipt OK')
