'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import Modal from '@/components/Modal'
import { isConnected, getDeviceName, connectPrinter, disconnectPrinter, onPrinterChange, isMockMode, savedPrinterName, canAutoReconnect, lastPrinterError } from '@/lib/printer'
import { getLogoUrl, setLogoUrl } from '@/lib/receiptLogo'
import { notificationPermission, requestNotificationPermission, playOrderChime, showOrderNotification, getOrderSound, setOrderSound, fileToDataUrl, MAX_SOUND_BYTES } from '@/lib/notify'

interface Props {
  onClose: () => void
  onToast: (msg: string) => void
}

export default function SettingsModal({ onClose, onToast }: Props) {
  const [qrisPreview, setQrisPreview] = useState('')
  const [qrisFile, setQrisFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [printerName, setPrinterName] = useState<string | null>(null)
  const [printerConnecting, setPrinterConnecting] = useState(false)
  const [mockPrinter, setMockPrinter] = useState(false)
  const [resetPhone, setResetPhone] = useState('')
  const [resetting, setResetting] = useState(false)
  const [logoUrl, setLogo] = useState<string | null>(null)
  const [logoBusy, setLogoBusy] = useState(false)
  const [savedName, setSavedName] = useState<string | null>(null)
  const [notifPerm, setNotifPerm] = useState<string>('default')
  const [customSound, setCustomSound] = useState(false)
  const [soundBusy, setSoundBusy] = useState(false)

  useEffect(() => {
    supabase
      .from('settings')
      .select('value')
      .eq('key', 'qris_image_url')
      .maybeSingle()
      .then(({ data }) => { if (data?.value) setQrisPreview(data.value) })
    getLogoUrl().then(setLogo)
    const mock = isMockMode()
    setMockPrinter(mock)
    if (isConnected()) setPrinterName(getDeviceName())
    setSavedName(savedPrinterName())
    setNotifPerm(notificationPermission())
    getOrderSound().then(u => setCustomSound(!!u))
    return onPrinterChange(name => {
      if (!isMockMode()) setPrinterName(name)
      setSavedName(savedPrinterName())
    })
  }, [])

  function toggleMockPrinter() {
    const next = !mockPrinter
    setMockPrinter(next)
    localStorage.setItem('printer_mock', String(next))
    setPrinterName(next ? 'Mock Printer (Test)' : (isConnected() ? getDeviceName() : null))
    onToast(next ? '🖨️ Mode mock printer aktif' : 'Mode mock printer dimatikan')
  }

  async function handleConnectPrinter() {
    setPrinterConnecting(true)
    try {
      const name = await connectPrinter()
      setPrinterName(name)
      onToast(`Printer "${name}" terhubung 🖨️ — akan disambung otomatis`)
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Gagal menghubungkan printer')
    } finally {
      setPrinterConnecting(false)
    }
  }

  function handleDisconnectPrinter() {
    disconnectPrinter()
    setPrinterName(null)
    setSavedName(null)
    onToast('Printer diputus & dilupakan')
  }



  function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setQrisFile(file)
    setQrisPreview(URL.createObjectURL(file))
  }

  async function save() {
    if (!qrisFile) return
    setSaving(true)
    const ext = qrisFile.name.split('.').pop() ?? 'png'
    const path = `public/qris-${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage
      .from('menu-images')
      .upload(path, qrisFile, { contentType: qrisFile.type })
    if (error) { onToast('Gagal upload QRIS'); setSaving(false); return }
    const url = supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl
    await supabase.from('settings').upsert({ key: 'qris_image_url', value: url })
    onToast('QRIS berhasil disimpan!')
    setSaving(false)
    onClose()
  }

  // Logo struk langsung diunggah & disimpan saat dipilih
  async function pickLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLogoBusy(true)
    const ext = file.name.split('.').pop() ?? 'png'
    const path = `public/logo-${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from('menu-images').upload(path, file, { contentType: file.type })
    if (error) { onToast('Gagal upload logo'); setLogoBusy(false); return }
    const url = supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl
    if (await setLogoUrl(url)) { setLogo(url); onToast('Logo struk disimpan') }
    else onToast('Gagal menyimpan logo')
    setLogoBusy(false)
  }

  async function removeLogo() {
    if (await setLogoUrl(null)) { setLogo(null); onToast('Logo struk dihapus') }
  }

  // Izinkan notifikasi sistem & bunyikan contoh suara pesanan baru
  async function testAlert() {
    const perm = await requestNotificationPermission()
    setNotifPerm(perm)
    playOrderChime()
    showOrderNotification('🛎️ Tes pesanan baru', 'Begini notifikasi saat pesanan dari HP pelanggan masuk')
    if (perm === 'denied') onToast('Notifikasi diblokir browser — izinkan lewat ikon gembok di address bar')
  }

  // Rekaman suara sendiri untuk pesanan baru (disimpan sebagai data di pengaturan, maks 1 MB)
  async function pickSound(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > MAX_SOUND_BYTES) { onToast('Rekaman terlalu besar (maks 1 MB). Pakai rekaman yang lebih pendek.'); return }
    setSoundBusy(true)
    try {
      if (await setOrderSound(await fileToDataUrl(file))) {
        setCustomSound(true)
        onToast('Suara pesanan baru disimpan')
        playOrderChime()
      } else onToast('Gagal menyimpan suara')
    } catch { onToast('File suara tidak bisa dibaca') }
    setSoundBusy(false)
  }

  async function useDefaultSound() {
    if (await setOrderSound(null)) { setCustomSound(false); onToast('Kembali ke bunyi bawaan'); playOrderChime() }
  }

  async function resetPin() {
    let phone = resetPhone.replace(/\D/g, '')
    if (phone.startsWith('62')) phone = '0' + phone.slice(2)
    if (phone.startsWith('8')) phone = '0' + phone
    setResetting(true)
    const { data, error } = await supabase
      .from('customers')
      .update({ pin_hash: null, pin_failed: 0, pin_locked_until: null, session_token: null })
      .eq('phone', phone)
      .select('name')
    setResetting(false)
    if (error) { onToast('Gagal reset PIN'); return }
    if (!data?.length) { onToast(`Nomor ${phone} tidak terdaftar`); return }
    setResetPhone('')
    onToast(`PIN ${data[0].name} direset. Minta buat PIN baru saat masuk.`)
  }

  async function removeQris() {
    await supabase.from('settings').upsert({ key: 'qris_image_url', value: null })
    setQrisPreview('')
    setQrisFile(null)
    onToast('QRIS dihapus')
  }

  return (
    <Modal onClose={onClose}>
      <h2 className="text-[length:calc(16px*var(--fs))] font-extrabold text-center mb-1">⚙️ Pengaturan</h2>
      <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] text-center mb-4">
        Jika QRIS diset, pelanggan langsung diarahkan bayar setelah pesan
      </p>

      <div className="mb-4">
        <label className="block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-2">
          Kode QRIS Toko
        </label>
        {qrisPreview ? (
          <div className="relative">
            <div className="bg-white rounded-xl p-3 border border-[var(--color-border)]">
              <img src={qrisPreview} alt="QRIS" className="w-full max-h-52 object-contain mx-auto block" />
            </div>
            <div className="flex gap-2 mt-2">
              <label className="flex-1 py-2 text-[length:calc(12px*var(--fs))] font-bold text-center bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-lg cursor-pointer hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] transition-colors">
                🔄 Ganti Foto
                <input type="file" accept="image/*" className="hidden" onChange={handlePick} />
              </label>
              <button onClick={removeQris}
                className="px-3 py-2 text-[length:calc(12px*var(--fs))] font-bold bg-[var(--color-danger-light)] border border-[var(--color-danger-light)] text-[var(--color-danger-text)] rounded-lg hover:opacity-80 transition-opacity">
                Hapus
              </button>
            </div>
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center w-full h-36 border-[1.5px] border-dashed border-[var(--color-border)] rounded-xl cursor-pointer hover:border-[var(--color-primary)] transition-colors bg-[var(--color-surface2)]">
            <span className="text-3xl mb-2">📱</span>
            <span className="text-[length:calc(12px*var(--fs))] text-[var(--color-text)] font-semibold">Upload gambar QRIS toko</span>
            <span className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] mt-1 text-center px-4">
              Pelanggan akan diminta scan ini setelah memesan
            </span>
            <input type="file" accept="image/*" className="hidden" onChange={handlePick} />
          </label>
        )}
      </div>

      {/* Logo struk */}
      <div className="mb-4 p-3.5 bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-xl">
        <div className="text-[length:calc(13px*var(--fs))] font-bold mb-1">🖼️ Logo di struk</div>
        <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mb-3">
          Dicetak di atas tulisan KANTIN MAPAN, hitam-putih. Pakai gambar dengan latar putih agar jelas.
        </div>
        {logoUrl && (
          <div className="bg-white rounded-lg p-3 mb-2 flex justify-center">
            <img src={logoUrl} alt="Logo struk" className="max-h-24 max-w-[60%] object-contain grayscale contrast-150" />
          </div>
        )}
        <div className="flex gap-2">
          <label className={`flex-1 py-2.5 text-[length:calc(13px*var(--fs))] font-bold text-center border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] rounded-lg cursor-pointer ${logoBusy ? 'opacity-50 pointer-events-none' : ''}`}>
            {logoBusy ? 'Mengunggah...' : logoUrl ? '🔄 Ganti logo' : '+ Pilih gambar logo'}
            <input type="file" accept="image/*" className="hidden" onChange={pickLogo} />
          </label>
          {logoUrl && (
            <button onClick={removeLogo}
              className="px-4 py-2.5 text-[length:calc(13px*var(--fs))] font-bold border-[1.5px] border-[var(--color-danger)] text-[var(--color-danger-text)] rounded-lg">
              Hapus
            </button>
          )}
        </div>
      </div>

      {/* Bluetooth Thermal Printer */}
      <div className="mb-4 p-3.5 bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-xl">
        <div className="text-[length:calc(13px*var(--fs))] font-bold mb-1">📡 Printer Bluetooth (BLE)</div>
        <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mb-3">
          Sambungkan thermal printer BLE untuk cetak struk langsung tanpa dialog print.
        </div>

        {/* Status printer */}
        {printerName ? (
          <div className="flex items-center gap-2 mb-3">
            <div className={`flex-1 rounded-lg px-3 py-2 border ${mockPrinter ? 'bg-[var(--color-info-light)] border-[var(--color-info)]' : 'bg-[var(--color-success-light)] border-[var(--color-success)]'}`}>
              <div className={`text-[length:calc(11px*var(--fs))] font-bold ${mockPrinter ? 'text-[var(--color-info-text)]' : 'text-[var(--color-success-text)]'}`}>
                {mockPrinter ? '🧪 Mode Test' : '✓ Terhubung'}
              </div>
              <div className="text-[length:calc(12px*var(--fs))] font-semibold text-[var(--color-text)] truncate">{printerName}</div>
            </div>
            {!mockPrinter && (
              <button onClick={handleDisconnectPrinter}
                className="px-3 py-2 text-[length:calc(12px*var(--fs))] font-bold bg-[var(--color-danger-light)] border border-[var(--color-danger-light)] text-[var(--color-danger-text)] rounded-lg hover:opacity-80 transition-opacity">
                Putus
              </button>
            )}
          </div>
        ) : savedName ? (
          <div className="mb-3">
            <div className="rounded-lg px-3 py-2 border bg-[var(--color-accent-light)] border-[var(--color-accent)] mb-2">
              <div className="text-[length:calc(11px*var(--fs))] font-bold text-[var(--color-accent-text)]">⏳ Menyambung ulang otomatis…</div>
              <div className="text-[length:calc(12px*var(--fs))] font-semibold text-[var(--color-text)] truncate">{savedName}</div>
              <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mt-0.5">
                {canAutoReconnect()
                  ? 'Pastikan printer menyala dan dekat; aplikasi terus mencoba.'
                  : 'Browser ini belum bisa menyambung otomatis setelah halaman dimuat ulang. Tekan tombol di bawah, atau nyalakan fitur di chrome://flags (lihat petunjuk).'}
              </div>
              {lastPrinterError() && <div className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] mt-1 break-words">Info: {lastPrinterError()}</div>}
            </div>
            <div className="flex gap-2">
              <button onClick={handleConnectPrinter} disabled={printerConnecting}
                className="flex-1 py-2.5 rounded-lg text-[length:calc(12px*var(--fs))] font-bold border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] disabled:opacity-50">
                {printerConnecting ? 'Mencari printer...' : '🔍 Hubungkan sekarang'}
              </button>
              <button onClick={handleDisconnectPrinter}
                className="px-3 py-2.5 text-[length:calc(12px*var(--fs))] font-bold border border-[var(--color-border)] text-[var(--color-muted)] rounded-lg">
                Lupakan
              </button>
            </div>
          </div>
        ) : (
          <button onClick={handleConnectPrinter} disabled={printerConnecting}
            className="w-full py-2.5 rounded-lg text-[length:calc(12px*var(--fs))] font-bold border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] hover:bg-[var(--color-primary-light)] disabled:opacity-50 transition-colors mb-3">
            {printerConnecting ? 'Mencari printer...' : '🔍 Cari & Hubungkan Printer'}
          </button>
        )}

        {/* Mock toggle */}
        <div className="flex items-center justify-between pt-2.5 border-t border-[var(--color-border)]">
          <div>
            <div className="text-[length:calc(12px*var(--fs))] font-bold">🧪 Mode Test (tanpa printer)</div>
            <div className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] mt-0.5">Simulasi print untuk cek flow · tersimpan otomatis</div>
          </div>
          <button
            onClick={toggleMockPrinter}
            className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 overflow-hidden p-0 border-0 ${mockPrinter ? 'bg-[var(--color-info)]' : 'bg-[var(--color-border)]'}`}
          >
            <span className={`absolute left-0.5 top-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${mockPrinter ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
      </div>

      {/* Notifikasi pesanan dari HP pelanggan */}
      <div className="mb-4 p-3.5 bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-xl">
        <div className="text-[length:calc(13px*var(--fs))] font-bold mb-1">🔔 Suara & notifikasi pesanan baru</div>
        <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mb-3">
          Bunyi & muncul notifikasi saat pelanggan menekan &quot;Sudah Bayar&quot; di HP-nya. Status izin:{' '}
          <b className="text-[var(--color-text)]">{notifPerm === 'granted' ? 'diizinkan' : notifPerm === 'denied' ? 'diblokir' : notifPerm === 'unsupported' ? 'tidak didukung browser' : 'belum diizinkan'}</b>
        </div>
        <button onClick={testAlert}
          className="w-full py-2.5 rounded-lg text-[length:calc(12px*var(--fs))] font-bold border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)]">
          🔊 Izinkan & tes suara
        </button>
        <div className="mt-3 pt-3 border-t border-[var(--color-border)]">
          <div className="text-[length:calc(12px*var(--fs))] font-bold mb-1">
            Bunyi: <span className="text-[var(--color-primary)]">{customSound ? 'rekaman sendiri' : 'bawaan (ding-dong)'}</span>
          </div>
          <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mb-2">
            Rekam suara di HP (mis. Voice Memo / Perekam Suara), lalu pilih filenya. Maks 1 MB (±10–30 detik).
          </div>
          <div className="flex gap-2">
            <label className={`flex-1 py-2.5 text-[length:calc(12px*var(--fs))] font-bold text-center border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] rounded-lg cursor-pointer ${soundBusy ? 'opacity-50 pointer-events-none' : ''}`}>
              {soundBusy ? 'Menyimpan...' : customSound ? '🔄 Ganti rekaman' : '🎙️ Pilih rekaman suara'}
              <input type="file" accept="audio/*" className="hidden" onChange={pickSound} />
            </label>
            {customSound && (
              <button onClick={useDefaultSound}
                className="px-3 py-2.5 text-[length:calc(12px*var(--fs))] font-bold border border-[var(--color-border)] text-[var(--color-muted)] rounded-lg">
                Pakai bawaan
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Reset PIN pelanggan */}
      <div className="mb-4 p-3.5 bg-[var(--color-surface2)] border border-[var(--color-border)] rounded-xl">
        <div className="text-[length:calc(13px*var(--fs))] font-bold mb-1">🔑 Reset PIN Pelanggan</div>
        <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)] mb-3">
          Untuk pelanggan yang lupa PIN. Pelanggan membuat PIN baru saat masuk berikutnya.
        </div>
        <div className="flex gap-2">
          <input
            type="tel"
            inputMode="numeric"
            value={resetPhone}
            onChange={e => setResetPhone(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && resetPhone.trim() && resetPin()}
            placeholder="08123456789"
            className="flex-1 min-w-0 px-3 py-2 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(13px*var(--fs))] outline-none bg-transparent text-[var(--color-text)] focus:border-[var(--color-primary)]"
          />
          <button onClick={resetPin} disabled={resetting || !resetPhone.trim()}
            className="px-3 py-2 text-[length:calc(12px*var(--fs))] font-bold border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] rounded-lg hover:bg-[var(--color-primary-light)] disabled:opacity-50 transition-colors">
            {resetting ? '...' : 'Reset'}
          </button>
        </div>
      </div>

      {qrisFile && (
        <button onClick={save} disabled={saving}
          className="w-full py-2.5 rounded-lg text-[length:calc(13px*var(--fs))] font-bold bg-[var(--color-primary)] text-[var(--color-on-primary)] mb-1.5 disabled:opacity-50 hover:bg-[var(--color-primary-mid)] transition-colors">
          {saving ? 'Menyimpan...' : '💾 Simpan QRIS'}
        </button>
      )}
      <button onClick={onClose}
        className="w-full py-2.5 rounded-lg text-[length:calc(13px*var(--fs))] font-semibold bg-[var(--color-surface2)] border border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors">
        Tutup
      </button>
    </Modal>
  )
}
