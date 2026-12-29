import { ReceiptLine, receiptHtml, receiptText } from './receipt'
import { getLogoUrl } from './receiptLogo'

// BLE Thermal Printer — Web Bluetooth API
// Bekerja di Chrome/Edge (Android, Mac, Windows) lewat HTTPS atau localhost; tidak di Safari/iOS

let _device: BluetoothDevice | null = null
let _char: BluetoothRemoteGATTCharacteristic | null = null
let _manualOff = false                       // user menekan "Putus": jangan sambung ulang
let _retryTimer: ReturnType<typeof setTimeout> | null = null
let _retryCount = 0
const _bound = new WeakSet<BluetoothDevice>()
const _listeners = new Set<(name: string | null) => void>()

// Printer terakhir disimpan agar bisa disambung ulang otomatis (setelah putus / refresh)
const SAVED_KEY = 'printer_device'
type Saved = { id: string; name: string | null }

function savedPrinter(): Saved | null {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') } catch { return null }
}

// UUID service/characteristic untuk printer BLE yang umum
// Dicoba satu per satu sampai ada yang cocok
const BLE_CONFIGS = [
  // Generic / Zjiang / Xprinter / banyak printer China
  { service: '000018f0-0000-1000-8000-00805f9b34fb', write: '00002af1-0000-1000-8000-00805f9b34fb' },
  // Nordic UART Service — dipakai banyak printer BLE modern
  { service: '6e400001-b5a3-f393-e0a9-e50e24dcca9e', write: '6e400002-b5a3-f393-e0a9-e50e24dcca9e' },
  // Peripage / Phomemo
  { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', write: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f' },
  // ISSC / Microchip
  { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', write: '49535343-8841-43f4-a8d4-ecbe34729bb3' },
]

export function isMockMode(): boolean {
  if (typeof localStorage === 'undefined') return false
  return localStorage.getItem('printer_mock') === 'true'
}

export function isConnected(): boolean {
  return isMockMode() || (!!_device?.gatt?.connected && !!_char)
}

export function getDeviceName(): string | null {
  if (isMockMode()) return 'Mock Printer (Test)'
  return _device?.name ?? null
}

export function savedPrinterName(): string | null {
  return typeof localStorage === 'undefined' ? null : savedPrinter()?.name ?? null
}

// Dipanggil setiap status berubah: nama printer saat tersambung, null saat terputus
export function onPrinterChange(cb: (name: string | null) => void): () => void {
  _listeners.add(cb)
  return () => { _listeners.delete(cb) }
}
const notify = (name: string | null) => _listeners.forEach(cb => cb(name))

type BluetoothWithDevices = { requestDevice: (o: object) => Promise<BluetoothDevice>; getDevices?: () => Promise<BluetoothDevice[]> }
const bt = () => (navigator as Navigator & { bluetooth?: BluetoothWithDevices }).bluetooth

// Sambungkan GATT & cari characteristic tulis; tidak butuh tekan tombol, jadi bisa dipakai sambung ulang
async function attach(device: BluetoothDevice): Promise<string> {
  let server: BluetoothRemoteGATTServer
  try {
    server = await device.gatt!.connect()
  } catch (e) {
    // Browser menolak perangkat Bluetooth Classic (bukan BLE) dengan "Unsupported device"
    if (e instanceof Error && /unsupported/i.test(e.message)) {
      throw new Error(`"${device.name ?? 'Perangkat ini'}" tersambung sebagai Bluetooth biasa, bukan BLE. Coba pilih nama lain di daftar (sering berakhiran BLE/LE), dan hapus printer dari pengaturan Bluetooth HP/Mac.`)
    }
    throw e
  }

  let found: BluetoothRemoteGATTCharacteristic | null = null
  for (const cfg of BLE_CONFIGS) {
    try {
      const svc = await server.getPrimaryService(cfg.service)
      found = await svc.getCharacteristic(cfg.write)
      break
    } catch {
      // coba config berikutnya
    }
  }
  if (!found) {
    device.gatt?.disconnect()
    throw new Error('Printer tidak dikenali. Pastikan printer BLE Anda sudah dinyalakan dan dekat.')
  }

  _device = device
  _char = found
  _retryCount = 0
  if (!_bound.has(device)) {
    _bound.add(device)
    device.addEventListener('gattserverdisconnected', () => {
      _char = null
      notify(null)
      if (!_manualOff && _device === device) scheduleReconnect()
    })
  }
  const name = device.name ?? 'Printer BLE'
  localStorage.setItem(SAVED_KEY, JSON.stringify({ id: device.id, name: device.name ?? null } satisfies Saved))
  notify(name)
  flushQueue()
  return name
}

// Satu percobaan sambung pada satu waktu
let _attaching: Promise<string> | null = null
let _lastError: string | null = null
export const lastPrinterError = () => _lastError

function tryAttach(device: BluetoothDevice): Promise<string> {
  if (!_attaching) {
    _attaching = attach(device)
      .then(n => { _lastError = null; return n })
      .catch(e => { _lastError = e instanceof Error ? e.message : String(e); throw e })
      .finally(() => { _attaching = null })
  }
  return _attaching
}

// Coba lagi terus selama halaman terbuka: 1s, 2s, 3s, lalu tiap 5s
function scheduleReconnect() {
  if (_retryTimer || !_device) return
  const delay = [1000, 2000, 3000][_retryCount] ?? 5000
  _retryCount++
  _retryTimer = setTimeout(async () => {
    _retryTimer = null
    if (_manualOff || !_device || isConnected()) return
    try { await tryAttach(_device) } catch { scheduleReconnect() }
  }, delay)
}

// Sambung begitu printer terdengar memancarkan sinyal (lebih cepat dari menunggu timer)
type WatchableDevice = BluetoothDevice & { watchAdvertisements?: () => Promise<void> }
function watchDevice(device: WatchableDevice) {
  if (!device.watchAdvertisements || _bound.has(device)) return
  device.addEventListener('advertisementreceived', () => {
    if (!_manualOff && _device === device && !isConnected()) tryAttach(device).catch(() => {})
  })
  device.watchAdvertisements().catch(() => {})
}

// Coba sekarang juga (dipakai saat halaman difokuskan, disentuh, atau tombol Print ditekan)
export async function reconnectNow(timeoutMs = 4000): Promise<boolean> {
  if (isConnected()) return true
  if (_manualOff || typeof localStorage === 'undefined' || !savedPrinter()) return false
  if (!_device) { await autoReconnect(); return isConnected() }
  await Promise.race([tryAttach(_device).catch(() => {}), new Promise(r => setTimeout(r, timeoutMs))])
  return isConnected()
}

// Browser bisa menyambung ulang setelah refresh tanpa jendela pilih perangkat?
export function canAutoReconnect(): boolean {
  return typeof navigator !== 'undefined' && !!bt()?.getDevices
}

export async function connectPrinter(): Promise<string> {
  const b = typeof navigator === 'undefined' ? undefined : bt()
  if (!b) throw new Error('Browser ini tidak bisa Bluetooth. Buka di Google Chrome (Android, Mac, atau Windows).')
  const device = await b.requestDevice({ acceptAllDevices: true, optionalServices: BLE_CONFIGS.map(c => c.service) })
  _manualOff = false
  _findTries = 0
  return tryAttach(device)
}

// Saat aplikasi dibuka: sambungkan lagi printer tersimpan tanpa jendela pilih perangkat.
// Butuh navigator.bluetooth.getDevices() (Chrome/Brave dengan flag "new permissions backend").
let _findTries = 0
let _wakeBound = false
export async function autoReconnect(): Promise<'connected' | 'unsupported' | 'none' | 'retrying'> {
  if (typeof navigator === 'undefined' || isMockMode() || isConnected()) return 'none'
  const saved = savedPrinter()
  if (!saved || _manualOff) return 'none'
  const b = bt()
  if (!b?.getDevices) { _lastError = 'Browser belum mengizinkan sambung otomatis (getDevices tidak ada)'; return 'unsupported' }
  bindWakeEvents()
  const devices = await b.getDevices().catch(() => [] as BluetoothDevice[])
  const device = devices.find(d => d.id === saved.id) ?? devices.find(d => saved.name && d.name === saved.name)
  if (!device) {
    // daftar perangkat kadang belum siap tepat saat halaman dimuat: cari lagi beberapa kali
    _lastError = 'Printer tersimpan belum ditemukan browser'
    if (_findTries++ < 10) setTimeout(() => { autoReconnect() }, 3000)
    return 'retrying'
  }
  _device = device
  watchDevice(device)
  try { await tryAttach(device); return 'connected' } catch { scheduleReconnect(); return 'retrying' }
}

// Halaman kembali difokuskan / disentuh → coba sambung saat itu juga
function bindWakeEvents() {
  if (_wakeBound || typeof window === 'undefined') return
  _wakeBound = true
  let last = 0
  const wake = () => {
    if (Date.now() - last < 3000 || isConnected() || _manualOff || !savedPrinter()) return
    last = Date.now()
    reconnectNow().catch(() => {})
  }
  window.addEventListener('focus', wake)
  window.addEventListener('pointerdown', wake)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake() })
}

