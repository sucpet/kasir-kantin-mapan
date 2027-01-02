import { test, expect, type Page } from '@playwright/test'
import { guardWrites, watchErrors, Audit, Reply } from './helpers'

// Alur /order yang lengkap dengan menu & server PALSU (hasil pasti, database asli tidak disentuh).
test.use({ storageState: { cookies: [], origins: [] } })

const ORDER_ID = '00000000-0000-4000-8000-0000000e2e01'
const TOKEN = '00000000-0000-4000-8000-000000000e2e'

const item = (id: string, name: string, price: number, category: string, stock: number | null) => ({
  id, name, price, category, available: true, options: [], image_url: null,
  created_at: '2026-01-01T00:00:00Z', stock, stock_threshold: 1,
})

type State = {
  menu: ReturnType<typeof item>[]
  progress: { status: string; served_at: string | null; payment_issue_at: string | null; queue_no: number | null; customer_paid_at: string | null }
  createReply?: () => unknown
  checkReply: string
  loginReplies: unknown[]
  registerReply: unknown
  createBody?: { p_redeem_points: number; p_items: { menu_item_id: string; qty: number }[] }
}

function freshState(): State {
  return {
    menu: [
      item('m1', 'Nasi Ayam', 15000, 'Makanan', null),
      item('m2', 'Es Teh', 5000, 'Minuman', 2),
      item('m3', 'Tahu', 2000, 'Makanan', 0),
    ],
    progress: { status: 'open', served_at: null, payment_issue_at: null, queue_no: 7, customer_paid_at: null },
    checkReply: 'exists',
    loginReplies: [],
    registerReply: null,
  }
}

async function setup(page: Page, st: State, session?: { name: string; points: number }) {
  const blocked = await guardWrites(page, {
    'POST rpc/customer_check': () => st.checkReply,
    'POST rpc/customer_login': () => st.loginReplies.shift(),
    'POST rpc/customer_register': () => st.registerReply,
    'POST rpc/customer_me': () => ({ name: session?.name ?? 'Budi', points: session?.points ?? 0 }),
    'POST rpc/customer_orders': () => [],
    'POST rpc/customer_create_order': (_r, body) => {
      st.createBody = body as State['createBody']
      if (st.createReply) return st.createReply()
      const b = st.createBody!
      const total = b.p_items.reduce((s, i) => s + (st.menu.find(m => m.id === i.menu_item_id)?.price ?? 0) * i.qty, 0)
      const redeem = Math.min(b.p_redeem_points, total)
      return { order_id: ORDER_ID, original_total: total, safe_redeem: redeem, net_total: total - redeem, suffix: 12, new_points: 0 }
    },
    'POST rpc/order_progress': () => st.progress,
    'POST rpc/customer_mark_paid': () => { st.progress.customer_paid_at = new Date().toISOString(); return true },
    'POST rpc/customer_cancel_order': () => true,
  }, [
    ['GET', /^menu_items\?/, () => st.menu.filter(m => m.available)],
  ])
  if (session) {
    await page.addInitScript(s => {
      sessionStorage.setItem('kantin_order_session', JSON.stringify({ phone: '081234567890', token: s.token, name: s.name, points: s.points, loginAt: Date.now() }))
    }, { ...session, token: TOKEN })
  }
  await page.goto('/order')
  return blocked
}

const card = (page: Page, name: string) => page.locator('.grid > div').filter({ hasText: name })
const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

async function loginPhone(page: Page, phone: string) {
  await page.getByPlaceholder('08123456789').fill(phone)
  await btn(page, 'Masuk').click()
}

async function submitOrder(page: Page, audit?: Audit) {
  await card(page, 'Nasi Ayam').getByRole('button', { name: '+ Tambah' }).click()
  await page.getByRole('button', { name: /🛒/ }).click()
  if (audit) await audit.check('flow-keranjang')
  await btn(page, /Dibungkus/).click()
  await btn(page, /Kirim Pesanan/).click()
  await expect(page.getByText('Selesaikan Pembayaran')).toBeVisible()
}

// ── Login / daftar ──────────────────────────────────────────────

