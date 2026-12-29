// Self-check format struk. Jalankan: node scripts/check-receipt.mjs
import assert from 'node:assert/strict'
import { receiptLines, receiptText, receiptHtml, WIDTH } from '../lib/receipt.ts'

const order = {
  status: 'paid', total: 17000, paid_amount: 20000, payment_method: 'Tunai',
  order_items: [
    { name: 'Kopi Aceh', qty: 2, price: 7000, note: 'gula sedikit' },
    { name: 'Indomie Goreng Telur Spesial Pakai Sawi dan Cabe Rawit', qty: 1, price: 3000, note: null },
  ],
}
const text = receiptText(receiptLines(order, ['Antrian #12 - Budi', '10:15 - Di Tempat']))
const rows = text.split('\n')
for (const r of rows) assert.ok(r.length <= WIDTH, `baris > ${WIDTH}: "${r}"`)
// header rata tengah
assert.equal(rows[0], ' '.repeat(10) + 'KANTIN MAPAN')
const centered = (r, s) => r === ' '.repeat(Math.floor((WIDTH - s.length) / 2)) + s
assert.ok(centered(rows[1], 'Antrian #12 - Budi'))
// nama menu rata kiri, nominal rata kanan
assert.equal(rows[4], 'Kopi Aceh')
assert.equal(rows[5], '  * gula sedikit')
assert.ok(rows[6].startsWith('  2 x Rp 7.000') && rows[6].endsWith('Rp 14.000') && rows[6].length === WIDTH)
assert.ok(rows.includes('Indomie Goreng Telur Spesial'))  // nama panjang dilipat per kata
const total = rows.find(r => r.startsWith('TOTAL'))
assert.ok(total.endsWith('Rp 17.000') && total.length === WIDTH)
assert.ok(rows.find(r => r.startsWith('Kembali')).endsWith('Rp 3.000'))
// footer rata tengah
assert.equal(rows.at(-1).trim(), 'Terima Kasih :)')
assert.ok(centered(rows.at(-1), 'Terima Kasih :)'))
// belum bayar
const open = receiptText(receiptLines({ ...order, status: 'open' }, []))
assert.ok(open.includes('** BELUM DIBAYAR **') && !open.includes('Kembali'))
assert.ok(receiptHtml([], 'https://x/a.png').startsWith('<img class="r-logo" src="https://x/a.png"'))
assert.ok(!receiptHtml([]).includes('<img'))
// html di-escape
assert.ok(receiptHtml([{ t: 'left', s: '<b>' }]).includes('&lt;b&gt;'))
console.log('check-receipt OK')
