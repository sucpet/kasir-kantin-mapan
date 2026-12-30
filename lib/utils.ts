export function rp(n: number): string {
  return 'Rp ' + Number(n).toLocaleString('id-ID')
}

export function fmtTime(ts: string): string {
  const d = new Date(ts)
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
}

export function fmtDate(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00')
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Ags','Sep','Okt','Nov','Des']
  const today = todayStr()
  const yesterday = shiftDate(today, -1)
  const label = `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`
  if (dateStr === today) return `Hari ini — ${label}`
  if (dateStr === yesterday) return `Kemarin — ${label}`
  return label
}

export function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}

export function shiftDate(s: string, n: number): string {
  const d = new Date(s + 'T00:00:00')
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}

export function dateKey(ts: string): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}

function p2(n: number): string {
  return String(n).padStart(2, '0')
}

export function orderSum(items: { price: number; qty: number }[]): number {
  return items.reduce((s, i) => s + i.price * i.qty, 0)
}

type QueueOrder = { status: string; served_at: string | null }

// Filter PostgREST (.or) yang membuang pesanan /order belum "Sudah Bayar"
export const UNCLAIMED_EXCLUDE = 'source.is.null,source.neq.customer,status.neq.open,customer_paid_at.not.is.null'

// Pesanan /order yang belum ditekan "Sudah Bayar": belum boleh terlihat di POS kasir
export function isUnclaimed(o: { source?: string | null; status: string; customer_paid_at?: string | null }): boolean {
  return o.source === 'customer' && o.status === 'open' && o.customer_paid_at === null
}

// 'done' = data lama (lunas + disajikan)
export function inQueue(o: QueueOrder): boolean {
  return o.status !== 'done' && (o.status === 'open' || !o.served_at)
}

export function isServed(o: QueueOrder): boolean {
  return o.status === 'done' || !!o.served_at
}

// Kode unik (points_to_earn) hanya untuk mencocokkan QRIS pesanan mandiri; tunai cukup total
export function qrisAmount(o: { total: number; points_to_earn: number; source: string }): number {
  return o.source === 'customer' ? o.total + o.points_to_earn : o.total
}

// Negatif = uang kurang
export function kembalian(due: number, received: number): number {
  return received - due
}

export type CustomerStage = 'unpaid' | 'issue' | 'waiting' | 'cooking' | 'ready'

// Tahap pesanan dari sisi pelanggan /order
// unpaid = belum menekan "Sudah Bayar" (hanya bila kolom customer_paid_at ada & null)
export function customerStage(o: QueueOrder & { payment_issue_at?: string | null; customer_paid_at?: string | null }): CustomerStage {
  if (isServed(o)) return 'ready'
  if (o.status === 'open' && o.customer_paid_at === null) return 'unpaid'
  if (o.status === 'open') return o.payment_issue_at ? 'issue' : 'waiting'
  return 'cooking'
}

type OptGroup = { name: string; choices: string[]; prices?: Record<string, number>; multi?: boolean; optional?: boolean }

export const isOptional = (g: OptGroup) => g.optional ?? !!g.multi

export function groupHint(g: OptGroup): string {
  return `${isOptional(g) ? 'Opsional' : 'Wajib'} · ${g.multi ? 'boleh lebih dari 1' : isOptional(g) ? 'maks 1' : 'pilih 1'}`
}
// Pilihan per grup. Grup "boleh lebih dari 1" boleh berisi pilihan yang sama berulang = jumlahnya
// (cth: ['+ Tahu', '+ Tahu'] = tambah tahu 2). Server menjumlahkan harga tiap entri opts.
export type Picked = Record<string, string[]>
export const MAX_PICK = 20

export function pickCount(picked: Picked, g: OptGroup, choice: string): number {
  return (picked[g.name] ?? []).filter(c => c === choice).length
}

// Atur jumlah satu pilihan di grup multi (0 = batal)
export function setPickCount(picked: Picked, g: OptGroup, choice: string, n: number): Picked {
  if (!g.multi) return n > 0 ? togglePick(picked, g, choice) : { ...picked, [g.name]: (picked[g.name] ?? []).filter(c => c !== choice) }
  const others = (picked[g.name] ?? []).filter(c => c !== choice)
  const count = Math.max(0, Math.min(MAX_PICK, Math.floor(n)))
  return { ...picked, [g.name]: [...others, ...Array(count).fill(choice)] }
}

