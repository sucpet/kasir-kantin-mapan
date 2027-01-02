import { test as setup, expect } from '@playwright/test'

// Login kasir sekali (akun dari .env.local: E2E_EMAIL / E2E_PASSWORD), simpan sesi untuk semua perangkat.
setup('login kasir', async ({ page }) => {
  await page.goto('/login')
  await page.fill('input[type="email"]', process.env.E2E_EMAIL!)
  await page.fill('input[type="password"]', process.env.E2E_PASSWORD!)
  await page.click('button[type="submit"]')
  await expect(page.getByRole('button', { name: 'Kelola' })).toBeVisible({ timeout: 20_000 })
  await page.context().storageState({ path: 'tests/e2e/.auth/kasir.json' })
})
