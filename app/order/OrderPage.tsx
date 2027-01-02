'use client'
import { useState, useEffect, useRef } from 'react'
import { LogOut, Minus, Plus } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { MenuItem, MenuOption, Order } from '@/lib/types'
import ConfirmModal from '@/components/ConfirmModal'
import { rp, orderSum, fmtTime, customerStage, CustomerStage, groupHint, Picked, togglePick, pickedComplete, pickedLine, isSoldOut, stockRoom, fitCartToStock } from '@/lib/utils'

type CartItem = {
  menuId: string
  cartKey: string
  name: string
  price: number
  qty: number
  note: string
  opts?: { g: string; c: string }[]
}

type Customer = { name: string; points: number }

const SESSION_KEY = 'kantin_order_session'
const SESSION_TTL = 5 * 60 * 1000
const CART_KEY = 'kantin_order_cart'

type StoredSession = { phone: string; token: string; name: string; points: number; loginAt: number }
type LoginResult = { status: string; token?: string; name?: string; points?: number; remaining?: number }

const PIN_RE = /^[0-9]{6}$/

const fmtClock = (d: Date) => d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

type Progress = { status: string; served_at: string | null; payment_issue_at: string | null; queue_no: number | null; customer_paid_at?: string | null }
const NEW_PROGRESS: Progress = { status: 'open', served_at: null, payment_issue_at: null, queue_no: null }

const STAGE: Record<CustomerStage, { icon: string; title: string; sub: string; badge: string; box: string; text: string; pill: string }> = {
  unpaid: {
    icon: '💳', title: 'Menunggu Pembayaranmu', badge: '💳 Belum dibayar',
    sub: 'Bayar lewat QRIS di bawah, lalu tekan "Sudah Bayar". Pesanan belum dikirim ke kasir.',
    box: 'bg-[var(--color-accent-light)] border-[var(--color-accent)]', text: 'text-[var(--color-accent-text)]',
    pill: 'bg-[var(--color-accent-light)] text-[var(--color-accent-text)]',
  },
  issue: {
    icon: '⚠️', title: 'Pembayaran Belum Diterima', badge: '⚠️ Pembayaran belum diterima',
    sub: 'Cek aplikasi bank/e-wallet kamu, lalu tunjukkan bukti bayar ke kasir.',
    box: 'bg-[var(--color-danger-light)] border-[var(--color-danger)]', text: 'text-[var(--color-danger-text)]',
    pill: 'bg-[var(--color-danger-light)] text-[var(--color-danger-text)]',
  },
  waiting: {
    icon: '⏳', title: 'Menunggu Konfirmasi Kasir', badge: '⏳ Menunggu konfirmasi',
    sub: 'Kasir sedang mengecek pembayaranmu...',
    box: 'bg-[var(--color-surface2)] border-[var(--color-border)]', text: 'text-[var(--color-text)]',
    pill: 'bg-[var(--color-accent-light)] text-[var(--color-accent)]',
  },
  cooking: {
    icon: '🍳', title: 'Sedang Dibuat...', badge: '🍳 Sedang dibuat',
    sub: 'Pembayaran sudah diterima',
    box: 'bg-[var(--color-info-light)] border-[var(--color-info)]', text: 'text-[var(--color-info-text)]',
    pill: 'bg-[var(--color-info-light)] text-[var(--color-info-text)]',
  },
  ready: {
    icon: '🎉', title: 'Pesanan Siap! Silakan Diambil', badge: '✅ Selesai',
    sub: 'Terima kasih sudah menunggu!',
    box: 'bg-[var(--color-success-light)] border-[var(--color-success)]', text: 'text-[var(--color-success-text)]',
    pill: 'bg-[var(--color-success-light)] text-[var(--color-success-text)]',
  },
}

// - [angka] + ; angka bisa diketik. Tombol - di angka 1 memanggil onChange(0) (hapus), kecuali min=1.
function QtyInput({ value, onChange, min = 0, max = Infinity }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const [draft, setDraft] = useState<string | null>(null)
  const btn = 'w-8 h-8 flex-shrink-0 rounded-full border-[1.5px] border-[var(--color-border)] flex items-center justify-center transition-colors disabled:opacity-40'
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label="Kurangi" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}
        className={`${btn} text-[var(--color-muted)] hover:border-[var(--color-danger)] hover:text-[var(--color-danger-text)]`}>
        <Minus size={11} className="size-[calc(11px*var(--fs))]" strokeWidth={3} />
      </button>
      <input type="text" inputMode="numeric" aria-label="Jumlah"
        value={draft ?? String(value)}
        onFocus={e => e.target.select()}
        onChange={e => {
          const d = e.target.value.replace(/\D/g, '').slice(0, 3)
          setDraft(d)
          if (Number(d) >= 1) onChange(Math.min(max, Number(d)))
        }}
        onBlur={() => setDraft(null)}
        className="w-[calc(40px*var(--fs))] py-1 text-center rounded-lg border-[1.5px] border-[var(--color-border)] bg-transparent text-[length:calc(14px*var(--fs))] font-extrabold tabular-nums text-[var(--color-text)] outline-none focus:border-[var(--color-primary)]" />
      <button type="button" aria-label="Tambah" onClick={() => onChange(value + 1)} disabled={value >= max}
        className={`${btn} text-[var(--color-primary)] hover:bg-[var(--color-primary)] hover:text-[var(--color-on-primary)]`}>
        <Plus size={11} className="size-[calc(11px*var(--fs))]" strokeWidth={3} />
      </button>
    </div>
  )
}

function getStoredSession(): StoredSession | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const s: StoredSession = JSON.parse(raw)
    if (Date.now() - s.loginAt >= SESSION_TTL) {
      sessionStorage.removeItem(SESSION_KEY)
      return null
    }
    return s
  } catch { return null }
}

function saveSession(phone: string, token: string, customer: Customer) {
  const loginAt = getStoredSession()?.loginAt ?? Date.now()
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({
    phone, token, name: customer.name, points: customer.points, loginAt,
  }))
}

function clearSession() {
  sessionStorage.removeItem(SESSION_KEY)
}