export function togglePick(picked: Picked, g: OptGroup, choice: string): Picked {
  const cur = picked[g.name] ?? []
  const on = cur.includes(choice)
  const next = g.multi ? (on ? cur.filter(c => c !== choice) : [...cur, choice])
    : on && isOptional(g) ? [] : [choice]  // opsional pilih 1: ketuk lagi = batal
  return { ...picked, [g.name]: next }
}

export function pickedComplete(groups: OptGroup[], picked: Picked): boolean {
  return groups.every(g => isOptional(g) || (picked[g.name]?.length ?? 0) > 0)
}

// Item keranjang dari pilihan: label "Ayam (Pedas, 2x Tahu)" — pola jumlah sama dengan baris menu ("2x") —
// dan harga + tambahan × jumlah. Awalan "+ " pada nama pilihan dibuang bila ada jumlahnya.
export function pickedLine(base: { name: string; price: number }, groups: OptGroup[], picked: Picked) {
  const chosen = groups.flatMap(g => g.choices
    .map(c => ({ g: g.name, c, n: pickCount(picked, g, c), p: g.prices?.[c] ?? 0 }))
    .filter(x => x.n > 0))
  const label = chosen.map(x => x.n > 1 ? `${x.n}x ${x.c.replace(/^\+\s*/, '')}` : x.c).join(', ')
  return {
    name: label ? `${base.name} (${label})` : base.name,
    price: base.price + chosen.reduce((s, x) => s + x.p * x.n, 0),
    opts: chosen.flatMap(({ g, c, n }) => Array.from({ length: n }, () => ({ g, c }))),
    key: label,
  }
}

// Urutan kategori menu: Makanan, Tambahan, Cemilan, Minuman, lalu lainnya (abjad)
const CATEGORY_ORDER = ['makanan', 'menu utama', 'tambahan', 'cemilan', 'camilan', 'minuman']
export function sortCategories(cats: string[]): string[] {
  const rank = (c: string) => { const i = CATEGORY_ORDER.indexOf(c.trim().toLowerCase()); return i < 0 ? CATEGORY_ORDER.length : i }
  return [...cats].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'id'))
}

// ── Stok ──────────────────────────────────────────────────────────
type StockInfo = { id: string; name: string; available: boolean; stock: number | null }

/** Tidak bisa dipesan: ditandai Habis, atau stok dihitung dan tinggal 0. */
export function isSoldOut(m: Pick<StockInfo, 'available' | 'stock'>): boolean {
  return !m.available || m.stock === 0
}

/** Berapa porsi lagi yang boleh masuk keranjang untuk menu ini (stok null = tak terbatas). */
export function stockRoom(m: Pick<StockInfo, 'id' | 'available' | 'stock'>, cart: { menuId: string; qty: number }[], exceptKey?: string): number {
  if (isSoldOut(m)) return 0
  if (m.stock === null) return Infinity
  const used = cart.reduce((s, c) => s + (c.menuId === m.id && (c as { cartKey?: string }).cartKey !== exceptKey ? c.qty : 0), 0)
  return Math.max(0, m.stock - used)
}

/**
 * Sesuaikan keranjang dengan stok terbaru: buang menu yang habis/hilang,
 * kurangi jumlah yang melebihi sisa stok (dihitung gabungan semua baris menu yang sama).
 */
export function fitCartToStock<T extends { menuId: string; qty: number; name: string }>(cart: T[], menu: StockInfo[]): { cart: T[]; removed: string[]; reduced: string[] } {
  const byId = new Map(menu.map(m => [m.id, m]))
  const left = new Map<string, number>()
  const removed: string[] = []
  const reduced: string[] = []
  const out: T[] = []
  for (const c of cart) {
    const m = byId.get(c.menuId)
    if (!m || isSoldOut(m)) { removed.push(c.name); continue }
    if (m.stock === null) { out.push(c); continue }
    const room = left.get(m.id) ?? m.stock
    if (room <= 0) { removed.push(c.name); continue }
    const qty = Math.min(c.qty, room)
    if (qty < c.qty) reduced.push(c.name)
    left.set(m.id, room - qty)
    out.push(qty === c.qty ? c : { ...c, qty })
  }
  return { cart: out, removed, reduced }
}
