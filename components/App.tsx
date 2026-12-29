'use client'
import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Settings } from 'lucide-react'
import KasirTab from './tabs/KasirTab'
import PesananTab from './tabs/PesananTab'
import { useToast } from './Toast'
import { supabase } from '@/lib/supabase'
import KelolaPanel from './KelolaPanel'
import { Order } from '@/lib/types'
import { rp, UNCLAIMED_EXCLUDE } from '@/lib/utils'
import { autoReconnect, onPrinterChange, onQueuedPrinted, printLines, printResultMessage } from '@/lib/printer'
import { receiptLines } from '@/lib/receipt'
import { primeAlerts, playOrderChime, showOrderNotification } from '@/lib/notify'

type Tab = 'kasir' | 'pesanan'

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'kasir',   label: 'Pesanan Baru', icon: '➕' },
  { id: 'pesanan', label: 'Antrian',      icon: '📋' },
]

export default function App() {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('kasir')
  const [queueCount, setQueueCount] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [time, setTime] = useState('')
  const [userEmail, setUserEmail] = useState('')
  const [showKelola, setShowKelola] = useState(false)
  const [newOrderAlert, setNewOrderAlert] = useState<Order | null>(null)
  const { show: toast, node: toastNode } = useToast()

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) setUserEmail(data.user.email ?? '')
    })
  }, [])

  // Printer Bluetooth: sambung otomatis printer tersimpan, beri tahu saat putus / tersambung lagi.
  // toast lewat ref: fungsi toast berubah tiap render, efek ini cukup jalan sekali.
  const toastRef = useRef(toast)
  useEffect(() => { toastRef.current = toast })
  useEffect(() => {
    let wasConnected = false
    const off = onPrinterChange(name => {
      if (name && wasConnected === false && localStorage.getItem('printer_device')) toastRef.current(`🖨️ Printer ${name} tersambung`)
      if (!name && wasConnected && localStorage.getItem('printer_device')) toastRef.current('Printer terputus — menyambung ulang otomatis…')
      wasConnected = !!name
    })
    const offQueued = onQueuedPrinted(n => toastRef.current(`🖨️ ${n} struk yang tertunda sudah dicetak`))
    autoReconnect()
    return () => { off(); offQueued() }
  }, [])

  async function handleLogout() {
    await supabase.auth.signOut()
    router.push('/login')
    router.refresh()
  }

  useEffect(() => {
    const tick = () => {
      const n = new Date()
      setTime(n.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [])

  // Pesanan /order masuk POS saat pelanggan menekan "Sudah Bayar" (UPDATE customer_paid_at),
  // atau langsung saat dibuat bila tanpa QRIS. Satu pesanan hanya diberi tahu & dicetak sekali.
  const alerted = useRef(new Set<string>())
  useEffect(() => {
    primeAlerts()
    fetchQueueCount()
    // Pesanan yang sudah ada saat halaman dibuka tidak diumumkan ulang (ingatan alerted hilang saat refresh)
    let live = true
    // (hanya yang sudah "Sudah Bayar"; yang belum tetap harus diumumkan saat pelanggan menekannya)
    const seeded = supabase.from('orders').select('id').eq('source', 'customer').eq('status', 'open').not('customer_paid_at', 'is', null)
      .then(({ data }) => { data?.forEach(r => alerted.current.add(r.id)) })
    const arrive = async (o: Order, isUpdate: boolean) => {
      if (o.source !== 'customer' || o.status !== 'open') return
      if ('customer_paid_at' in o && !o.customer_paid_at) return   // belum "Sudah Bayar"
      if (isUpdate) {
        // UPDATE hanya dianggap "pesanan masuk" bila itu momen Sudah Bayar: belum ada tanda masalah
        // pembayaran / disajikan, dan customer_paid_at baru saja terisi (bukan perubahan lain oleh kasir)
        if (o.payment_issue_at || o.served_at) return
        if (o.customer_paid_at && Date.now() - new Date(o.customer_paid_at).getTime() > 3 * 60_000) return
      }
      await seeded
      if (!live || alerted.current.has(o.id)) return
      alerted.current.add(o.id)
      playOrderChime()
      setTimeout(async () => {
        const { data } = await supabase.from('orders').select('*, order_items(*)').eq('id', o.id).single()
        if (!data) return
        setNewOrderAlert(data)
        showOrderNotification(`🛎️ Pesanan baru #${data.queue_no ?? ''}`, `${data.customer_name} · ${rp(data.total)}${data.customer_paid_at && data.payment_method === 'QRIS' ? ' · sudah bayar QRIS, cek dana' : ''}`)
        printLines(receiptLines(data))
          .then(via => toastRef.current(printResultMessage(via, `Pesanan #${data.queue_no}`)))
          .catch(() => toastRef.current('Gagal print ke printer Bluetooth'))
      }, 800)
    }
    const sub = supabase
      .channel('open-count')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, payload => {
        fetchQueueCount()
        arrive(payload.new as Order, false)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, payload => {
        fetchQueueCount()
        arrive(payload.new as Order, true)
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'orders' }, fetchQueueCount)
      .subscribe()
    return () => { live = false; supabase.removeChannel(sub) }
  }, [])

  async function fetchQueueCount() {
    const { count } = await supabase
      .from('orders')
      .select('*', { count: 'exact', head: true })
      .or('status.eq.open,and(status.eq.paid,served_at.is.null)')
      .or(UNCLAIMED_EXCLUDE)
    setQueueCount(count ?? 0)
  }

  function handleOrderCreated() {
    setRefreshKey(k => k + 1)
    fetchQueueCount()
  }

  return (
    <div className="flex flex-col h-full max-w-[1024px] mx-auto bg-[var(--color-bg)]">
      {/* Header */}
      <header className="bg-[var(--color-brand)] text-white px-4 py-2.5 flex items-center justify-between flex-shrink-0">
        <div>
          <div className="text-[length:calc(10px*var(--fs))] font-medium tracking-[0.08em] uppercase opacity-60">Point of Sale</div>
          <div className="text-[length:calc(16px*var(--fs))] font-extrabold tracking-tight leading-tight">Kantin Mapan</div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
          <div className="text-right hidden sm:block">
            <div className="text-[length:calc(13px*var(--fs))] tabular-nums opacity-70 font-medium">{time}</div>
            <div className="text-[length:calc(10px*var(--fs))] opacity-50 truncate max-w-[calc(140px*var(--fs))]">{userEmail}</div>
          </div>
          <button
            onClick={() => setShowKelola(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 transition-colors text-[length:calc(13px*var(--fs))] font-semibold"
          >
            <Settings size={14} className="size-[calc(14px*var(--fs))]" />
            Kelola
          </button>
        </div>
      </header>

      {/* Tab bar */}
      <nav className="bg-white border-b border-[var(--color-border)] flex flex-shrink-0">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 flex items-center justify-center gap-2 py-3.5 text-[length:calc(16px*var(--fs))] relative transition-colors
              ${tab === t.id ? 'text-[var(--color-primary)] font-extrabold' : 'text-[var(--color-muted)] font-semibold'}`}
          >
            <span className="text-[length:calc(18px*var(--fs))] leading-none">{t.icon}</span>
            <span>{t.label}</span>
            {t.id === 'pesanan' && queueCount > 0 && (
              <span className="bg-[var(--color-danger)] text-white text-[length:calc(12px*var(--fs))] font-bold rounded-full min-w-[calc(22px*var(--fs))] px-1.5 py-0.5 text-center">
                {queueCount}
              </span>
            )}
            {tab === t.id && (
              <span className="absolute bottom-0 left-4 right-4 h-[3px] bg-[var(--color-primary)] rounded-t-sm" />
            )}
          </button>
        ))}
      </nav>

      {/* Content */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {tab === 'kasir'   && <KasirTab   onToast={toast} onOrderCreated={handleOrderCreated} />}
        {tab === 'pesanan' && <PesananTab onToast={toast} refreshKey={refreshKey} onOrderSettled={handleOrderCreated} />}
      </div>

      {toastNode}
      {showKelola && (
        <KelolaPanel
          onClose={() => setShowKelola(false)}
          onToast={toast}
          onLogout={handleLogout}
        />
      )}

      {newOrderAlert && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4">
          <div className="bg-[var(--color-surface)] border-[1.5px] border-[var(--color-border)] rounded-2xl p-5 w-full max-w-sm shadow-2xl">
            <div className="text-center mb-4">
              <div className="text-4xl mb-2">🛎️</div>
              <h2 className="text-[length:calc(18px*var(--fs))] font-extrabold text-[var(--color-text)]">Pesanan Baru #{newOrderAlert.queue_no}</h2>
              <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-primary)] font-bold mt-0.5">{newOrderAlert.customer_name}</p>
              {newOrderAlert.customer_paid_at && newOrderAlert.payment_method === 'QRIS' && (
                <p className="mt-2 rounded-lg bg-[var(--color-info-light)] border border-[var(--color-info)] px-3 py-2 text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-info-text)]">
                  Pelanggan sudah bayar QRIS. Cek dana masuk, lalu tekan Konfirmasi Pesanan di Antrian.
                </p>
              )}
            </div>
            <div className="bg-[var(--color-surface2)] rounded-xl p-3 mb-4 border border-[var(--color-border)]">
              {newOrderAlert.order_items?.map(i => (
                <div key={i.id} className="py-0.5">
                  <div className="flex justify-between text-[length:calc(12px*var(--fs))]">
                    <span className="text-[var(--color-text)]">{i.name} ×{i.qty}</span>
                    <span className="text-[var(--color-muted)] tabular-nums">{rp(i.price * i.qty)}</span>
                  </div>
                  {i.note && <div className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] italic ml-2">→ {i.note}</div>}
                </div>
              ))}
              <div className="flex justify-between text-[length:calc(14px*var(--fs))] font-extrabold mt-2 pt-2 border-t border-[var(--color-border)] text-[var(--color-text)]">
                <span>Total</span><span className="tabular-nums text-[var(--color-primary)]">{rp(newOrderAlert.total)}</span>
              </div>
            </div>
            <button
              onClick={() => { setNewOrderAlert(null); setShowKelola(false); setTab('pesanan') }}
              className="w-full py-2.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(13px*var(--fs))] font-bold mb-2 hover:opacity-90 transition-opacity">
              📋 Lihat di Antrian
            </button>
            <button
              onClick={() => setNewOrderAlert(null)}
              className="w-full py-2.5 rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors">
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
