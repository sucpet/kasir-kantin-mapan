import { expect, type Page, type TestInfo, type Route } from '@playwright/test'

export const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''

// RPC yang hanya membaca — boleh diteruskan ke database asli
const READ_RPC = new Set(['order_progress', 'customer_check'])

type Mock = (route: Route, body: unknown) => unknown | Promise<unknown>

/**
 * Tes berjalan terhadap database ASLI. Semua operasi tulis (insert/update/delete/RPC/upload)
 * dicegat: pakai mock bila ada, selain itu dibalas kosong. Tidak ada data asli yang berubah.
 * Kembalikan daftar tulis yang dicegat (untuk dicek di tes).
 */
export async function guardWrites(page: Page, mocks: Record<string, Mock> = {}, rules: [string, RegExp, Mock][] = []) {
  const blocked: string[] = []
  await page.route(`${SUPABASE}/rest/v1/**`, async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.replace('/rest/v1/', '')
    const method = req.method()
    const key = `${method} ${path}`
    const full = `${path}?${decodeURIComponent(url.searchParams.toString())}`
    const mock = mocks[key] ?? rules.find(([m, re]) => m === method && re.test(full))?.[2]
    if (method === 'GET' || method === 'HEAD') {
      if (mock) return fulfillJson(route, await mock(route, null))
      return route.continue()
    }
    if (path.startsWith('rpc/') && READ_RPC.has(path.slice(4)) && !mock) return route.continue()
    blocked.push(key)
    let body: unknown = null
    try { body = req.postDataJSON() } catch {}
    if (mock) return fulfillJson(route, await mock(route, body))
    return route.fulfill({ status: 204, body: '' })
  })
  await page.route(`${SUPABASE}/storage/v1/**`, route =>
    route.request().method() === 'GET' ? route.continue() : (blocked.push('storage'), route.fulfill({ status: 200, json: { Key: 'e2e' } })))
  return blocked
}

/** Balasan mock dengan status HTTP tertentu (mis. error dari database). */
export class Reply {
  constructor(public status: number, public json: unknown) {}
}

function fulfillJson(route: Route, data: unknown) {
  if (data instanceof Reply) return route.fulfill({ status: data.status, json: data.json })
  return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data ?? null) })
}

/** Kumpulkan error JS & console.error; gagal di akhir tes bila ada. */
export function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  page.on('console', m => {
    if (m.type() !== 'error') return
    const t = m.text()
    // jaringan yang sengaja kita blok / realtime websocket di headless bukan bug aplikasi
    if (/Failed to load resource|WebSocket|realtime|ERR_FAILED|favicon|Bluetooth/i.test(t)) return
    errors.push(`console: ${t}`)
  })
  return errors
}

export type LayoutIssue = string

/**
 * Cek tata letak layar saat ini:
 * - tidak ada geser ke samping (scroll horizontal) di halaman
 * - tombol/input yang terlihat tidak terpotong keluar layar (kecuali di dalam baris yang memang bisa digeser)
 * - tombol cukup besar untuk jari (≥ 32px) di perangkat sentuh
 * - teks tidak terlalu kecil (≥ 11px)
 */
