import { test, expect } from '@playwright/test'
import { guardWrites, watchErrors, Audit } from './helpers'

test.use({ storageState: { cookies: [], origins: [] } })

test('login kasir — tampilan & password salah', async ({ page }, info) => {
  const errors = watchErrors(page)
  await guardWrites(page)
  await page.route('**/auth/v1/token**', r => r.fulfill({ status: 400, json: { error: 'invalid_grant', error_description: 'Invalid login credentials' } }))
  const audit = new Audit(page, info)
  await page.goto('/')
  await expect(page).toHaveURL(/\/login/)
  await audit.check('login')
  await page.fill('input[type="email"]', 'salah@contoh.com')
  await page.fill('input[type="password"]', 'salah123')
  await page.click('button[type="submit"]')
  await expect(page.getByText('Email atau password salah')).toBeVisible()
  await audit.check('login-salah')
  await audit.finish(errors.filter(e => !/400|invalid/i.test(e)))
})