test('/order — masuk dengan PIN (salah dulu, lalu benar)', async ({ page }, info) => {
  const errors = watchErrors(page)
  const st = freshState()
  st.loginReplies = [
    { status: 'wrong_pin', remaining: 4 },
    { status: 'ok', token: TOKEN, name: 'Budi', points: 5000 },
  ]
  await setup(page, st)
  const audit = new Audit(page, info)

  await loginPhone(page, '12345')
  await expect(page.getByText(/Format nomor tidak valid/)).toBeVisible()

  await loginPhone(page, '0812-3456-7890')
  await expect(page.getByRole('heading', { name: 'Masukkan PIN' })).toBeVisible()
  await audit.check('flow-masukkan-pin')
  const pin = page.locator('input[type=password]').first()
  await pin.fill('111111')
  await btn(page, 'Masuk').click()
  await expect(page.getByText('PIN salah. Sisa 4 percobaan.')).toBeVisible()
  await audit.check('flow-pin-salah')

  await pin.fill('123456')
  await btn(page, 'Masuk').click()
  await expect(page.getByText('Budi')).toBeVisible()
  await expect(page.getByText('5.000 poin')).toBeVisible()
  await audit.finish(errors)
})

test('/order — PIN terkunci', async ({ page }, info) => {
  const errors = watchErrors(page)
  const st = freshState()
  st.loginReplies = [{ status: 'locked' }]
  await setup(page, st)
  const audit = new Audit(page, info)
  await loginPhone(page, '081234567890')
  await page.locator('input[type=password]').first().fill('111111')
  await btn(page, 'Masuk').click()
  await expect(page.getByText(/Terlalu banyak percobaan/)).toBeVisible()
  await audit.check('flow-pin-terkunci')
  await audit.finish(errors)
})

test('/order — buat PIN pertama kali', async ({ page }, info) => {
  const errors = watchErrors(page)
  const st = freshState()
  st.checkReply = 'needs_pin'
  st.loginReplies = [{ status: 'ok', token: TOKEN, name: 'Sari', points: 0 }]
  await setup(page, st)
  const audit = new Audit(page, info)
  await loginPhone(page, '081234567890')
  await expect(page.getByRole('heading', { name: 'Buat PIN' })).toBeVisible()
  const [pin, again] = [page.locator('input[type=password]').nth(0), page.locator('input[type=password]').nth(1)]
  await pin.fill('123456')
  await again.fill('654321')
  await btn(page, /Simpan PIN/).click()
  await expect(page.getByText('Konfirmasi PIN tidak sama')).toBeVisible()
  await audit.check('flow-buat-pin')
  await again.fill('123456')
  await btn(page, /Simpan PIN/).click()
  await expect(page.getByText('Sari')).toBeVisible()
  await audit.finish(errors)
})

test('/order — daftar akun baru', async ({ page }, info) => {
  const errors = watchErrors(page)
  const st = freshState()
  st.checkReply = 'not_found'
  st.registerReply = { status: 'ok', token: TOKEN, name: 'Pelanggan Baru', points: 0 }
  const blocked = await setup(page, st)
  const audit = new Audit(page, info)
  await loginPhone(page, '081299998888')
  await expect(page.getByRole('heading', { name: 'Daftar' })).toBeVisible()
  await expect(page.getByPlaceholder('08123456789')).toHaveValue('081299998888')
  await btn(page, 'Daftar').click()
  await expect(page.getByText('Nama wajib diisi')).toBeVisible()
  await audit.check('flow-daftar')

  await page.getByPlaceholder('Nama kamu').fill('Pelanggan Baru')
  await page.locator('input[type=password]').nth(0).fill('123456')
  await page.locator('input[type=password]').nth(1).fill('123456')
  await btn(page, 'Daftar').click()
  await expect(page.getByText('Pelanggan Baru')).toBeVisible()
  expect(blocked).toContain('POST rpc/customer_register')
  await audit.finish(errors)
})

// ── Pesanan ─────────────────────────────────────────────────────

test('/order — tukar poin', async ({ page }, info) => {
  const errors = watchErrors(page)
  const st = freshState()
  await setup(page, st, { name: 'Budi', points: 5000 })
  const audit = new Audit(page, info)
  await card(page, 'Nasi Ayam').getByRole('button', { name: '+ Tambah' }).click()
  await page.getByRole('button', { name: /🛒/ }).click()
  await expect(page.getByText(/Poin kamu/)).toBeVisible()
  await btn(page, 'Pakai Semua').click()
  await expect(page.getByText('Diskon poin')).toBeVisible()
  await expect(btn(page, /Kirim Pesanan/)).toContainText('10.000')
  await audit.check('flow-tukar-poin')
  await btn(page, /Dibungkus/).click()
  await btn(page, /Kirim Pesanan/).click()
  await expect(page.getByText('Selesaikan Pembayaran')).toBeVisible()
  expect(st.createBody?.p_redeem_points).toBe(5000)
  await expect(page.getByText(/Poin ditukar/).first()).toBeVisible()
  await audit.check('flow-bayar-dengan-poin')
  await audit.finish(errors)
})

