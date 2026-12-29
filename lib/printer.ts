import { ReceiptLine, receiptHtml, receiptText } from './receipt'
import { getLogoUrl } from './receiptLogo'

// BLE Thermal Printer — Web Bluetooth API
// Bekerja di Chrome/Edge (Android, Mac, Windows) lewat HTTPS atau localhost; tidak di Safari/iOS

let _device: BluetoothDevice | null = null
let _char: BluetoothRemoteGATTCharacteristic | null = null
let _disconnectCb: (() => void) | null = null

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

export function onDisconnect(cb: () => void) {
  _disconnectCb = cb
}

export async function connectPrinter(): Promise<string> {
  if (typeof navigator === 'undefined' || !('bluetooth' in navigator)) {
    throw new Error('Browser ini tidak bisa Bluetooth. Buka di Google Chrome (Android, Mac, atau Windows).')
  }

  const device = await (navigator as Navigator & { bluetooth: { requestDevice: (o: object) => Promise<BluetoothDevice> } })
    .bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_CONFIGS.map(c => c.service),
    })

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

  device.addEventListener('gattserverdisconnected', () => {
    _device = null
    _char = null
    _disconnectCb?.()
  })

  return device.name ?? 'Printer BLE'
}

export function disconnectPrinter() {
  _device?.gatt?.disconnect()
  _device = null
  _char = null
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
      bytes.push(...ALIGN(1), ...SIZE(0x11), ...BOLD_ON, ...ascii(ln.s), 0x0A, ...SIZE(0), ...BOLD_OFF, ...ALIGN(0))
      continue
    }
    const bold = 'bold' in ln && !!ln.bold
    if (bold) bytes.push(...BOLD_ON)
    bytes.push(...ascii(receiptText([ln])), 0x0A)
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
export async function printLines(lines: ReceiptLine[]): Promise<'ble' | 'browser'> {
  if (isConnected()) {
    await printReceipt(lines)
    return 'ble'
  }
  await printViaBrowser(lines)
  return 'browser'
}
