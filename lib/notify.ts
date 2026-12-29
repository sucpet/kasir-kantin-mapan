// Suara & notifikasi sistem untuk pesanan baru dari /order.
// Browser hanya mengizinkan suara & izin notifikasi setelah pengguna menyentuh halaman,
// jadi primeAlerts() dipasang sekali dan aktif pada sentuhan/klik pertama.

let _ctx: AudioContext | null = null
let _primed = false

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!_ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    _ctx = new AC()
  }
  return _ctx
}

export function primeAlerts() {
  if (_primed || typeof window === 'undefined') return
  _primed = true
  const unlock = () => {
    audio()?.resume().catch(() => {})
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {})
    window.removeEventListener('pointerdown', unlock)
    window.removeEventListener('keydown', unlock)
  }
  window.addEventListener('pointerdown', unlock)
  window.addEventListener('keydown', unlock)
}

// "Ding-dong" tiga nada, diulang dua kali — cukup keras untuk dapur yang ramai
export function playOrderChime() {
  const ctx = audio()
  if (!ctx) return
  ctx.resume().catch(() => {})
  const notes = [880, 1175, 1568]
  for (let rep = 0; rep < 2; rep++) {
    notes.forEach((f, i) => {
      const t = ctx.currentTime + rep * 0.9 + i * 0.18
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = f
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.6, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.4)
    })
  }
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (notificationPermission() === 'unsupported') return 'unsupported'
  return Notification.requestPermission()
}

// Notifikasi sistem (muncul juga saat tab/aplikasi lain sedang dibuka)
export function showOrderNotification(title: string, body: string) {
  if (notificationPermission() !== 'granted') return
  try {
    const n = new Notification(title, { body, tag: 'kantin-order', requireInteraction: true })
    n.onclick = () => { window.focus(); n.close() }
  } catch {
    // beberapa browser Android hanya mengizinkan notifikasi lewat service worker
  }
}