export async function auditLayout(page: Page, where: string, opts: { touch: boolean; minTap?: number; minFont?: number }): Promise<LayoutIssue[]> {
  await page.waitForTimeout(250) // animasi modal
  const issues = await page.evaluate(({ touch, minTap, minFont }) => {
    const out: string[] = []
    const vw = document.documentElement.clientWidth
    const vh = window.innerHeight
    const sw = document.documentElement.scrollWidth
    if (sw > vw + 1) out.push(`halaman bisa digeser ke samping (${sw}px > layar ${vw}px)`)

    const label = (el: Element) => {
      const t = ((el as HTMLElement).innerText || (el as HTMLInputElement).placeholder || el.getAttribute('aria-label') || el.tagName).trim().replace(/\s+/g, ' ')
      return `"${t.slice(0, 40)}"`
    }
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) return false
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false
      if (el.closest('[aria-hidden="true"], [inert]')) return false
      // tertutup popup/panel lain → pengguna tidak melihatnya
      const x = Math.min(Math.max(r.left + r.width / 2, 1), vw - 1)
      const y = Math.min(Math.max(r.top + Math.min(r.height / 2, 10), 1), vh - 1)
      if (r.bottom < 0 || r.top > vh) return !!el.closest('[class*="overflow"]')
      const top = document.elementFromPoint(x, y)
      return !top || el.contains(top) || top.contains(el)
    }
    // di dalam kontainer yang bisa digeser / dipotong sengaja → bukan masalah
    const inScroller = (el: Element, axis: 'x' | 'y') => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const cs = getComputedStyle(p)
        const ov = axis === 'x' ? cs.overflowX : cs.overflowY
        if (ov === 'auto' || ov === 'scroll') return true
      }
      return false
    }

    // bisa digulir sampai elemen ini? (ada kontainer/halaman yang masih bisa di-scroll ke bawah)
    // html/body dengan overflow hidden = halaman tidak bisa digulir jari (Playwright tetap bisa, jadi dicek manual)
    const pageLocked = [document.documentElement, document.body].some(e => getComputedStyle(e).overflowY === 'hidden')
    const canScrollTo = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) return true
      }
      return !pageLocked && document.documentElement.scrollHeight > vh + 1
    }
    if (pageLocked) {
      for (const el of [document.documentElement, document.body]) {
        if (el.scrollHeight > vh + 1 || el.scrollTop > 0) { out.push(`halaman lebih tinggi dari layar (${el.scrollHeight}px > ${vh}px) tapi tidak bisa digulir`); break }
      }
    }
    const seen = new Set<string>()
    const add = (s: string) => { if (!seen.has(s)) { seen.add(s); out.push(s) } }

    for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')) {
      if (!visible(el)) continue
      const r = el.getBoundingClientRect()
      if ((r.left < -1 || r.right > vw + 1) && !inScroller(el, 'x')) add(`terpotong di samping: ${label(el)} (${Math.round(r.left)}..${Math.round(r.right)} dari ${vw})`)
      if (r.bottom > vh + 1 && !canScrollTo(el)) add(`terpotong di bawah layar & tidak bisa di-scroll: ${label(el)}`)
      if (touch && !(el as HTMLInputElement).disabled && el.tagName !== 'A') {
        const small = Math.min(r.width, r.height)
        const isCheck = el.tagName === 'INPUT' && /checkbox|radio|file/.test((el as HTMLInputElement).type)
        if (!isCheck && Math.round(small) < minTap) add(`tombol kecil (${Math.round(r.width)}×${Math.round(r.height)}px): ${label(el)}`)
      }
    }

    // area daftar yang bisa di-scroll tapi terjepit (isi tidak kelihatan)
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el)
      if (!/auto|scroll/.test(cs.overflowY) || !visible(el) || el.children.length === 0) continue
      const r = el.getBoundingClientRect()
      if (el.scrollHeight > el.clientHeight + 4 && r.height < 64) add(`area daftar terjepit (tinggi ${Math.round(r.height)}px, isi ${el.scrollHeight}px): ${label(el.children[0])}`)
    }

    // teks terlalu kecil
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let smallText = 0
    let sample = ''
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = n.textContent?.trim()
      const el = n.parentElement
      if (!t || !el || !visible(el)) continue
      const fs = parseFloat(getComputedStyle(el).fontSize)
      if (fs < minFont) { smallText++; if (!sample) sample = `"${t.slice(0, 30)}" ${fs.toFixed(1)}px` }
    }
    if (smallText) out.push(`teks terlalu kecil di ${smallText} tempat, cth ${sample}`)

    // dialog/modal harus muat di layar atau bisa di-scroll
    for (const d of document.querySelectorAll('[role=dialog], .fixed.inset-0 > *')) {
      if (!visible(d)) continue
      const r = d.getBoundingClientRect()
      const cs = getComputedStyle(d)
      const scrollable = /auto|scroll/.test(cs.overflowY) || d.querySelector('[class*="overflow-y-auto"], [class*="overflow-auto"]')
      if ((r.bottom > vh + 1 || r.top < -1) && !scrollable) add(`jendela popup lebih tinggi dari layar dan tidak bisa di-scroll (${Math.round(r.height)}px > ${vh}px)`)
      if (r.right > vw + 1 || r.left < -1) add(`jendela popup lebih lebar dari layar (${Math.round(r.width)}px)`)
    }
    return out
  }, { touch: opts.touch, minTap: opts.minTap ?? 32, minFont: opts.minFont ?? 11 })
  return issues.map(i => `[${where}] ${i}`)
}

/** Kumpulkan masalah tata letak per tes, lampirkan ke laporan, gagal di akhir bila ada. */
export class Audit {
  issues: string[] = []
  constructor(private page: Page, private info: TestInfo) {}
  get touch() { return !!this.info.project.use.hasTouch }
  async check(where: string) {
    this.issues.push(...await auditLayout(this.page, where, { touch: this.touch }))
    await this.page.screenshot({ path: this.info.outputPath(`${where.replace(/[^a-z0-9]+/gi, '-')}.png`), fullPage: false })
  }
  async finish(errors: string[]) {
    await this.info.attach('layout-issues.txt', { body: this.issues.join('\n') || 'OK', contentType: 'text/plain' })
    const { appendFileSync, mkdirSync } = await import('node:fs')
    mkdirSync('test-results', { recursive: true })
    appendFileSync('test-results/audit.jsonl', JSON.stringify({ project: this.info.project.name, test: this.info.title, issues: this.issues, errors }) + '\n')
    expect.soft(errors, 'error JavaScript').toEqual([])
    expect(this.issues, 'masalah tata letak').toEqual([])
  }
}

export const sha256 = async (s: string) => {
  const { createHash } = await import('node:crypto')
  return createHash('sha256').update(s).digest('hex')
}

/** Gulir halaman & semua area yang bisa di-scroll sampai bawah (wheel tidak ada di WebKit mobile). */
export async function scrollAllToBottom(page: Page) {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
    for (const el of document.querySelectorAll('*')) {
      const cs = getComputedStyle(el)
      if (/auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight
    }
  })
}
