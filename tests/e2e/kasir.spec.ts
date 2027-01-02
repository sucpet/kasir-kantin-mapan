import { test, expect, type Page } from '@playwright/test'
import { guardWrites, watchErrors, Audit, sha256 } from './helpers'

// Halaman kasir (perlu login). Data dibaca dari database asli, semua tulis di-mock/diblok.
test.skip(!process.env.E2E_EMAIL, 'isi E2E_EMAIL & E2E_PASSWORD di .env.local')

const PIN = '2468'

async function openKasir(page: Page) {
  const hash = await sha256(PIN)
  const blocked = await guardWrites(page, {
    'POST orders': (_r, body) => ({
      ...(body as object), id: '00000000-0000-4000-8000-0000000e2e02', queue_no: 99,
      created_at: new Date().toISOString(), payment_method: null, paid_at: null, customer_paid_at: null,
    }),
  }, [
    // PIN Kelola palsu — PIN asli tidak dipakai/diubah
    ['GET', /^settings\?.*key=eq\.admin_pin_hash/, () => [{ value: hash }]],
  ])
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Kelola' })).toBeVisible()
  return blocked
}

/** Tambah satu menu ke keranjang POS (isi pilihan wajib bila ada). */
async function addFirstMenu(page: Page) {
  const card = page.locator('section button:not([disabled])').first()
  await expect(card).toBeVisible({ timeout: 15_000 })
  await card.click()
  const confirm = page.getByRole('button', { name: /Tambah ke Pesanan/ })
  if (await confirm.isVisible().catch(() => false)) {
    const dialog = page.locator('.fixed.inset-0').last()
    for (let i = 0; i < 8 && await confirm.isDisabled(); i++) {
      await dialog.locator('button:not([disabled])').filter({ hasNotText: /Tambah ke Pesanan|Batal|^[−+]$/ }).nth(i).click()
    }
    return true
  }
  return false
}

test('POS — tambah menu, simpan, Bayar Nanti / Bayar Sekarang', async ({ page }, info) => {
  const errors = watchErrors(page)
  const blocked = await openKasir(page)
  const audit = new Audit(page, info)
  await expect(page.locator('section button').first()).toBeVisible({ timeout: 15_000 })
  await audit.check('pos-awal')

  const hasOptions = await addFirstMenu(page)
  if (hasOptions) {
    await audit.check('pos-jendela-pilihan')
    await page.getByRole('button', { name: /Tambah ke Pesanan/ }).click()
  }
  // HP: keranjang dibuka dari bar bawah
  const cartBar = page.getByRole('button', { name: /^🛒/ })
  if (await cartBar.isVisible()) {
    await expect(cartBar).toContainText('1 item')
    await cartBar.click()
  }
  await expect(page.getByPlaceholder(/Catatan/).first()).toBeVisible()
  await audit.check('pos-keranjang')

  // wajib pilih jenis
  await page.getByRole('button', { name: /Simpan Pesanan/ }).click()
  await expect(page.getByText('Pilih Makan di Tempat atau Bungkus')).toBeVisible()
  await page.getByRole('button', { name: /Bungkus/ }).click()
  await page.getByRole('button', { name: /Simpan Pesanan/ }).click()

  await expect(page.getByText('Pembeli mau bayar sekarang?')).toBeVisible()
  await audit.check('pos-tanya-bayar')
  await page.getByRole('button', { name: /Bayar Sekarang/ }).click()
  await expect(page.getByRole('button', { name: /Simpan Bayar Tunai/ })).toBeVisible()
  await audit.check('pos-bayar')
  await page.getByRole('button', { name: 'Batal' }).click()
  await expect(page.getByRole('button', { name: /Simpan Bayar Tunai/ })).toBeHidden()

  expect(blocked).toContain('POST orders')
  expect(blocked).toContain('POST order_items')
  await audit.finish(errors)
})

test('Antrian', async ({ page }, info) => {
  const errors = watchErrors(page)
  await openKasir(page)
  const audit = new Audit(page, info)
  await page.getByRole('button', { name: /Antrian/ }).click()
  await page.waitForLoadState('networkidle')
  await audit.check('antrian')
  await audit.finish(errors)
})

test('Kelola — PIN, semua layar', async ({ page }, info) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  await openKasir(page)
  const audit = new Audit(page, info)
  await page.getByRole('button', { name: 'Kelola' }).click()
  await page.locator('input[placeholder="••••"]').first().fill(PIN)
  await audit.check('kelola-pin')
  await page.getByRole('button', { name: 'Buka' }).click()
  await expect(page.getByRole('button', { name: /Penjualan/ })).toBeVisible()
  await audit.check('kelola-beranda')

  const back = page.getByRole('button', { name: '← Kembali' })
  for (const tile of ['Penjualan', 'Stok Menu', 'Daftar Menu', 'Harga Bahan', 'Untung per Menu']) {
    await page.getByRole('button', { name: new RegExp(tile) }).first().click()
    await expect(back).toBeVisible()
    await page.waitForLoadState('networkidle')
    await audit.check(`kelola-${tile}`)
    await back.click()
  }

  await page.getByRole('button', { name: /Lainnya/ }).click()
  await audit.check('kelola-lainnya')
  for (const tile of ['Takaran & Biaya Tetap', 'Simulator Belanja', 'Stok Bahan']) {
    await page.getByRole('button', { name: new RegExp(tile) }).first().click()
    await page.waitForLoadState('networkidle')
    await audit.check(`kelola-${tile}`)
    await back.click()
  }

  await page.getByRole('button', { name: /Pengaturan \(printer/ }).click()
  await page.waitForLoadState('networkidle')
  await audit.check('kelola-pengaturan')
  await page.keyboard.press('Escape')
  await audit.finish(errors)
})
