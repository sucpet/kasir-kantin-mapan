import { test, expect, type Page } from '@playwright/test'
import { guardWrites, watchErrors, Audit, scrollAllToBottom } from './helpers'

// Halaman pelanggan. Tanpa login kasir; sesi pelanggan dipalsukan, semua tulis di-mock.
test.use({ storageState: { cookies: [], origins: [] } })

const SESSION = { phone: '081200000000', token: '00000000-0000-4000-8000-000000000e2e', name: 'Tes E2E', points: 0 }

async function openAsCustomer(page: Page) {
  const blocked = await guardWrites(page, {
    'POST rpc/customer_me': () => ({ name: SESSION.name, points: 0, phone: SESSION.phone }),
    'POST rpc/customer_orders': () => [],
    'POST rpc/customer_create_order': (_r, body) => {
      const items = (body as { p_items: { qty: number }[] }).p_items
      return { order_id: '00000000-0000-4000-8000-0000000e2e01', original_total: 10000 * items.length, safe_redeem: 0, net_total: 10000 * items.length, suffix: 12, new_points: 0 }
    },
    'POST rpc/order_progress': () => ({ status: 'open', served_at: null, payment_issue_at: null, queue_no: 7, customer_paid_at: null }),
    'POST rpc/customer_mark_paid': () => true,
    'POST rpc/customer_cancel_order': () => true,
  })
  await page.addInitScript(s => {
    sessionStorage.setItem('kantin_order_session', JSON.stringify({ ...s, loginAt: Date.now() }))
  }, SESSION)
  await page.goto('/order')
  await expect(page.getByRole('button', { name: /Menu/ }).first()).toBeVisible()
  return blocked
}

test('/order — login pelanggan', async ({ page }, info) => {
  const errors = watchErrors(page)
  await guardWrites(page)
  const audit = new Audit(page, info)
  await page.goto('/order')
  await expect(page.getByPlaceholder('08123456789')).toBeVisible()
  await audit.check('order-login')
  await audit.finish(errors)
})

test('/order — pilih menu, keranjang, kirim, Sudah Bayar', async ({ page }, info) => {
  const errors = watchErrors(page)
  const blocked = await openAsCustomer(page)
  const audit = new Audit(page, info)

  // tunggu menu dari database
  const addBtn = page.getByRole('button', { name: /^\+ Tambah$/ })
  await expect(addBtn.first()).toBeVisible({ timeout: 15_000 })
  await audit.check('order-menu')

  // scroll ke bawah — bar keranjang tidak boleh menutupi menu terakhir
  await scrollAllToBottom(page)
  await audit.check('order-menu-bawah')

  // tambah menu pertama (bila ada pilihan, jendela pilihan muncul)
  await addBtn.first().click()
  const sheetAdd = page.getByRole('button', { name: /ke Keranjang/ })
  if (await sheetAdd.isVisible().catch(() => false)) {
    await audit.check('order-jendela-pilihan')
    // pilih satu pilihan di tiap grup wajib
    for (let i = 0; i < 5 && await sheetAdd.isDisabled(); i++) {
      const choice = page.locator('.fixed.inset-0 button:not([disabled])').filter({ hasNotText: /Keranjang|Batal|Tambah|Kurangi/ }).nth(i)
      await choice.click()
    }
    await sheetAdd.click()
  }

  const cartBar = page.getByRole('button', { name: /🛒/ })
  await expect(cartBar).toBeVisible()
  await cartBar.click()
  await expect(page.getByRole('button', { name: /Kirim Pesanan/ })).toBeVisible()
  await audit.check('order-keranjang')

  await page.getByRole('button', { name: /Dibungkus/ }).click()
  await page.getByRole('button', { name: /Kirim Pesanan/ }).click()
  await expect(page.getByText('Selesaikan Pembayaran')).toBeVisible()
  await audit.check('order-bayar')

  await page.getByRole('button', { name: /^✅ Sudah Bayar$/ }).click()
  await expect(page.getByText(/tidak dapat dibatalkan/)).toBeVisible()
  await audit.check('order-konfirmasi-sudah-bayar')

  expect(blocked).toContain('POST rpc/customer_create_order')
  await audit.finish(errors)
})

test('/order — riwayat', async ({ page }, info) => {
  const errors = watchErrors(page)
  await openAsCustomer(page)
  const audit = new Audit(page, info)
  await page.getByRole('button', { name: /Riwayat/ }).click()
  await expect(page.getByText('Riwayat Pesanan')).toBeVisible()
  await audit.check('order-riwayat')
  await audit.finish(errors)
})
