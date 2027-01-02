import { defineConfig, devices } from '@playwright/test'
import fs from 'node:fs'

// Baca .env.local (Supabase URL + kredensial E2E) tanpa dependensi tambahan
for (const line of fs.existsSync('.env.local') ? fs.readFileSync('.env.local', 'utf8').split('\n') : []) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
}

const PORT = 3100
const AUTH = 'tests/e2e/.auth/kasir.json'
const hasLogin = !!(process.env.E2E_EMAIL && process.env.E2E_PASSWORD)

// Perangkat yang dipakai di kantin: HP Android/iPhone, tablet Android, iPad, laptop/komputer.
// chromium ≈ Chrome Android / Chrome / Brave / Edge; webkit ≈ Safari iPhone/iPad/Mac.
const DEVICES = [
  { name: 'hp-android',           use: { ...devices['Pixel 7'] } },
  { name: 'hp-android-kecil',     use: { ...devices['Galaxy S9+'] } },
  { name: 'iphone',               use: { ...devices['iPhone 15'] } },
  { name: 'iphone-se',            use: { ...devices['iPhone SE (3rd gen)'] } },
  { name: 'tablet-android',       use: { ...devices['Galaxy Tab S9'] } },
  { name: 'tablet-android-land',  use: { ...devices['Galaxy Tab S9 landscape'] } },
  { name: 'ipad',                 use: { ...devices['iPad (gen 7)'] } },
  { name: 'ipad-pro-land',        use: { ...devices['iPad Pro 11 landscape'] } },
  { name: 'laptop',               use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } },
  { name: 'desktop-fullhd',       use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } } },
  { name: 'mac-safari',           use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
]

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
    ...DEVICES.map(d => ({
      ...d,
      testIgnore: /auth\.setup\.ts/,
      dependencies: hasLogin ? ['setup'] : [],
      use: { ...d.use, ...(hasLogin ? { storageState: AUTH } : {}) },
    })),
  ],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: true,
    timeout: 240_000,
  },
})