export default function OrderPage() {
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [activeCat, setActiveCat] = useState('Semua')
  const [cart, setCart] = useState<CartItem[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(CART_KEY) ?? '[]') } catch { return [] }
  })
  const [search, setSearch] = useState('')
  const [showCart, setShowCart] = useState(false)
  const [optionItem, setOptionItem] = useState<MenuItem | null>(null)
  const [pendingOpts, setPendingOpts] = useState<Picked>({})
  const [pendingQty, setPendingQty] = useState(1)
  const [pendingNote, setPendingNote] = useState('')
  const [ask, setAsk] = useState<{ title: string; message?: string; label: string; run: () => void; danger?: boolean } | null>(null)
  const [paying, setPaying] = useState(false)
  const [editKey, setEditKey] = useState<string | null>(null)  // baris keranjang yang sedang diubah
  const [customerName, setCustomerName] = useState(() => getStoredSession()?.name ?? '')
  const [nameError, setNameError] = useState(false)
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [qrisImageUrl, setQrisImageUrl] = useState('')
  const [lastOrderName, setLastOrderName] = useState('')
  const [lastOriginalTotal, setLastOriginalTotal] = useState(0)
  const [lastSafeRedeem, setLastSafeRedeem] = useState(0)
  const [lastOrderTotal, setLastOrderTotal] = useState(0)
  const [lastOrderItems, setLastOrderItems] = useState<CartItem[]>([])
  const [paymentSuffix, setPaymentSuffix] = useState(0)
  // Auth
  const [authStep, setAuthStep] = useState<'login' | 'pin' | 'register' | 'done'>(() => getStoredSession()?.token ? 'done' : 'login')
  const [pinMode, setPinMode] = useState<'enter' | 'create'>('enter')
  const [pin, setPin] = useState('')
  const [pinConfirm, setPinConfirm] = useState('')
  const [pinError, setPinError] = useState('')
  const [token, setToken] = useState(() => getStoredSession()?.token ?? '')
  const [loginPhone, setLoginPhone] = useState('')
  const [loginError, setLoginError] = useState('')
  const [registerName, setRegisterName] = useState('')
  const [registerPhone, setRegisterPhone] = useState('')
  const [registerError, setRegisterError] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  // Loyalty points
  const [phone, setPhone] = useState(() => getStoredSession()?.token ? getStoredSession()!.phone : '')
  const [customer, setCustomer] = useState<Customer | null>(() => {
    const s = getStoredSession()
    return s?.token ? { name: s.name, points: s.points } : null
  })
  const [redeemAmt, setRedeemAmt] = useState(0)
  const [lastPointsEarned, setLastPointsEarned] = useState(0)
  const [lastPointsTotal, setLastPointsTotal] = useState(0)
  const [lastHadPhone, setLastHadPhone] = useState(false)
  const [orderId, setOrderId] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress>(NEW_PROGRESS)
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const stage = customerStage(progress)
  // Status berubah (mis. pembayaran belum diterima / pesanan siap) → naik ke atas agar kotak status terlihat
  const statusScrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    statusScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [stage])
  const [diningType, setDiningType] = useState<'makan_ditempat' | 'dibungkus' | null>(null)
  const [diningError, setDiningError] = useState(false)
  const [activeTab, setActiveTab] = useState<'menu' | 'riwayat'>('menu')
  const [orderHistory, setOrderHistory] = useState<Order[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [reorderMsg, setReorderMsg] = useState('')
  const [stockMsg, setStockMsg] = useState('')
  const stockMsgTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cartRef = useRef<CartItem[]>([])

  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    const t = p.get('table')
    if (t) setCustomerName(t)
    loadMenu()
    // Menu bisa habis selagi halaman terbuka → perbarui berkala & saat kembali ke halaman
    const iv = setInterval(() => loadMenu(), 30000)
    const onFocus = () => { if (document.visibilityState === 'visible') loadMenu() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    supabase.from('settings').select('value').eq('key', 'qris_image_url').maybeSingle()
      .then(({ data }) => { if (data?.value) setQrisImageUrl(data.value) })
    return () => {
      clearInterval(iv)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [])

  useEffect(() => {
    cartRef.current = cart
    try { sessionStorage.setItem(CART_KEY, JSON.stringify(cart)) } catch {}
  }, [cart])

  // Poll progres (anon tidak bisa subscribe realtime ke tabel orders karena RLS)
  async function pollProgress() {
    if (!orderId) return
    const { data } = await supabase.rpc('order_progress', { p_order_id: orderId })
    if (!data) return
    setLastSync(new Date())
    const next = data as Progress
    if (JSON.stringify(next) === JSON.stringify(progress)) return
    setProgress(next)
    if (progress.status === 'open' && next.status !== 'open' && token) {
      const { data: me } = await supabase.rpc('customer_me', { p_token: token })
      if (me) {
        setCustomer(prev => {
          const updated = prev ? { ...prev, points: me.points } : null
          if (updated) saveSession(phone, token, updated)
          return updated
        })
        setLastPointsTotal(me.points)
      }
    }
  }

  useEffect(() => {
    if (!submitted || !orderId || stage === 'ready') return
    const t = setInterval(pollProgress, 5000)
    return () => clearInterval(t)
  }, [submitted, orderId, progress]) // eslint-disable-line react-hooks/exhaustive-deps

  // Browser HP bisa menghentikan timer saat layar mati / pindah app: cek langsung saat halaman terlihat lagi
  const refreshNow = useRef(() => {})
  refreshNow.current = () => {
    if (submitted && stage !== 'ready') pollProgress()
    if (activeTab === 'riwayat') fetchHistory(true)
  }
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') refreshNow.current() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    window.addEventListener('pageshow', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.removeEventListener('pageshow', onVisible)
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'riwayat' && phone) fetchHistory()
  }, [activeTab, phone]) // eslint-disable-line react-hooks/exhaustive-deps

  // Riwayat ikut update selama masih ada pesanan yang belum selesai
  const historyHasActive = orderHistory.some(o => customerStage(o) !== 'ready')
  useEffect(() => {
    if (activeTab !== 'riwayat' || !historyHasActive) return
    const t = setInterval(() => fetchHistory(true), 5000)
    return () => clearInterval(t)
  }, [activeTab, historyHasActive, token]) // eslint-disable-line react-hooks/exhaustive-deps

  function logout() {
    clearSession()
    setAuthStep('login')
    setPhone('')
    setToken('')
    setCustomer(null)
    setLoginPhone('')
    setRedeemAmt(0)
    setCart([])
    setSubmitted(false)
    setOrderId(null)
    setOrderHistory([])
    setActiveTab('menu')
    setCustomerName('')
  }

  // Session expires 5 minutes after login — show login screen again, no page reload
  useEffect(() => {
    if (authStep !== 'done') return
    const timer = setTimeout(logout, SESSION_TTL)
    return () => clearTimeout(timer)
  }, [authStep])

  function normalizePhone(raw: string): string {
    let d = raw.replace(/\D/g, '')
    if (d.startsWith('62')) d = '0' + d.slice(2)
    if (d.startsWith('8')) d = '0' + d
    return d
  }

  async function handleLogin() {
    const norm = normalizePhone(loginPhone)
    if (!norm.startsWith('08') || norm.length < 10) {
      setLoginError('Format nomor tidak valid (cth: 08123456789)')
      return
    }
    setAuthLoading(true)
    setLoginError('')
    const { data, error } = await supabase.rpc('customer_check', { p_phone: norm })
    setAuthLoading(false)
    if (error) { setLoginError('Terjadi kesalahan. Coba lagi.'); return }
    setPin('')
    setPinConfirm('')
    if (data === 'not_found') {
      setRegisterPhone(norm)
      setRegisterName('')
      setRegisterError('')
      setAuthStep('register')
      return
    }
    setPinMode(data === 'needs_pin' ? 'create' : 'enter')
    setPinError('')
    setAuthStep('pin')
  }

  function finishLogin(norm: string, r: LoginResult) {
    const c = { name: r.name ?? '', points: r.points ?? 0 }
    clearSession()
    saveSession(norm, r.token!, c)
    setPhone(norm)
    setToken(r.token!)
    setCustomer(c)
    setCustomerName(c.name)
    setPin('')
    setPinConfirm('')
    setAuthStep('done')
  }

  async function handlePin() {
    if (!PIN_RE.test(pin)) { setPinError('PIN harus 6 angka'); return }
    if (pinMode === 'create' && pin !== pinConfirm) { setPinError('Konfirmasi PIN tidak sama'); return }
    const norm = normalizePhone(loginPhone)
    setAuthLoading(true)
    setPinError('')
    const { data, error } = await supabase.rpc('customer_login', { p_phone: norm, p_pin: pin })
    setAuthLoading(false)
    const r = data as LoginResult | null
    if (error || !r) { setPinError('Terjadi kesalahan. Coba lagi.'); return }
    if (r.status === 'ok') { finishLogin(norm, r); return }
    setPin('')
    if (r.status === 'wrong_pin') setPinError(`PIN salah. Sisa ${r.remaining} percobaan.`)
    else if (r.status === 'locked') setPinError('Terlalu banyak percobaan. Coba lagi dalam 15 menit, atau minta kasir reset PIN.')
    else if (r.status === 'not_found') setAuthStep('login')
    else setPinError('PIN harus 6 angka')
  }

  async function handleRegister() {
    const norm = normalizePhone(registerPhone)
    if (!registerName.trim()) { setRegisterError('Nama wajib diisi'); return }
    if (!norm.startsWith('08') || norm.length < 10) { setRegisterError('Format nomor tidak valid (cth: 08123456789)'); return }
    if (!PIN_RE.test(pin)) { setRegisterError('PIN harus 6 angka'); return }
    if (pin !== pinConfirm) { setRegisterError('Konfirmasi PIN tidak sama'); return }
    setAuthLoading(true)
    setRegisterError('')
    const { data, error } = await supabase.rpc('customer_register', { p_phone: norm, p_name: registerName.trim(), p_pin: pin })
    setAuthLoading(false)
    if (error || !data) { setRegisterError('Nomor sudah terdaftar atau terjadi kesalahan'); return }
    finishLogin(norm, data as LoginResult)
  }

  function flashStock(msg: string) {
    setStockMsg(msg)
    if (stockMsgTimer.current) clearTimeout(stockMsgTimer.current)
    stockMsgTimer.current = setTimeout(() => setStockMsg(''), 5000)
  }

  // Keranjang disesuaikan dengan stok terbaru. Kembalikan true bila ada yang berubah.
  function fitCart(items: CartItem[], latest: MenuItem[]): boolean {
    const fit = fitCartToStock(items, latest)
    if (!fit.removed.length && !fit.reduced.length) return false
    setCart(fit.cart)
    flashStock([
      fit.removed.length ? `Maaf, sudah habis: ${fit.removed.join(', ')}` : '',
      fit.reduced.length ? `Stok tinggal sedikit, jumlah dikurangi: ${fit.reduced.join(', ')}` : '',
    ].filter(Boolean).join('. '))
    return true
  }

  async function loadMenu(): Promise<MenuItem[] | null> {
    const { data } = await supabase
      .from('menu_items')
      .select('*')
      .eq('available', true)
      .order('category')
      .order('name')
    if (!data) return null
    setMenu(data)
    setCategories([...new Set(data.map((i: MenuItem) => i.category))])
    fitCart(cartRef.current, data)
    return data
  }

  function isHabis(item: MenuItem): boolean {
    return isSoldOut(item)
  }

  function tapped(item: MenuItem) {
    if (isHabis(item)) return
    if (stockRoom(item, cart) <= 0) { flashStock(`Stok ${item.name} tinggal ${item.stock}, semua sudah di keranjang`); return }
    const opts = item.options ?? []
    if (opts.length > 0) {
      openSheet(item)
    } else {
      doAddToCart(item, {})
    }
  }

  function doAddToCart(item: MenuItem, picked: Picked, qty = 1) {
    qty = Math.min(qty, stockRoom(item, cartRef.current))
    if (qty <= 0) return
    const line = pickedLine(item, item.options ?? [], picked)
    const cartKey = line.key ? `${item.id}::${line.key}` : item.id
    setCart(prev => {
      const ex = prev.find(c => c.cartKey === cartKey)
      if (ex) return prev.map(c => c.cartKey === cartKey ? { ...c, qty: c.qty + qty } : c)
      return [...prev, { menuId: item.id, cartKey, name: line.name, price: line.price, qty, note: '', opts: line.opts }]
    })
    setOptionItem(null)
  }

  function openSheet(item: MenuItem, line?: CartItem) {
    const picked: Picked = {}
    for (const o of line?.opts ?? []) picked[o.g] = [...(picked[o.g] ?? []), o.c]
    setPendingOpts(picked)
    setPendingQty(line?.qty ?? 1)
    setPendingNote(line?.note ?? '')
    setEditKey(line?.cartKey ?? null)
    setOptionItem(item)
  }

  function editLine(line: CartItem) {
    const item = menu.find(m => m.id === line.menuId)
    if (item) openSheet(item, line)
  }

  // Simpan dari jendela pilihan: tambah baru, atau ganti baris yang diubah (posisi tetap).
  // Pilihan + catatan sama dengan baris lain → digabung jumlahnya.
  function saveSheet() {
    const item = optionItem
    if (!item || !pickedComplete(item.options ?? [], pendingOpts)) return
    const room = stockRoom(item, cart, editKey ?? undefined)
    if (pendingQty > room) {
      flashStock(room > 0 ? `Stok ${item.name} tinggal ${room}` : `Maaf, ${item.name} sudah habis`)
      if (room > 0) setPendingQty(room)
      return
    }
    const line = pickedLine(item, item.options ?? [], pendingOpts)
    const note = pendingNote.trim()
    const cartKey = [item.id, line.key, note].filter(Boolean).join('::')
    setCart(prev => {
      const at = prev.findIndex(c => c.cartKey === editKey)
      const rest = prev.filter(c => c.cartKey !== editKey)
      if (rest.some(c => c.cartKey === cartKey))
        return rest.map(c => c.cartKey === cartKey ? { ...c, qty: c.qty + pendingQty } : c)
      const next = { menuId: item.id, cartKey, name: line.name, price: line.price, qty: pendingQty, note, opts: line.opts }
      return at >= 0 ? [...rest.slice(0, at), next, ...rest.slice(at)] : [...rest, next]
    })
    setOptionItem(null)
  }

  function setQty(cartKey: string, qty: number) {
    if (qty <= 0) {
      const line = cart.find(c => c.cartKey === cartKey)
      setAsk({
        title: 'Hapus item ini?', message: line?.name, label: 'Ya, Hapus',
        run: () => setCart(prev => prev.filter(c => c.cartKey !== cartKey)),
      })
      return
    }
    setCart(prev => prev.map(c => c.cartKey === cartKey ? { ...c, qty: Math.min(qty, lineMax(c)) } : c))
  }

  // Jumlah maksimal satu baris keranjang menurut sisa stok (baris lain menu yang sama ikut dihitung)
  function lineMax(line: CartItem): number {
    const item = menu.find(m => m.id === line.menuId)
    return item ? stockRoom(item, cart, line.cartKey) : Infinity
  }

  const total = orderSum(cart)
  const safeRedeem = Math.min(redeemAmt, customer?.points ?? 0, total)
  const netTotal = total - safeRedeem
  const cartCount = cart.reduce((s, c) => s + c.qty, 0)
  const q = search.trim().toLowerCase()
  const filtered = menu.filter(i => (activeCat === 'Semua' || i.category === activeCat) && (!q || i.name.toLowerCase().includes(q)))

  async function submitOrder() {
    if (!diningType) { setDiningError(true); return }
    if (!customerName.trim()) { setNameError(true); return }
    setLoading(true)
    setSubmitError('')

    // Cek stok terbaru dulu — menu bisa habis selagi pelanggan memilih
    const latest = await loadMenu()
    if (latest && fitCart(cart, latest)) {
      setSubmitError('Ada menu yang habis / stoknya kurang. Keranjang sudah disesuaikan, cek lagi lalu kirim.')
      setLoading(false)
      return
    }

    const { data, error } = await supabase.rpc('customer_create_order', {
      p_token:          token || null,
      p_customer_name:  customerName.trim(),
      p_payment_method: qrisImageUrl ? 'QRIS' : null,
      p_redeem_points:  redeemAmt,
      p_dining_type:    diningType,
      p_items: cart.map(c => ({
        menu_item_id: c.menuId,
        qty:          c.qty,
        note:         c.note || '',
        display_name: c.name,
        opts:         c.opts ?? [],
      })),
    })

    if (error?.message?.includes('stok habis')) {
      await loadMenu()
      setSubmitError('Ada menu yang baru saja habis. Keranjang sudah disesuaikan, cek lagi lalu kirim.')
      setLoading(false)
      return
    }
    if (error || !data) { setSubmitError('Gagal mengirim pesanan. Coba lagi.'); setLoading(false); return }

    const { order_id, original_total, safe_redeem, net_total, suffix, new_points } = data as {
      order_id: string; original_total: number; safe_redeem: number
      net_total: number; suffix: number; new_points: number
    }

    // Poin belum diaplikasikan — ditunda sampai kasir konfirmasi (trigger DB)
    setLastOrderName(customerName.trim())
    setLastOriginalTotal(original_total)
    setLastSafeRedeem(safe_redeem)
    setLastOrderTotal(net_total)
    setLastOrderItems([...cart])
    setPaymentSuffix(suffix)
    setLastPointsEarned(suffix)
    setLastPointsTotal(new_points) // poin saat ini (belum berubah), update via realtime
    setLastHadPhone(!!phone)
    setOrderId(order_id)
    setProgress(NEW_PROGRESS)
    // ambil status pertama segera (apakah perlu "Sudah Bayar"), tidak menunggu interval 5 detik
    supabase.rpc('order_progress', { p_order_id: order_id }).then(({ data }) => { if (data) setProgress(data as Progress) })
    setLoading(false)
    setCart([])
    setRedeemAmt(0)
    setDiningType(null)
    setDiningError(false)
    setShowCart(false)
    setSubmitted(true)
  }

  // Pelanggan sudah transfer QRIS → pesanan masuk POS kasir (tidak bisa dibatalkan lagi)
  async function markPaid() {
    if (!orderId) return
    setPaying(true)
    const { data, error } = await supabase.rpc('customer_mark_paid', { p_order_id: orderId })
    setPaying(false)
    if (error || !data) { setSubmitError('Gagal mengirim ke kasir. Coba lagi.'); return }
    setSubmitError('')
    setProgress(p => ({ ...p, customer_paid_at: new Date().toISOString() }))
    pollProgress()
  }

  // Batal sebelum "Sudah Bayar": pesanan dihapus, isi keranjang dikembalikan untuk diubah
  async function cancelUnpaid() {
    if (!orderId) return
    setPaying(true)
    const { data, error } = await supabase.rpc('customer_cancel_order', { p_order_id: orderId })
    setPaying(false)
    if (error || !data) { setSubmitError('Pesanan tidak bisa dibatalkan (mungkin sudah dikirim ke kasir).'); pollProgress(); return }
    setSubmitError('')
    setCart(lastOrderItems)
    setSubmitted(false)
    setOrderId(null)
    setProgress(NEW_PROGRESS)
    setActiveTab('menu')
    setShowCart(true)
  }

  function fmtDateTime(iso: string) {
    const d = new Date(iso)
    const today = new Date()
    const isToday = d.toDateString() === today.toDateString()
    if (isToday) return 'Hari ini ' + fmtTime(iso)
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + ' ' + fmtTime(iso)
  }

  async function fetchHistory(silent = false) {
    if (!token) return
    if (!silent) setLoadingHistory(true)
    const { data } = await supabase.rpc('customer_orders', { p_token: token })
    if (data) { setOrderHistory(data); setLastSync(new Date()) }
    if (!silent) setLoadingHistory(false)
  }

  function reorder(histOrder: Order) {
    const items = histOrder.order_items ?? []
    let added = 0
    for (const oi of items) {
      if (!oi.menu_item_id) continue
      const mi = menu.find(m => m.id === oi.menu_item_id && m.available && !isHabis(m))
      if (!mi) continue
      doAddToCart(mi, {}, oi.qty)
      added++
    }
    if (added > 0) {
      setActiveTab('menu')
      setReorderMsg(`${added} jenis item ditambahkan ke keranjang 🛒`)
    } else {
      setReorderMsg('Item tidak tersedia atau habis')
    }
    setTimeout(() => setReorderMsg(''), 3000)
  }

  const authHeader = (
    <header className="bg-[var(--color-brand)] text-white px-4 py-3 flex-shrink-0">
      <div className="text-[length:calc(10px*var(--fs))] font-medium tracking-[0.08em] uppercase opacity-60">Pesan Mandiri</div>
      <div className="text-[length:calc(18px*var(--fs))] font-extrabold">Kantin Mapan</div>
    </header>
  )

  if (authStep === 'login') {
    return (
      <main className="flex flex-col h-full overflow-y-auto bg-[var(--color-bg)]">
        {authHeader}
        <div className="flex-1 flex items-center justify-center px-4 py-8">
          <div className="w-full max-w-sm">
            <div className="text-center mb-6">
              <div className="text-5xl mb-3">👋</div>
              <h1 className="text-[length:calc(22px*var(--fs))] font-extrabold text-[var(--color-text)]">Masuk</h1>
              <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] mt-1">Masukkan nomor WhatsApp kamu</p>
            </div>
            <div className="mb-3">
              <label className="block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-1.5">
                Nomor WhatsApp
              </label>
              <input
                autoFocus
                type="tel"
                inputMode="numeric"
                value={loginPhone}
                onChange={e => { setLoginPhone(e.target.value); setLoginError('') }}
                onKeyDown={e => e.key === 'Enter' && handleLogin()}
                placeholder="08123456789"
                className={`w-full px-4 py-3 border-[1.5px] rounded-xl text-[length:calc(15px*var(--fs))] outline-none transition-colors bg-transparent text-[var(--color-text)]
                  ${loginError ? 'border-[var(--color-danger)]' : 'border-[var(--color-border)] focus:border-[var(--color-primary)]'}`}
              />
              {loginError && <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-danger-text)] mt-1.5 font-semibold">{loginError}</p>}
            </div>
            <button
              onClick={handleLogin}
              disabled={authLoading || loginPhone.length < 5}
              className="w-full py-3.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(15px*var(--fs))] font-bold mb-3 disabled:opacity-40"
            >
              {authLoading ? 'Mencari...' : 'Masuk'}
            </button>
            <div className="text-center">
              <span className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)]">Belum punya akun? </span>
              <button
                onClick={() => { setRegisterPhone(normalizePhone(loginPhone)); setRegisterName(''); setRegisterError(''); setPin(''); setPinConfirm(''); setAuthStep('register') }}
                className="min-h-10 px-1 text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-primary)] underline underline-offset-2"
              >
                Daftar sekarang
              </button>
            </div>
          </div>
        </div>
      </main>
    )
  }

  const pinInput = (value: string, onChange: (v: string) => void, onEnter: () => void, hasError: boolean, autoFocus = false) => (
    <input
      autoFocus={autoFocus}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={6}
      value={value}
      onChange={e => { onChange(e.target.value.replace(/\D/g, '').slice(0, 6)); setPinError(''); setRegisterError('') }}
      onKeyDown={e => e.key === 'Enter' && onEnter()}
      placeholder="••••••"
      className={`w-full px-4 py-3 border-[1.5px] rounded-xl text-[length:calc(20px*var(--fs))] tracking-[0.5em] text-center outline-none transition-colors bg-transparent text-[var(--color-text)]
        ${hasError ? 'border-[var(--color-danger)]' : 'border-[var(--color-border)] focus:border-[var(--color-primary)]'}`}
    />
  )

  const pinLabel = (text: string) => (
    <label className="block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-1.5">{text}</label>
  )

  if (authStep === 'pin') {
    const creating = pinMode === 'create'
    return (
      <main className="flex flex-col h-full overflow-y-auto bg-[var(--color-bg)]">
        {authHeader}
        <div className="flex-1 flex items-center justify-center px-4 py-8">
          <div className="w-full max-w-sm">
            <div className="text-center mb-6">
              <div className="text-5xl mb-3">🔒</div>
              <h1 className="text-[length:calc(22px*var(--fs))] font-extrabold text-[var(--color-text)]">{creating ? 'Buat PIN' : 'Masukkan PIN'}</h1>
              <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] mt-1">
                {creating
                  ? `Buat PIN 6 angka untuk ${normalizePhone(loginPhone)}. PIN dipakai setiap kali masuk.`
                  : normalizePhone(loginPhone)}
              </p>
            </div>
            <div className="mb-3">
              {pinLabel('PIN')}
              {pinInput(pin, setPin, handlePin, !!pinError, true)}
            </div>
            {creating && (
              <div className="mb-3">
                {pinLabel('Ulangi PIN')}
                {pinInput(pinConfirm, setPinConfirm, handlePin, !!pinError)}
              </div>
            )}
            {pinError && <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-danger-text)] mb-2 font-semibold">{pinError}</p>}
            <button
              onClick={handlePin}
              disabled={authLoading || pin.length !== 6 || (creating && pinConfirm.length !== 6)}
              className="w-full py-3.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(15px*var(--fs))] font-bold mb-3 disabled:opacity-40"
            >
              {authLoading ? 'Memeriksa...' : creating ? 'Simpan PIN & Masuk' : 'Masuk'}
            </button>
            <div className="text-center">
              {!creating && <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] mb-1">Lupa PIN? Minta kasir untuk reset.</p>}
              <button
                onClick={() => { setPinError(''); setAuthStep('login') }}
                className="min-h-10 px-1 text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-primary)] underline underline-offset-2"
              >
                Ganti nomor
              </button>
            </div>
          </div>
        </div>
      </main>
    )
  }

  if (authStep === 'register') {
    return (
      <main className="flex flex-col h-full overflow-y-auto bg-[var(--color-bg)]">
        {authHeader}
        <div className="flex-1 flex items-center justify-center px-4 py-8">
          <div className="w-full max-w-sm">
            <div className="text-center mb-6">
              <div className="text-5xl mb-3">📝</div>
              <h1 className="text-[length:calc(22px*var(--fs))] font-extrabold text-[var(--color-text)]">Daftar</h1>
              <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-muted)] mt-1">
                {registerPhone ? `Nomor ${registerPhone} belum terdaftar` : 'Buat akun baru'}
              </p>
            </div>
            <div className="mb-3">
              <label className="block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-1.5">
                Nama
              </label>
              <input
                autoFocus
                type="text"
                value={registerName}
                onChange={e => { setRegisterName(e.target.value); setRegisterError('') }}
                placeholder="Nama kamu"
                className={`w-full px-4 py-3 border-[1.5px] rounded-xl text-[length:calc(15px*var(--fs))] outline-none transition-colors bg-transparent text-[var(--color-text)]
                  ${registerError && !registerName.trim() ? 'border-[var(--color-danger)]' : 'border-[var(--color-border)] focus:border-[var(--color-primary)]'}`}
              />
            </div>
            <div className="mb-3">
              <label className="block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-1.5">
                Nomor WhatsApp
              </label>
              <input
                type="tel"
                inputMode="numeric"
                value={registerPhone}
                onChange={e => { setRegisterPhone(e.target.value); setRegisterError('') }}
                onKeyDown={e => e.key === 'Enter' && handleRegister()}
                placeholder="08123456789"
                className={`w-full px-4 py-3 border-[1.5px] rounded-xl text-[length:calc(15px*var(--fs))] outline-none transition-colors bg-transparent text-[var(--color-text)]
                  ${registerError && registerName.trim() ? 'border-[var(--color-danger)]' : 'border-[var(--color-border)] focus:border-[var(--color-primary)]'}`}
              />
            </div>
            <div className="mb-3">
              {pinLabel('Buat PIN (6 angka)')}
              {pinInput(pin, setPin, handleRegister, false)}
            </div>
            <div className="mb-3">
              {pinLabel('Ulangi PIN')}
              {pinInput(pinConfirm, setPinConfirm, handleRegister, false)}
            </div>
            {registerError && <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-danger-text)] mb-2 font-semibold">{registerError}</p>}
            <button
              onClick={handleRegister}
              disabled={authLoading}
              className="w-full py-3.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(15px*var(--fs))] font-bold mb-3 disabled:opacity-40"
            >
              {authLoading ? 'Mendaftarkan...' : 'Daftar'}
            </button>
            <div className="text-center">
              <span className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)]">Sudah punya akun? </span>
              <button
                onClick={() => { setLoginError(''); setAuthStep('login') }}
                className="min-h-10 px-1 text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-primary)] underline underline-offset-2"
              >
                Masuk
              </button>
            </div>
          </div>
        </div>
      </main>
    )
  }

  if (submitted) {
    return (
      <main className="flex flex-col min-h-screen bg-[var(--color-bg)]">
        <header className="bg-[var(--color-brand)] text-white px-4 py-3 flex-shrink-0">
          <div className="text-[length:calc(10px*var(--fs))] font-medium tracking-[0.08em] uppercase opacity-60">Pesan Mandiri</div>
          <div className="text-[length:calc(18px*var(--fs))] font-extrabold">Kantin Mapan</div>
        </header>
        <div ref={statusScrollRef} className="flex-1 overflow-y-auto">
          <div className="max-w-sm mx-auto p-5 pb-10">
            <div className="text-center mb-4">
              <div className="text-5xl mb-2">{stage === 'unpaid' ? '💳' : '✅'}</div>
              <h1 className="text-[length:calc(20px*var(--fs))] font-extrabold text-[var(--color-text)]">{stage === 'unpaid' ? 'Selesaikan Pembayaran' : 'Pesanan Dikirim!'}</h1>
              <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-primary)] font-bold mt-0.5">{lastOrderName}</p>
            </div>

            {/* Status live */}
            <div className={`rounded-xl p-3.5 mb-4 text-center border transition-all ${STAGE[stage].box}`}>
              {progress.queue_no && (
                <div className="text-[length:calc(12px*var(--fs))] font-bold text-[var(--color-muted)]">Nomor antrian</div>
              )}
              {progress.queue_no && (
                <div className="text-[length:calc(32px*var(--fs))] font-extrabold leading-none mb-2">#{progress.queue_no}</div>
              )}
              <div className="text-2xl mb-1">{STAGE[stage].icon}</div>
              <div className={`text-[length:calc(14px*var(--fs))] font-extrabold ${STAGE[stage].text}`}>{STAGE[stage].title}</div>
              <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mt-0.5">{STAGE[stage].sub}</div>
              {lastSync && <div className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] mt-1.5 opacity-70">Diperbarui {fmtClock(lastSync)}</div>}
            </div>

            {/* Order summary */}
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-3.5 mb-4">
              {lastOrderItems.map(i => (
                <div key={i.cartKey} className="flex justify-between text-[length:calc(12px*var(--fs))] py-0.5">
                  <span className="text-[var(--color-text)]">{i.name} ×{i.qty}</span>
                  <span className="text-[var(--color-muted)] tabular-nums">{rp(i.price * i.qty)}</span>
                </div>
              ))}
              <div className="mt-2.5 pt-2.5 border-t border-[var(--color-border)]">
                {lastSafeRedeem > 0 ? (
                  <>
                    <div className="flex justify-between text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-muted)]">
                      <span>Subtotal</span>
                      <span className="tabular-nums">{rp(lastOriginalTotal)}</span>
                    </div>
                    <div className="flex justify-between text-[length:calc(12px*var(--fs))] mt-0.5">
                      <span className="text-[var(--color-muted)]">Poin ditukar ({lastSafeRedeem.toLocaleString('id')} poin)</span>
                      <span className="tabular-nums font-semibold text-[var(--color-accent-text)]">−{rp(lastSafeRedeem)}</span>
                    </div>
                    <div className="flex justify-between text-[length:calc(15px*var(--fs))] font-extrabold mt-1.5 pt-1.5 border-t border-dashed border-[var(--color-border)]">
                      <span className="text-[var(--color-text)]">Total Bayar</span>
                      <span className="tabular-nums text-[var(--color-primary)]">{rp(lastOrderTotal)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between text-[length:calc(15px*var(--fs))] font-extrabold">
                    <span className="text-[var(--color-text)]">Total Bayar</span>
                    <span className="tabular-nums text-[var(--color-primary)]">{rp(lastOrderTotal)}</span>
                  </div>
                )}
                {qrisImageUrl && (
                  <>
                    {paymentSuffix > 0 && (
                      <div className="flex justify-between text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] mt-1">
                        <span>Kode unik</span>
                        <span className="tabular-nums">+{rp(paymentSuffix)}</span>
                      </div>
                    )}
                    <div className={`flex justify-between items-center mt-1.5 pt-1.5 border-t border-[var(--color-border)]`}>
                      <span className="text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-text)]">Nominal Transfer</span>
                      <span className="text-[length:calc(20px*var(--fs))] font-extrabold tabular-nums text-[var(--color-accent-text)]">{rp(lastOrderTotal + paymentSuffix)}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {qrisImageUrl ? (
              <>
                <div className="text-center mb-3">
                  <p className="text-[length:calc(12px*var(--fs))] font-bold text-[var(--color-muted)] uppercase tracking-wider">Bayar via QRIS</p>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-[var(--color-border)] mb-3">
                  <img src={qrisImageUrl} alt="QRIS" className="w-full max-w-[220px] object-contain mx-auto block" />
                </div>
                <div className="bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-xl p-3.5 mb-4 text-center">
                  <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-text)] font-semibold">Scan QR di atas dengan aplikasi pembayaranmu</p>
                  <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mt-1">
                    Bayar tepat <span className="font-bold text-[var(--color-accent-text)]">{rp(lastOrderTotal + paymentSuffix)}</span>{stage === 'unpaid' ? ', lalu tekan tombol "Sudah Bayar" di bawah' : ' agar kasir bisa konfirmasi pesananmu'}
                  </p>
                </div>
              </>
            ) : (
              <div className="bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-xl p-4 mb-4 text-center">
                <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-text)] font-semibold">Silakan bayar ke kasir 👋</p>
              </div>
            )}

            {/* Points summary */}
            {lastHadPhone && (
              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-3.5 mb-4">
                <p className="text-[length:calc(12px*var(--fs))] font-extrabold text-[var(--color-text)] mb-2">🎁 Poin Kamu</p>
                {lastSafeRedeem > 0 && (
                  <div className="flex justify-between text-[length:calc(12px*var(--fs))] mt-0.5">
                    <span className="text-[var(--color-muted)]">Poin ditukar</span>
                    <span className="tabular-nums font-bold text-[var(--color-accent-text)]">−{lastSafeRedeem.toLocaleString('id')} poin</span>
                  </div>
                )}
                {lastPointsEarned > 0 && (
                  <div className="flex justify-between text-[length:calc(12px*var(--fs))]">
                    <span className="text-[var(--color-muted)]">
                      Poin diperoleh{progress.status === 'open' ? ' (pending)' : ''}
                    </span>
                    <span className={`tabular-nums font-bold ${progress.status === 'open' ? 'text-[var(--color-muted)]' : 'text-[var(--color-primary)]'}`}>
                      +{lastPointsEarned.toLocaleString('id')} poin
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[length:calc(13px*var(--fs))] font-extrabold mt-2 pt-2 border-t border-[var(--color-border)]">
                  <span className="text-[var(--color-text)]">Total poin</span>
                  <span className="tabular-nums text-[var(--color-primary)]">{lastPointsTotal.toLocaleString('id')} poin</span>
                </div>
                {progress.status === 'open' && (lastSafeRedeem > 0 || lastPointsEarned > 0) && (
                  <p className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] mt-1.5 text-center italic">Diperbarui setelah kasir mengonfirmasi</p>
                )}
              </div>
            )}
            {stage === 'unpaid' ? (
              <>
                {submitError && <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-danger-text)] font-bold text-center mb-2">{submitError}</p>}
                <button disabled={paying}
                  onClick={() => setAsk({
                    title: 'Sudah bayar?',
                    message: `Pastikan kamu sudah transfer ${rp(lastOrderTotal + paymentSuffix)} lewat QRIS. Pesanan yang sudah dibayar tidak dapat dibatalkan.`,
                    label: '✅ Ya, Sudah Bayar',
                    run: markPaid,
                  })}
                  className="w-full py-4 rounded-xl bg-[var(--color-success)] text-white text-[length:calc(16px*var(--fs))] font-extrabold mb-2 disabled:opacity-50">
                  {paying ? 'Mengirim...' : '✅ Sudah Bayar'}
                </button>
                <button disabled={paying}
                  onClick={() => setAsk({
                    title: 'Batalkan pesanan?',
                    message: 'Pesanan belum dikirim ke kasir. Isi keranjang dikembalikan supaya bisa diubah.',
                    label: 'Ya, Batalkan',
                    danger: true,
                    run: cancelUnpaid,
                  })}
                  className="w-full py-3 rounded-xl border-[1.5px] border-[var(--color-danger)] text-[var(--color-danger-text)] text-[length:calc(13px*var(--fs))] font-bold disabled:opacity-50">
                  Batalkan Pesanan
                </button>
                {ask && (
                  <ConfirmModal danger={!!ask.danger} title={ask.title} message={ask.message} confirmLabel={ask.label}
                    onConfirm={() => { ask.run(); setAsk(null) }}
                    onCancel={() => setAsk(null)} />
                )}
              </>
            ) : (
            <>
            <button
              onClick={() => { setSubmitted(false); setCustomerName(customer?.name ?? ''); setRedeemAmt(0); setOrderId(null); setProgress(NEW_PROGRESS); setActiveTab('menu') }}
              className="w-full py-3 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(13px*var(--fs))] font-bold mb-2"
            >
              🍽️ Pesan Lagi
            </button>
            <button
              onClick={() => { setSubmitted(false); setOrderId(null); setProgress(NEW_PROGRESS); setActiveTab('riwayat') }}
              className="w-full py-3 rounded-xl border-[1.5px] border-[var(--color-border)] text-[var(--color-muted)] text-[length:calc(13px*var(--fs))] font-semibold hover:text-[var(--color-text)] transition-colors"
            >
              📋 Lihat Riwayat
            </button>
            </>
            )}
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="flex flex-col min-h-screen bg-[var(--color-bg)]">
      {/* Header */}
      <header className="bg-[var(--color-brand)] text-white px-4 py-3 flex-shrink-0">
        <div className="text-[length:calc(10px*var(--fs))] font-medium tracking-[0.08em] uppercase opacity-60">Pesan Mandiri</div>
        <div className="text-[length:calc(18px*var(--fs))] font-extrabold">Kantin Mapan</div>
      </header>

      {/* Loyalty info bar */}
      <div className="bg-[var(--color-surface)] border-b border-[var(--color-border)] px-4 py-2 flex items-center justify-between flex-shrink-0">
        <span className="min-w-0 truncate text-[length:calc(12px*var(--fs))] text-[var(--color-text)]">
          👋 <span className="font-bold">{customer?.name || phone}</span>
        </span>
        <div className="flex items-center gap-3 flex-shrink-0 pl-2">
          <span className="text-[length:calc(12px*var(--fs))] font-extrabold text-[var(--color-primary)]">
            {(customer?.points ?? 0).toLocaleString('id')} poin
          </span>
          <button
            onClick={() => cart.length === 0 ? logout() : setAsk({ title: 'Keluar?', message: 'Keranjang akan dikosongkan.', label: 'Ya, Keluar', run: logout })}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface2)] text-[length:calc(12px*var(--fs))] font-bold text-[var(--color-muted)] hover:text-[var(--color-danger-text)] hover:border-[var(--color-danger)] transition-colors"
          >
            <LogOut size={14} className="size-[calc(14px*var(--fs))]" />
            Keluar
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div className="bg-[var(--color-surface)] border-b border-[var(--color-border)] flex flex-shrink-0">
        {(['menu', 'riwayat'] as const).map(t => (
          <button key={t} onClick={() => setActiveTab(t)}
            className={`flex-1 py-2.5 text-[length:calc(13px*var(--fs))] font-bold relative transition-colors
              ${activeTab === t ? 'text-[var(--color-primary)]' : 'text-[var(--color-muted)]'}`}>
            {t === 'menu' ? '🍽️ Menu' : '📋 Riwayat'}
            {activeTab === t && <span className="absolute bottom-0 left-8 right-8 h-[2px] bg-[var(--color-primary)] rounded-t-sm" />}
          </button>
        ))}
      </div>

      {/* Category bar — full-width bg, content centered */}
      {activeTab === 'menu' && <div className="bg-[var(--color-surface)] border-b border-[var(--color-border)] flex-shrink-0">
        <div className="max-w-2xl mx-auto px-3 pt-2">
          <input type="search" value={search} onChange={e => setSearch(e.target.value)}
            placeholder="🔍 Cari menu..."
            className="w-full px-3 py-2 border-[1.5px] border-[var(--color-border)] rounded-xl text-[length:calc(13px*var(--fs))] outline-none bg-transparent text-[var(--color-text)] focus:border-[var(--color-primary)] placeholder:text-[var(--color-muted)]" />
        </div>
        <div
          className="max-w-2xl mx-auto px-3 py-2 flex gap-2"
          style={{ overflowX: 'auto', scrollbarWidth: 'none' }}
        >
          {['Semua', ...categories].map(c => (
            <button key={c} onClick={() => setActiveCat(c)}
              className={`px-3 py-1.5 rounded-full text-[length:calc(12px*var(--fs))] font-semibold whitespace-nowrap border-[1.5px] flex-shrink-0 transition-all
                ${activeCat === c
                  ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-on-primary)]'
                  : 'border-[var(--color-border)] text-[var(--color-muted)]'}`}>
              {c}
            </button>
          ))}
        </div>
      </div>}

      {/* Menu grid — constrained width on desktop */}
      {activeTab === 'menu' && <div className="flex-1 overflow-y-auto">
        <div className="max-w-2xl mx-auto p-3 pb-24">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {filtered.length === 0 && (
            <p className="col-span-full text-center py-12 text-[length:calc(13px*var(--fs))] text-[var(--color-muted)]">
              {q ? `Menu "${search.trim()}" tidak ditemukan` : 'Belum ada menu'}
            </p>
          )}
          {filtered.map(item => {
            const lines = cart.filter(c => c.menuId === item.id)
            const count = lines.reduce((s, c) => s + c.qty, 0)
            const single = lines.length === 1 && (item.options ?? []).length === 0 ? lines[0] : null
            const habis = isHabis(item)
            return (
              <div key={item.id}
                className={`bg-[var(--color-surface)] border-[1.5px] border-[var(--color-border)] rounded-[12px] overflow-hidden flex flex-col relative
                  ${habis ? 'opacity-60' : ''}`}>
                {item.image_url ? (
                  <img src={item.image_url} alt={item.name} className="w-full aspect-[4/3] object-cover flex-shrink-0" />
                ) : (
                  <div className="w-full aspect-[4/3] bg-[var(--color-surface2)] flex items-center justify-center flex-shrink-0 text-3xl">
                    🍽️
                  </div>
                )}
                {count > 0 && (
                  <div className="absolute top-2 right-2 min-w-[calc(24px*var(--fs))] px-1.5 py-0.5 rounded-full text-[length:calc(11px*var(--fs))] font-extrabold text-center bg-[var(--color-primary)] text-[var(--color-on-primary)] shadow">
                    {count}
                  </div>
                )}
                {habis && (
                  <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[length:calc(11px*var(--fs))] font-bold bg-[var(--color-danger)] text-white">
                    Habis
                  </div>
                )}
                <div className="p-3 flex flex-col flex-1">
                <div className="flex-1">
                  <div className="text-[length:calc(13px*var(--fs))] font-bold leading-tight text-[var(--color-text)]">{item.name}</div>
                  <div className="text-[length:calc(14px*var(--fs))] font-extrabold text-[var(--color-primary)] tabular-nums mt-0.5">{rp(item.price)}</div>
                  {(item.options ?? []).length > 0 && (
                    <div className="text-[length:calc(10px*var(--fs))] text-[var(--color-primary)] font-semibold mt-0.5 opacity-80">ada pilihan ▾</div>
                  )}
                </div>
                <div className="mt-2">
                {habis ? (
                  <div className="w-full py-1.5 rounded-lg text-[length:calc(12px*var(--fs))] font-bold bg-[var(--color-surface2)] text-[var(--color-muted)] text-center border border-[var(--color-border)]">
                    Stok Habis
                  </div>
                ) : single ? (
                  <div className="flex justify-center">
                    <QtyInput value={single.qty} onChange={n => setQty(single.cartKey, n)} max={lineMax(single)} />
                  </div>
                ) : (
                  <button onClick={() => tapped(item)}
                    className="w-full py-1.5 rounded-lg text-[length:calc(12px*var(--fs))] font-bold bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:opacity-90 transition-opacity">
                    {count > 0 ? '+ Tambah Lagi' : '+ Tambah'}
                  </button>
                )}
                </div>
                </div>
              </div>
            )
          })}
        </div>
        </div>
      </div>}

      {/* Riwayat tab */}
      {activeTab === 'riwayat' && (
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-2xl mx-auto p-4 pb-8">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-[length:calc(13px*var(--fs))] font-extrabold text-[var(--color-text)]">Riwayat Pesanan</div>
                {lastSync && <div className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)]">Diperbarui {fmtClock(lastSync)}</div>}
              </div>
              <button onClick={() => fetchHistory()} className="min-h-10 px-3 rounded-lg border border-[var(--color-border)] text-[length:calc(12px*var(--fs))] font-semibold text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors">
                🔄 Refresh
              </button>
            </div>

            {reorderMsg && (
              <div className="mb-3 px-3 py-2.5 rounded-xl bg-[var(--color-primary-light)] border border-[var(--color-primary)] text-[length:calc(12px*var(--fs))] font-bold text-[var(--color-primary)] text-center">
                {reorderMsg}
              </div>
            )}

            {loadingHistory ? (
              <div className="text-center py-12 text-[var(--color-muted)] text-[length:calc(13px*var(--fs))]">Memuat...</div>
            ) : orderHistory.length === 0 ? (
              <div className="text-center py-12">
                <div className="text-5xl mb-3">📋</div>
                <p className="text-[length:calc(14px*var(--fs))] font-bold text-[var(--color-text)]">Belum ada riwayat</p>
                <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] mt-1">Pesananmu akan muncul di sini</p>
              </div>
            ) : (
              orderHistory.map(o => {
                const st = customerStage(o)
                const isActive = st !== 'ready'
                return (
                  <div key={o.id} className={`bg-[var(--color-surface)] border-[1.5px] rounded-xl mb-3 overflow-hidden
                    ${isActive ? 'border-[var(--color-primary)]' : 'border-[var(--color-border)]'}`}>
                    {/* Header */}
                    <div className={`px-4 py-3 flex items-center justify-between
                      ${isActive ? 'bg-[var(--color-primary-light)]' : ''}`}>
                      <div>
                        <span className={`text-[length:calc(11px*var(--fs))] font-bold px-2 py-0.5 rounded-full ${STAGE[st].pill}`}>
                          {o.queue_no ? `#${o.queue_no} · ` : ''}{STAGE[st].badge}
                        </span>
                        <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mt-1">{fmtDateTime(o.created_at)}</div>
                        {st === 'issue' && (
                          <div className="text-[length:calc(11px*var(--fs))] font-semibold text-[var(--color-danger-text)] mt-1">{STAGE.issue.sub}</div>
                        )}
                      </div>
                      <div className="text-[length:calc(15px*var(--fs))] font-extrabold tabular-nums text-[var(--color-primary)]">{rp(o.total)}</div>
                    </div>
                    {/* Items */}
                    <div className="px-4 py-2.5 border-t border-[var(--color-border)]">
                      {(o.order_items ?? []).map(i => (
                        <div key={i.id} className="flex justify-between text-[length:calc(12px*var(--fs))] py-0.5">
                          <span className="text-[var(--color-text)]">{i.name} ×{i.qty}</span>
                          <span className="text-[var(--color-muted)] tabular-nums">{rp(i.price * i.qty)}</span>
                        </div>
                      ))}
                    </div>
                    {/* Order ulang (only past orders) */}
                    {!isActive && (
                      <div className="px-4 pb-3 pt-1">
                        <button onClick={() => reorder(o)}
                          className="w-full py-2 rounded-xl border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] text-[length:calc(12px*var(--fs))] font-bold hover:bg-[var(--color-primary-light)] transition-colors">
                          🔄 Order Ulang
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* Floating cart button */}
      {cartCount > 0 && !showCart && (
        <div className="fixed bottom-4 left-0 right-0 px-4 z-40">
          <button onClick={() => setShowCart(true)}
            className="w-full max-w-md mx-auto flex items-center justify-between bg-[var(--color-primary)] text-[var(--color-on-primary)] rounded-xl px-5 py-3 shadow-xl">
            <span className="text-[length:calc(13px*var(--fs))] font-bold flex items-center gap-2">
              🛒 <span className="bg-white/20 px-2 py-0.5 rounded-full text-[length:calc(11px*var(--fs))]">{cartCount} item</span>
            </span>
            <span className="text-[length:calc(14px*var(--fs))] font-extrabold tabular-nums">{rp(total)}</span>
          </button>
        </div>
      )}

      {/* Option selection sheet */}
      {optionItem && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-end" onClick={() => setOptionItem(null)}>
          <div className="w-full max-w-2xl mx-auto bg-[var(--color-surface)] rounded-t-2xl p-5 max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="w-9 h-1 bg-[var(--color-border)] rounded-full mx-auto mb-4" />
            <h3 className="text-[length:calc(15px*var(--fs))] font-extrabold mb-1 text-[var(--color-text)]">{optionItem.name}</h3>
            <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] mb-4">{rp(pickedLine(optionItem, optionItem.options ?? [], pendingOpts).price)} / porsi</p>
            {(optionItem.options ?? []).map((opt: MenuOption) => (
              <div key={opt.name} className="mb-4">
                <p className="text-[length:calc(11px*var(--fs))] font-extrabold uppercase tracking-wider text-[var(--color-muted)] mb-2">{opt.name} <span className="normal-case tracking-normal font-semibold">({groupHint(opt)})</span></p>
                <div className="flex flex-wrap gap-2">
                  {opt.choices.map(ch => (
                    <button key={ch} type="button"
                      onClick={() => setPendingOpts(prev => togglePick(prev, opt, ch))}
                      className={`px-3 py-1.5 rounded-lg text-[length:calc(12px*var(--fs))] font-semibold border-[1.5px] transition-all
                        ${pendingOpts[opt.name]?.includes(ch)
                          ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-on-primary)]'
                          : 'border-[var(--color-border)] text-[var(--color-text)]'}`}>
                      {ch}{opt.prices?.[ch] ? ` +${opt.prices[ch].toLocaleString('id-ID')}` : ''}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <p className="text-[length:calc(11px*var(--fs))] font-extrabold uppercase tracking-wider text-[var(--color-muted)] mb-2">Catatan (opsional)</p>
            <input value={pendingNote} onChange={e => setPendingNote(e.target.value)} maxLength={100}
              placeholder="cth: tidak pakai sambal"
              className="w-full mb-4 px-3 py-2 border-[1.5px] border-[var(--color-border)] rounded-xl text-[length:calc(13px*var(--fs))] outline-none bg-transparent text-[var(--color-text)] focus:border-[var(--color-primary)] placeholder:text-[var(--color-muted)]" />
            <div className="flex items-center justify-between mb-4">
              <p className="text-[length:calc(11px*var(--fs))] font-extrabold uppercase tracking-wider text-[var(--color-muted)]">
                Jumlah
                {optionItem.stock !== null && <span className="ml-2 normal-case tracking-normal text-[var(--color-accent-text)]">sisa {stockRoom(optionItem, cart, editKey ?? undefined)}</span>}
              </p>
              <QtyInput value={pendingQty} onChange={setPendingQty} min={1} max={Math.max(1, stockRoom(optionItem, cart, editKey ?? undefined))} />
            </div>
            <button onClick={saveSheet}
              disabled={!pickedComplete(optionItem.options ?? [], pendingOpts)}
              className="w-full py-2.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(13px*var(--fs))] font-bold mb-2 disabled:opacity-40">
              {editKey ? `✓ Simpan Perubahan · ${rp(pickedLine(optionItem, optionItem.options ?? [], pendingOpts).price * pendingQty)}` : `+ Tambah ${pendingQty} ke Keranjang · ${rp(pickedLine(optionItem, optionItem.options ?? [], pendingOpts).price * pendingQty)}`}
            </button>
            <button onClick={() => setOptionItem(null)}
              className="w-full py-2.5 rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-muted)]">
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Cart / order confirmation sheet */}
      {showCart && cart.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end">
          <div className="w-full bg-[var(--color-surface)] rounded-t-2xl p-5 max-h-[85vh] overflow-y-auto">
            <div className="w-9 h-1 bg-[var(--color-border)] rounded-full mx-auto mb-4" />
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-[length:calc(16px*var(--fs))] font-extrabold text-[var(--color-text)]">🛒 Pesanan Kamu</h2>
              <button onClick={() => setAsk({ title: 'Kosongkan keranjang?', message: 'Semua item di keranjang akan dihapus.', label: 'Ya, Kosongkan', run: () => { setCart([]); setShowCart(false) } })}
                className="min-h-10 px-3 rounded-lg border border-[var(--color-danger)] text-[length:calc(12px*var(--fs))] font-bold text-[var(--color-danger-text)]">
                Kosongkan
              </button>
            </div>

            <div className="mb-4">
              {cart.map(i => (
                <div key={i.cartKey} className="py-2.5 border-b border-[var(--color-border-lt)]">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-text)] flex-1">{i.name}</span>
                    <span className="text-[length:calc(13px*var(--fs))] tabular-nums text-[var(--color-muted)] flex-shrink-0">{rp(i.price * i.qty)}</span>
                  </div>
                  {i.note && <p className="text-[length:calc(11px*var(--fs))] italic text-[var(--color-muted)] mt-0.5">📝 {i.note}</p>}
                  <div className="flex items-center gap-2 mt-1.5">
                    <QtyInput value={i.qty} onChange={n => setQty(i.cartKey, n)} max={lineMax(i)} />
                    <span className="flex-1" />
                    {menu.some(m => m.id === i.menuId) && (
                      <button onClick={() => editLine(i)}
                        className="px-3 py-1.5 rounded-lg border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] text-[length:calc(12px*var(--fs))] font-bold">
                        ✏️ Ubah
                      </button>
                    )}
                    <button onClick={() => setQty(i.cartKey, 0)} aria-label="Hapus item"
                      className="px-2.5 py-1.5 rounded-lg border-[1.5px] border-[var(--color-danger)] text-[var(--color-danger-text)] text-[length:calc(12px*var(--fs))] font-bold">
                      🗑
                    </button>
                  </div>
                </div>
              ))}
              <button onClick={() => setShowCart(false)}
                className="w-full mt-2 py-2 text-[length:calc(12px*var(--fs))] font-bold text-[var(--color-primary)]">
                + Tambah menu lain
              </button>
              <div className="mt-3 pt-2 border-t border-[var(--color-border)]">
                <div className="flex justify-between text-[length:calc(16px*var(--fs))] font-extrabold">
                  <span className="text-[var(--color-text)]">Total</span>
                  <span className={`tabular-nums ${safeRedeem > 0 ? 'text-[var(--color-muted)] line-through text-[length:calc(13px*var(--fs))]' : 'text-[var(--color-primary)]'}`}>{rp(total)}</span>
                </div>
                {safeRedeem > 0 && (
                  <>
                    <div className="flex justify-between text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] mt-0.5">
                      <span>Diskon poin</span>
                      <span className="tabular-nums text-[var(--color-accent-text)]">−{rp(safeRedeem)}</span>
                    </div>
                    <div className="flex justify-between text-[length:calc(16px*var(--fs))] font-extrabold mt-1">
                      <span className="text-[var(--color-text)]">Total Bayar</span>
                      <span className="tabular-nums text-[var(--color-primary)]">{rp(netTotal)}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Redemption (only shown if customer has points) */}
            {customer && customer.points > 0 && (
              <div className="mb-3 p-3 bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-xl">
                <p className="text-[length:calc(12px*var(--fs))] font-bold text-[var(--color-text)] mb-1.5">
                  🎁 Poin kamu: <span className="text-[var(--color-primary)]">{customer.points.toLocaleString('id')} poin</span>
                </p>
                <label className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] font-semibold">
                  Gunakan poin (maks {Math.min(customer.points, total).toLocaleString('id')}):
                </label>
                <div className="flex gap-2 mt-1">
                  <input
                    type="number"
                    min={0}
                    max={Math.min(customer.points, total)}
                    value={redeemAmt || ''}
                    onChange={e => setRedeemAmt(Math.min(Number(e.target.value) || 0, customer.points, total))}
                    placeholder="0"
                    className="flex-1 px-3 py-1.5 border-[1.5px] rounded-lg text-[length:calc(13px*var(--fs))] outline-none transition-colors bg-transparent text-[var(--color-text)] border-[var(--color-border)] focus:border-[var(--color-primary)] tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setRedeemAmt(Math.min(customer.points, total))}
                    className="px-3 py-1.5 rounded-lg text-[length:calc(12px*var(--fs))] font-bold border border-[var(--color-primary)] text-[var(--color-primary)] hover:bg-[var(--color-primary)] hover:text-[var(--color-on-primary)] transition-colors"
                  >
                    Pakai Semua
                  </button>
                </div>
              </div>
            )}

            <div className="mb-3">
              <label className="block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-2">
                Jenis Pesanan *
              </label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { id: 'makan_ditempat', label: 'Makan di Tempat', icon: '🍽️' },
                  { id: 'dibungkus', label: 'Dibungkus', icon: '🥡' },
                ] as const).map(opt => (
                  <button key={opt.id} type="button"
                    onClick={() => { setDiningType(opt.id); setDiningError(false) }}
                    className={`py-2.5 rounded-xl text-[length:calc(13px*var(--fs))] font-bold border-[1.5px] transition-all
                      ${diningType === opt.id
                        ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-on-primary)]'
                        : diningError
                        ? 'border-[var(--color-danger)] text-[var(--color-text)]'
                        : 'border-[var(--color-border)] text-[var(--color-text)]'
                      }`}>
                    {opt.icon} {opt.label}
                  </button>
                ))}
              </div>
              {diningError && <p className="text-[length:calc(11px*var(--fs))] text-[var(--color-danger-text)] mt-1 font-semibold">Pilih jenis pesanan</p>}
            </div>

            <div className="mb-4">
              <label className="block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-1">
                Nama
              </label>
              <input
                value={customerName}
                disabled
                className="w-full px-3 py-2.5 border-[1.5px] rounded-xl text-[length:calc(13px*var(--fs))] bg-transparent text-[var(--color-text)] border-[var(--color-border)] opacity-60 cursor-not-allowed"
              />
            </div>

            {submitError && (
              <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-danger-text)] font-semibold mb-2 text-center">{submitError}</p>
            )}
            <button onClick={submitOrder} disabled={loading}
              className="w-full py-3 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(14px*var(--fs))] font-bold mb-2 disabled:opacity-50">
              {loading ? 'Mengirim...' : `✅ Kirim Pesanan${safeRedeem > 0 ? ` — ${rp(netTotal)}` : ''}`}
            </button>
            <button onClick={() => { setShowCart(false); setSubmitError('') }}
              className="w-full py-2.5 rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] text-[length:calc(13px*var(--fs))] font-semibold text-[var(--color-muted)]">
              Kembali ke Menu
            </button>
          </div>
        </div>
      )}

      {stockMsg && (
        <div role="status" className="fixed left-1/2 -translate-x-1/2 top-4 z-[70] w-[calc(100%-2rem)] max-w-md px-4 py-3 rounded-xl bg-[var(--color-danger)] text-white text-[length:calc(13px*var(--fs))] font-bold text-center shadow-lg">
          {stockMsg}
        </div>
      )}

      {ask && (
        <ConfirmModal danger={ask.danger ?? true} title={ask.title} message={ask.message} confirmLabel={ask.label}
          onConfirm={() => { ask.run(); setAsk(null) }}
          onCancel={() => setAsk(null)} />
      )}
    </main>
  )
}
