// Struk: nomor antrian besar di tengah, info (Tanggal/Nama/Jenis) rata kiri,
// nama menu rata kiri, nominal rata kanan, footer rata tengah.
// Satu sumber baris dipakai untuk teks ESC/POS (printer Bluetooth, 32 kolom) dan HTML (cetak browser).
import type { Order } from './types'

// sama dengan rp() di lib/utils; ditulis ulang agar file ini bisa dites langsung dengan node
const rp = (n: number) => 'Rp ' + Number(n).toLocaleString('id-ID')

export const WIDTH = 32

export type ReceiptLine =
  | { t: 'center'; s: string; bold?: boolean }
  | { t: 'left'; s: string; indent?: boolean; bold?: boolean; tall?: boolean; hang?: number }  // tall: tinggi 2× (lebar tetap, 32 kolom); hang: baris lanjutan menjorok n kolom
  | { t: 'lr'; l: string; r: string; bold?: boolean }
  | { t: 'big'; s: string }              // huruf 2× + tebal, rata tengah (nomor antrian)
  | { t: 'kv'; k: string; v: string }     // "Tanggal : 29-12-2026 14:05:33"
  | { t: 'rule' }

const KEY_W = 7   // lebar label terpanjang ("Tanggal") agar titik dua sejajar
const pad2 = (n: number) => String(n).padStart(2, '0')

// DD-MM-YYYY HH:MM:SS, waktu lokal
export function fmtReceiptDate(ts: string): string {
  const d = new Date(ts)
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

const JENIS: Record<string, string> = { makan_ditempat: 'Makan Di Tempat', dibungkus: 'Dibungkus' }

const isPaid = (o: Pick<Order, 'status'>) => o.status === 'paid' || o.status === 'done'

// Header: #nomor, lalu Tanggal; Nama & Jenis hanya dicetak bila ada isinya
export function receiptLines(o: Order): ReceiptLine[] {
  const out: ReceiptLine[] = [{ t: 'big', s: `#${o.queue_no ?? '-'}` }]
  out.push({ t: 'kv', k: 'Tanggal', v: fmtReceiptDate(o.created_at) })
  const nama = o.customer_name?.trim()
  if (nama && nama !== 'Tamu') out.push({ t: 'kv', k: 'Nama', v: nama })
  const jenis = o.dining_type ? JENIS[o.dining_type] : undefined
  if (jenis) out.push({ t: 'kv', k: 'Jenis', v: jenis })
  out.push({ t: 'rule' })
  for (const i of o.order_items ?? []) {
    // "2x KOPI ACEH" (kapital, jumlah di depan), lalu "@Rp 7.000 ... Rp 14.000"
    const qty = `${i.qty}x `
    // kapital, tapi jumlah pilihan tetap "2x" (x kecil) seperti jumlah menu
    const name = i.name.toLocaleUpperCase('id-ID').replace(/\b(\d+)X\b/g, '$1x')
    out.push({ t: 'left', s: qty + name, bold: true, tall: true, hang: qty.length })
    if (i.note) out.push({ t: 'left', s: `* ${i.note}`, indent: true, bold: true })
    out.push({ t: 'lr', l: `  @${rp(i.price)}`, r: rp(i.price * i.qty) })
  }
  out.push({ t: 'rule' })
  out.push({ t: 'lr', l: 'TOTAL', r: rp(o.total), bold: true })
  if (isPaid(o)) {
    const paid = o.paid_amount ?? o.total
    out.push({ t: 'lr', l: 'Bayar', r: rp(paid) })
    out.push({ t: 'lr', l: 'Kembali', r: rp(Math.max(0, paid - o.total)) })
    if (o.payment_method) out.push({ t: 'lr', l: 'Metode', r: o.payment_method })
  } else if (o.customer_paid_at && o.payment_method === 'QRIS') {
    // pesanan /order: pelanggan sudah menekan "Sudah Bayar", kasir belum mengecek dana
    out.push({ t: 'center', s: '** SUDAH BAYAR (QRIS) **', bold: true })
  } else {
    out.push({ t: 'center', s: '** BELUM DIBAYAR **', bold: true })
  }
  out.push({ t: 'rule' })
  out.push({ t: 'center', s: 'Terima Kasih :)' })
  return out
}

// Pecah teks panjang per kata agar muat di lebar kolom
function wrap(s: string, w: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const word of s.split(/\s+/).filter(Boolean)) {
    if (word.length > w) {
      if (cur) { lines.push(cur); cur = '' }
      for (let i = 0; i < word.length; i += w) lines.push(word.slice(i, i + w))
      continue
    }
    if (!cur) cur = word
    else if (cur.length + 1 + word.length <= w) cur += ' ' + word
    else { lines.push(cur); cur = word }
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

export function receiptText(lines: ReceiptLine[], w = WIDTH): string {
  const out: string[] = []
  for (const ln of lines) {
    if (ln.t === 'rule') out.push('-'.repeat(w))
    else if (ln.t === 'big') out.push(' '.repeat(Math.max(0, Math.floor((w - ln.s.length) / 2))) + ln.s)
    else if (ln.t === 'kv') {
      const head = `${ln.k.padEnd(KEY_W)} : `
      wrap(ln.v, w - head.length).forEach((s, i) => out.push((i ? ' '.repeat(head.length) : head) + s))
    }
    else if (ln.t === 'center') for (const s of wrap(ln.s, w)) out.push(' '.repeat(Math.floor((w - s.length) / 2)) + s)
    else if (ln.t === 'left') {
      const pad = ln.indent ? '  ' : ''
      const hang = ' '.repeat(ln.hang ?? 0)
      const [first, ...rest] = wrap(ln.s, w - pad.length)
      out.push(pad + first)
      // baris lanjutan sejajar dengan nama (setelah "2x "), bukan dengan angka
      if (rest.length) for (const s of wrap(rest.join(' '), w - pad.length - hang.length)) out.push(pad + hang + s)
    } else {
      const gap = w - ln.l.length - ln.r.length
      if (gap >= 1) out.push(ln.l + ' '.repeat(gap) + ln.r)
      else { out.push(...wrap(ln.l, w)); out.push(ln.r.padStart(w)) }
    }
  }
  return out.join('\n')
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function receiptHtml(lines: ReceiptLine[], logoUrl: string | null = null): string {
  const logo = logoUrl ? `<img class="r-logo" src="${esc(logoUrl).replace(/"/g, '&quot;')}" alt="">` : ''
  return logo + lines.map(ln => {
    if (ln.t === 'rule') return '<div class="r-rule"></div>'
    if (ln.t === 'big') return `<div class="r-big">${esc(ln.s)}</div>`
    if (ln.t === 'kv') return `<div class="r-kv"><span>${esc(ln.k)}</span><span>:</span><span>${esc(ln.v)}</span></div>`
    if (ln.t === 'center') return `<div class="r-center${ln.bold ? ' r-bold' : ''}">${esc(ln.s)}</div>`
    if (ln.t === 'left') {
      const hang = ln.hang ? ` style="padding-left:${ln.hang}ch;text-indent:-${ln.hang}ch"` : ''
      return `<div class="r-left${ln.indent ? ' r-indent' : ''}${ln.bold ? ' r-bold' : ''}${ln.tall ? ' r-tall' : ''}"${hang}>${esc(ln.s)}</div>`
    }
    return `<div class="r-lr${ln.bold ? ' r-bold' : ''}"><span>${esc(ln.l.trim())}</span><span>${esc(ln.r)}</span></div>`
  }).join('')
}