export function disconnectPrinter() {
  _manualOff = true
  if (_retryTimer) { clearTimeout(_retryTimer); _retryTimer = null }
  const d = _device
  _device = null
  _char = null
  d?.gatt?.disconnect()
  localStorage.removeItem(SAVED_KEY)
  notify(null)
}

// Kirim data ke printer dalam chunk (BLE MTU ~100 bytes per write)
export async function sendRaw(data: Uint8Array): Promise<void> {
  if (!_char) throw new Error('Printer belum terhubung')
  const CHUNK = 100
  for (let i = 0; i < data.length; i += CHUNK) {
    await _char.writeValue(data.slice(i, i + CHUNK))
    // Jeda kecil agar buffer printer tidak overflow
    await new Promise(r => setTimeout(r, 20))
  }
}

const ESC_INIT = [0x1B, 0x40, 0x1B, 0x74, 0x00]   // reset + code page PC437
const BOLD_ON = [0x1B, 0x45, 0x01]
const BOLD_OFF = [0x1B, 0x45, 0x00]
const ALIGN = (n: 0 | 1) => [0x1B, 0x61, n]        // 0 kiri, 1 tengah
const SIZE = (n: number) => [0x1D, 0x21, n]       // 0x11 = lebar & tinggi 2×, 0x00 = normal
// Maju 3 baris agar baris terakhir lewat gerigi sobek. Tanpa perintah potong (GS V):
// printer tanpa pisau (mis. RPP02N) malah memajukan kertas jauh ke "posisi potong".
const FEED_END = [0x1B, 0x64, 0x03]

