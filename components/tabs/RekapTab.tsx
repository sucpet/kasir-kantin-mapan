'use client'
import { useState, useEffect, useCallback } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Order } from '@/lib/types'
import { rp, fmtTime, fmtDate, todayStr, shiftDate, dateKey } from '@/lib/utils'
import Modal from '@/components/Modal'
import { isConnected, printReceipt, printViaBrowser } from '@/lib/printer'

export default function RekapTab() {
  const [date, setDate] = useState(todayStr())
  const [orders, setOrders] = useState<Order[]>([])
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null)
  const [loading, setLoading] = useState(false)

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    const start = new Date(date + 'T00:00:00').toISOString()
    const end = new Date(date + 'T23:59:59').toISOString()
    const { data } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .gte('created_at', start)
      .lte('created_at', end)
      .order('created_at', { ascending: false })
    if (data) setOrders(data)
    setLoading(false)
  }, [date])

  useEffect(() => { fetchOrders() }, [fetchOrders])

  const paid = orders.filter(o => o.status === 'paid' || o.status === 'done')
  const open = orders.filter(o => o.status === 'open')
  const revenue = paid.reduce((s, o) => s + o.total, 0)
  const sumBy = (m: string | null) => paid.filter(o => (o.payment_method ?? null) === m).reduce((s, o) => s + o.total, 0)
  const byMethod = [
    { icon: '💵', label: 'Tunai', total: sumBy('Tunai') },
    { icon: '📱', label: 'QRIS', total: sumBy('QRIS') },
    { icon: '❔', label: 'Tanpa keterangan', total: revenue - sumBy('Tunai') - sumBy('QRIS') },
  ].filter((m, i) => i < 2 || m.total > 0)
  const openTotal = open.reduce((s, o) => s + o.total, 0)
  const [showAllItems, setShowAllItems] = useState(false)

  const itemMap: Record<string, { qty: number; total: number }> = {}
  paid.forEach(o => o.order_items?.forEach(i => {
    if (!itemMap[i.name]) itemMap[i.name] = { qty: 0, total: 0 }
    itemMap[i.name].qty += i.qty
    itemMap[i.name].total += i.price * i.qty
  }))
  const itemRows = Object.entries(itemMap).sort((a, b) => b[1].total - a[1].total)

  function buildReceipt(o: Order): string {
    const line = '--------------------------------'
    const jenis = o.dining_type === 'dibungkus' ? 'Dibungkus' : o.dining_type === 'makan_ditempat' ? 'Di Tempat' : '-'
    let r = `KANTIN MAPAN\n${line}\nPelanggan : ${o.customer_name}\nWaktu     : ${fmtTime(o.created_at)}\nJenis     : ${jenis}\n${line}\n`
    o.order_items?.forEach(i => { r += `${i.name}\n  ${i.qty} x ${rp(i.price).padEnd(12)}${rp(i.price * i.qty)}\n` })
    r += `${line}\nTOTAL     : ${rp(o.total)}\n`
    if (o.status === 'paid' || o.status === 'done') {
      r += `BAYAR     : ${rp(o.paid_amount ?? o.total)}\nKEMBALI   : ${rp(Math.max(0, (o.paid_amount ?? o.total) - o.total))}\n`
    } else {
      r += `STATUS    : BELUM DIBAYAR\n`
    }
    r += `${line}\n      Terima kasih! 😊`
    return r
  }

  function doPrint(o: Order) {
    const text = buildReceipt(o)
    if (isConnected()) {
      printReceipt(text).catch(() => printViaBrowser(text))
    } else {
      printViaBrowser(text)
    }
  }

  const isToday = date === todayStr()

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Tanggal: panah besar + tombol Hari ini */}
      <div className="bg-white border-b border-[var(--color-border)] px-3 py-2.5 flex-shrink-0 flex items-center gap-2">
        <button onClick={() => setDate(shiftDate(date, -1))} aria-label="Hari sebelumnya"
          className="w-12 h-12 flex-shrink-0 rounded-xl border-[1.5px] border-[var(--color-border)] bg-[var(--color-surface2)] flex items-center justify-center text-[var(--color-text)] active:scale-95">
          <ChevronLeft size={24} />
        </button>
        <label className="flex-1 min-w-0 relative text-center cursor-pointer">
          <div className="text-[length:calc(16px*var(--fs))] font-extrabold leading-tight">{fmtDate(date)}</div>
          <div className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)]">📅 tekan untuk pilih tanggal</div>
          <input type="date" value={date} max={todayStr()} onChange={e => e.target.value && setDate(e.target.value)}
            className="absolute inset-0 opacity-0 cursor-pointer" />
        </label>
        <button onClick={() => !isToday && setDate(shiftDate(date, 1))} disabled={isToday} aria-label="Hari berikutnya"
          className="w-12 h-12 flex-shrink-0 rounded-xl border-[1.5px] border-[var(--color-border)] bg-[var(--color-surface2)] flex items-center justify-center text-[var(--color-text)] disabled:opacity-30 active:scale-95">
          <ChevronRight size={24} />
        </button>
        {!isToday && (
          <button onClick={() => setDate(todayStr())}
            className="h-12 px-4 flex-shrink-0 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(14px*var(--fs))] font-bold">
            Hari ini
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 pb-8">
        {!loading && orders.length > 0 && (
          <div className="mb-5">
            <div className="rounded-2xl bg-[var(--color-surface)] border-[1.5px] border-[var(--color-primary)] p-4 mb-2 text-center">
              <div className="text-[length:calc(14px*var(--fs))] font-bold text-[var(--color-muted)]">Hasil jualan</div>
              <div className="text-[length:calc(30px*var(--fs))] font-extrabold tabular-nums text-[var(--color-primary)] leading-tight">{rp(revenue)}</div>
              <div className="text-[length:calc(14px*var(--fs))] text-[var(--color-muted)]">dari {paid.length} pesanan lunas</div>
            </div>
            <div className={`grid gap-2 ${byMethod.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {byMethod.map(m => (
                <div key={m.label} className="rounded-xl bg-[var(--color-surface)] border border-[var(--color-border)] p-3 text-center">
                  <div className="text-[length:calc(14px*var(--fs))] font-bold text-[var(--color-muted)]">{m.icon} {m.label}</div>
                  <div className="text-[length:calc(18px*var(--fs))] font-extrabold tabular-nums">{rp(m.total)}</div>
                </div>
              ))}
            </div>
            {open.length > 0 && (
              <div className="mt-2 rounded-xl bg-[var(--color-accent-light)] border border-[var(--color-accent)] px-4 py-3 text-[length:calc(15px*var(--fs))] font-bold text-[var(--color-accent-text)]">
                ⏳ {open.length} pesanan belum dibayar ({rp(openTotal)})
              </div>
            )}
          </div>
        )}

        {loading && (
          <div className="text-center py-8 text-[var(--color-muted)] text-[length:calc(13px*var(--fs))]">Memuat...</div>
        )}

        {!loading && orders.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 gap-2 text-[var(--color-muted)]">
            <span className="text-4xl">📊</span>
            <span className="text-[length:calc(16px*var(--fs))] font-bold text-[var(--color-text)]">Belum ada penjualan</span>
            <span className="text-[length:calc(14px*var(--fs))]">Tidak ada data untuk {fmtDate(date).split(' — ')[0]}</span>
          </div>
        )}

        {!loading && itemRows.length > 0 && (
          <div className="mb-4">
            <div className="text-[length:calc(16px*var(--fs))] font-extrabold mb-2 px-0.5">🍽️ Menu terlaris</div>
            {(showAllItems ? itemRows : itemRows.slice(0, 5)).map(([name, d], i) => (
              <div key={name} className="bg-white border border-[var(--color-border)] rounded-xl px-4 py-2.5 flex items-center gap-3 mb-1.5">
                <span className="w-6 text-[length:calc(14px*var(--fs))] font-bold text-[var(--color-muted)] tabular-nums">{i + 1}.</span>
                <span className="flex-1 min-w-0 text-[length:calc(15px*var(--fs))] font-semibold">{name}</span>
                <span className="text-[length:calc(14px*var(--fs))] text-[var(--color-muted)] tabular-nums whitespace-nowrap">{d.qty} terjual</span>
                <span className="text-[length:calc(15px*var(--fs))] font-extrabold tabular-nums whitespace-nowrap">{rp(d.total)}</span>
              </div>
            ))}
            {itemRows.length > 5 && (
              <button onClick={() => setShowAllItems(v => !v)}
                className="w-full py-2.5 rounded-xl border border-[var(--color-border)] text-[length:calc(14px*var(--fs))] font-bold text-[var(--color-muted)]">
                {showAllItems ? 'Tampilkan 5 teratas saja' : `Lihat semua ${itemRows.length} menu`}
              </button>
            )}
          </div>
        )}

        {!loading && orders.length > 0 && (
          <div>
            <div className="text-[length:calc(16px*var(--fs))] font-extrabold mb-1 px-0.5">🧾 Daftar pesanan</div>
            <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] mb-2 px-0.5">Tekan pesanan untuk lihat struk.</p>
            {orders.map(o => (
              <div key={o.id}
                className="bg-white border border-[var(--color-border)] rounded-xl px-4 py-3 flex items-center gap-3 mb-1.5 cursor-pointer hover:bg-[var(--color-surface2)] transition-colors"
                onClick={() => setReceiptOrder(o)}>
                <div className="flex-1">
                  <div className="text-[length:calc(15px*var(--fs))] font-bold">{o.customer_name}</div>
                  <div className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] tabular-nums">{fmtTime(o.created_at)} · {o.order_items?.reduce((s, i) => s + i.qty, 0)} item</div>
                </div>
                <div className="text-right">
                  <div className="flex items-center justify-end gap-1 mb-0.5">
                    <span className={`inline-block text-[length:calc(12px*var(--fs))] font-bold px-2 py-0.5 rounded-full ${(o.status === 'paid' || o.status === 'done') ? 'bg-[var(--color-success-light)] text-[var(--color-success-text)]' : 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)]'}`}>
                      {o.status === 'done' ? 'Selesai' : o.status === 'paid' ? 'Lunas' : 'Belum bayar'}
                    </span>
                    {o.payment_method && (
                      <span className="inline-block text-[length:calc(12px*var(--fs))] font-bold px-2 py-0.5 rounded-full bg-[var(--color-surface2)] text-[var(--color-muted)] border border-[var(--color-border)]">
                        {o.payment_method}
                      </span>
                    )}
                  </div>
                  <div className={`text-[length:calc(16px*var(--fs))] font-extrabold tabular-nums ${(o.status === 'paid' || o.status === 'done') ? 'text-[var(--color-success-text)]' : 'text-[var(--color-accent-text)]'}`}>
                    {rp(o.total)}
                  </div>
                  {o.source === 'customer' && (o.status === 'paid' || o.status === 'done') && (
                    <div className="text-[length:calc(12px*var(--fs))] text-[var(--color-info-text)] tabular-nums mt-0.5">
                      📱 QRIS {rp(o.total + o.points_to_earn)}
                      {o.pending_redeem > 0 && ` · −${rp(o.pending_redeem)} poin`}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {receiptOrder && (
        <Modal onClose={() => setReceiptOrder(null)}>
          <h2 className="text-[length:calc(16px*var(--fs))] font-extrabold text-center mb-4">🧾 Struk Pesanan</h2>
          <pre className="font-mono text-[length:calc(13px*var(--fs))] leading-relaxed bg-[var(--color-surface2)] border border-dashed border-[var(--color-border)] rounded-lg p-3 overflow-x-auto whitespace-pre">
            {buildReceipt(receiptOrder)}
          </pre>
          <button onClick={() => doPrint(receiptOrder)} className="w-full py-3.5 rounded-xl text-[length:calc(16px*var(--fs))] font-extrabold bg-[var(--color-primary)] text-[var(--color-on-primary)] mt-3 hover:bg-[var(--color-primary-mid)] transition-colors">
            🖨️ Cetak struk
          </button>
          <button onClick={() => setReceiptOrder(null)} className="w-full py-3 rounded-xl text-[length:calc(15px*var(--fs))] font-bold bg-[var(--color-surface2)] border border-[var(--color-border)] text-[var(--color-muted)] mt-2 hover:text-[var(--color-text)] transition-colors">
            Tutup
          </button>
        </Modal>
      )}

    </div>
  )
}