test('/order — batalkan sebelum bayar', async ({ page }, info) => {
  const errors = watchErrors(page)
  const st = freshState()
  const blocked = await setup(page, st, { name: 'Budi', points: 0 })
  const audit = new Audit(page, info)
  await submitOrder(page)
  await btn(page, 'Batalkan Pesanan').click()
  await expect(page.getByText('Batalkan pesanan?')).toBeVisible()
  await audit.check('flow-konfirmasi-batal')
  await btn(page, 'Ya, Batalkan').click()
  // keranjang dibuka lagi dengan isi yang sama
  await expect(btn(page, /Kirim Pesanan/)).toBeVisible()
  await expect(page.getByText('Nasi Ayam').last()).toBeVisible()
  expect(blocked).toContain('POST rpc/customer_cancel_order')
  await audit.finish(errors)
})

test('/order — tahap setelah bayar: tunggu, belum masuk, dibuat, siap', async ({ page }, info) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  const st = freshState()
  await setup(page, st, { name: 'Budi', points: 0 })
  const audit = new Audit(page, info)
  await submitOrder(page, audit)
  await btn(page, '✅ Sudah Bayar').click()
  await btn(page, '✅ Ya, Sudah Bayar').click()

  const poll = { timeout: 12_000 } // halaman cek status tiap 5 detik
  await expect(page.getByText('Menunggu Konfirmasi Kasir').first()).toBeVisible(poll)
  await audit.check('flow-tahap-menunggu')

  st.progress.payment_issue_at = new Date().toISOString()
  await expect(page.getByText('Pembayaran Belum Diterima').first()).toBeVisible(poll)
  // layar naik sendiri ke kotak status — pelanggan tidak perlu menggulir
  await expect(page.getByText('Pembayaran Belum Diterima').first()).toBeInViewport()
  await audit.check('flow-tahap-belum-masuk')

  st.progress = { ...st.progress, payment_issue_at: null, status: 'paid' }
  await expect(page.getByText('Sedang Dibuat...').first()).toBeVisible(poll)
  await audit.check('flow-tahap-dibuat')

  st.progress = { ...st.progress, served_at: new Date().toISOString() }
  await expect(page.getByText('Pesanan Siap! Silakan Diambil').first()).toBeVisible(poll)
  await audit.check('flow-tahap-siap')
  await audit.finish(errors)
})

// ── Stok ────────────────────────────────────────────────────────

test('/order — stok: habis, batas jumlah, habis saat memilih', async ({ page }, info) => {
  const errors = watchErrors(page)
  const st = freshState()
  await setup(page, st, { name: 'Budi', points: 0 })
  const audit = new Audit(page, info)

  // menu stok 0 tidak bisa dipesan
  await expect(card(page, 'Tahu').getByText('Stok Habis')).toBeVisible()
  await expect(card(page, 'Tahu').getByRole('button', { name: '+ Tambah' })).toHaveCount(0)

  // stok 2 → tombol + berhenti di 2
  const esTeh = card(page, 'Es Teh')
  await esTeh.getByRole('button', { name: '+ Tambah' }).click()
  await esTeh.getByRole('button', { name: 'Tambah', exact: true }).click()
  await expect(esTeh.getByRole('textbox', { name: 'Jumlah' })).toHaveValue('2')
  await expect(esTeh.getByRole('button', { name: 'Tambah', exact: true })).toBeDisabled()
  await audit.check('flow-stok-batas')

  // Es Teh habis selagi memilih → saat kirim, keranjang disesuaikan
  await card(page, 'Nasi Ayam').getByRole('button', { name: '+ Tambah' }).click()
  st.menu[1] = { ...st.menu[1], stock: 0 }
  await page.getByRole('button', { name: /🛒/ }).click()
  await btn(page, /Dibungkus/).click()
  await btn(page, /Kirim Pesanan/).click()
  await expect(page.getByText(/Maaf, sudah habis: Es Teh/)).toBeVisible()
  await expect(page.getByText(/Keranjang sudah disesuaikan/)).toBeVisible()
  await audit.check('flow-stok-habis-saat-kirim')
  expect(st.createBody).toBeUndefined()

  // server menolak (dua pelanggan memesan stok terakhir bersamaan)
  st.createReply = () => new Reply(400, { code: 'P0001', message: 'stok habis: Nasi Ayam', details: null, hint: null })
  await btn(page, /Kirim Pesanan/).click()
  await expect(page.getByText(/baru saja habis/)).toBeVisible()
  await audit.finish(errors.filter(e => !/400/.test(e)))
})