// Teks → byte ASCII (printer thermal tidak mengenal emoji/huruf non-ASCII)
function ascii(s: string): number[] {
  return [...s.replace(/[^\x00-\x7F]/g, '?')].map(c => c.charCodeAt(0))
}

// Struk → perintah ESC/POS: logo (raster), lalu baris teks 32 kolom; baris bold diberi ESC E
export function toEscPos(lines: ReceiptLine[], logo: number[] | null = null): Uint8Array {
  const bytes: number[] = [...ESC_INIT, ...BOLD_OFF]
  if (logo) bytes.push(...ALIGN(1), ...logo, 0x0A, ...ALIGN(0))
  for (const ln of lines) {
    if (ln.t === 'big') {
      // ESC J 20: maju 20 titik (±2,5 mm) agar nomor tidak mepet ke baris Tanggal
      bytes.push(...ALIGN(1), ...SIZE(0x11), ...BOLD_ON, ...ascii(ln.s), 0x0A, ...SIZE(0), ...BOLD_OFF, ...ALIGN(0), 0x1B, 0x4A, 20)
      continue
    }
    const bold = 'bold' in ln && !!ln.bold
    const tall = ln.t === 'left' && !!ln.tall   // GS ! 0x01: tinggi 2×, lebar tetap → tetap 32 kolom di 58 mm
    if (bold) bytes.push(...BOLD_ON)
    if (tall) bytes.push(...SIZE(0x01))
    bytes.push(...ascii(receiptText([ln])), 0x0A)
    if (tall) bytes.push(...SIZE(0))
    if (bold) bytes.push(...BOLD_OFF)
  }
  bytes.push(...FEED_END)
  return new Uint8Array(bytes)
}

// Logo → raster hitam-putih (GS v 0), lebar 256 titik: muat di kertas 58 mm (384) maupun 80 mm (576)
const LOGO_DOTS = 256
const LOGO_MAX_H = 200
let _logoCache: { url: string; data: number[] | null } | null = null

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = url
  })
}

async function logoRaster(url: string): Promise<number[] | null> {
  if (_logoCache?.url === url) return _logoCache.data
  let data: number[] | null = null
  try {
    const img = await loadImage(url)
    const w = LOGO_DOTS
    const h = Math.max(1, Math.min(LOGO_MAX_H, Math.round(img.naturalHeight * w / img.naturalWidth)))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const px = ctx.getImageData(0, 0, w, h).data
    const rowBytes = w / 8
    data = [0x1D, 0x76, 0x30, 0x00, rowBytes & 0xFF, rowBytes >> 8, h & 0xFF, h >> 8]
    for (let y = 0; y < h; y++) {
      for (let bx = 0; bx < rowBytes; bx++) {
        let b = 0
        for (let bit = 0; bit < 8; bit++) {
          const i = (y * w + bx * 8 + bit) * 4
          const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
          if (lum < 128) b |= 0x80 >> bit
        }
        data.push(b)
      }
    }
  } catch {
    data = null  // gagal memuat/CORS: cetak tanpa logo
  }
  _logoCache = { url, data }
  return data
}

// Helper utama: cetak ke printer Bluetooth (atau mock)
export async function printReceipt(lines: ReceiptLine[]): Promise<void> {
  if (isMockMode()) {
    await new Promise(r => setTimeout(r, 500))
    console.log('[MOCK PRINT]\n' + receiptText(lines))
    return
  }
  const url = await getLogoUrl()
  const logo = url ? await logoRaster(url) : null
  await sendRaw(toEscPos(lines, logo))
}

// Cetak lewat dialog browser (printer thermal yang terpasang di HP/PC, USB, atau Bluetooth biasa).
// Struk ditaruh langsung di bawah <body>: CSS @media print hanya menampilkan #print-root.
export async function printViaBrowser(lines: ReceiptLine[]) {
  if (typeof document === 'undefined') return
  let el = document.getElementById('print-root')
  if (!el) {
    el = document.createElement('div')
    el.id = 'print-root'
    el.className = 'receipt'
    document.body.appendChild(el)
  }
  el.innerHTML = receiptHtml(lines, await getLogoUrl())
  // tunggu logo termuat (maks 3 detik) agar tidak tercetak kosong
  const img = el.querySelector('img')
  if (img && !img.complete) {
    await new Promise<void>(r => { img.onload = img.onerror = () => r(); setTimeout(r, 3000) })
  }
  setTimeout(() => window.print(), 50)
}

// Printer Bluetooth bila tersambung, selain itu dialog cetak browser
// Struk yang menunggu printer tersambung (hanya di memori halaman ini)
const _queue: ReceiptLine[][] = []
let _flushing = false
const _printedListeners = new Set<(n: number) => void>()

// Dipanggil setelah struk antrean berhasil dicetak (n = jumlah struk)
export function onQueuedPrinted(cb: (n: number) => void): () => void {
  _printedListeners.add(cb)
  return () => { _printedListeners.delete(cb) }
}

async function flushQueue() {
  if (_flushing) return
  _flushing = true
  let done = 0
  try {
    while (_queue.length && isConnected()) {
      try { await printReceipt(_queue[0]); _queue.shift(); done++ } catch { break }
    }
  } finally {
    _flushing = false
    if (done) _printedListeners.forEach(cb => cb(done))
  }
}

// Cetak lewat printer Bluetooth, tanpa dialog cetak browser:
// - tersambung → cetak sekarang ('ble')
// - printer tersimpan tapi putus → masuk antrean, sambung otomatis, dicetak begitu tersambung ('queued')
// - belum pernah menyambungkan printer → 'none' (minta sambungkan di Pengaturan)
export async function printLines(lines: ReceiptLine[]): Promise<'ble' | 'queued' | 'none'> {
  if (!isConnected()) await reconnectNow(3000).catch(() => false)
  if (isConnected()) {
    await printReceipt(lines)
    return 'ble'
  }
  if (typeof localStorage === 'undefined' || !savedPrinter() || _manualOff) return 'none'
  _queue.push(lines)
  if (_device) scheduleReconnect(); else autoReconnect().catch(() => {})
  return 'queued'
}

// Pesan untuk kasir sesuai hasil printLines
export function printResultMessage(via: 'ble' | 'queued' | 'none', what = 'Struk'): string {
  if (via === 'ble') return `🖨️ ${what} dicetak`
  if (via === 'queued') return '⏳ Printer belum tersambung — menyambung otomatis, struk dicetak begitu tersambung'
  return 'Printer belum disambungkan. Sambungkan di Kelola → Lainnya → Pengaturan'
}
