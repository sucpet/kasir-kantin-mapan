'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import MenuTab from './tabs/MenuTab'
import StokTab from './tabs/StokTab'
import RekapTab from './tabs/RekapTab'
import QRModal from './QRModal'
import SettingsModal from './SettingsModal'
import HppPanel, { HppView } from './hpp/HppPanel'

type Screen = 'home' | 'lainnya' | 'rekap' | 'stok' | 'menu' | `hpp-${HppView}`

interface Tile { id: Screen; icon: string; label: string; hint: string }

// Layar depan: yang dipakai sehari-hari, tombol besar dengan bahasa sehari-hari
const HOME: Tile[] = [
  { id: 'rekap', icon: '📊', label: 'Penjualan', hint: 'Hasil jualan hari ini' },
  { id: 'stok', icon: '📦', label: 'Stok Menu', hint: 'Tandai habis / ada' },
  { id: 'menu', icon: '🍽️', label: 'Daftar Menu', hint: 'Ubah menu & harga jual' },
  { id: 'hpp-bahan', icon: '🛒', label: 'Harga Bahan', hint: 'Catat harga setelah belanja' },
  { id: 'hpp-menu', icon: '💰', label: 'Untung per Menu', hint: 'Modal & untung tiap menu' },
  { id: 'lainnya', icon: '⚙️', label: 'Lainnya', hint: 'Pengaturan & alat tambahan' },
]

const MORE: Tile[] = [
  { id: 'hpp-standar', icon: '📐', label: 'Takaran & Biaya Tetap', hint: 'Takaran kopi/gula, gelas, es, harga sachet' },
  { id: 'hpp-belanja', icon: '🧮', label: 'Simulator Belanja', hint: 'Hitung voucher belanja online' },
  { id: 'hpp-stok', icon: '🥫', label: 'Stok Bahan', hint: 'Bahan yang perlu dibeli lagi' },
]

const TITLE = Object.fromEntries([...HOME, ...MORE].map(t => [t.id, t.label])) as Record<Screen, string>
TITLE.home = 'Kelola'

// Mencegah salah tekan oleh pengguna kasir, bukan pengamanan dari penyerang
async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

interface Props {
  onClose: () => void
  onToast: (msg: string) => void
  onLogout: () => void
}

export default function KelolaPanel({ onClose, onToast, onLogout }: Props) {
  const [pinHash, setPinHash] = useState<string | null | undefined>(undefined)
  const [unlocked, setUnlocked] = useState(false)
  const [changingPin, setChangingPin] = useState(false)
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [error, setError] = useState('')
  const [screen, setScreen] = useState<Screen>('home')
  const [showQR, setShowQR] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

  useEffect(() => {
    supabase.from('settings').select('value').eq('key', 'admin_pin_hash').maybeSingle()
      .then(({ data }) => setPinHash(data?.value ?? null))
  }, [])

  const creating = pinHash === null || changingPin

  async function submitPin() {
    if (!/^\d{4,6}$/.test(pin)) { setError('PIN harus 4–6 angka'); return }
    if (creating) {
      if (pin !== pin2) { setError('Konfirmasi PIN tidak sama'); return }
      const hash = await sha256(pin)
      const { error: e } = await supabase.from('settings').upsert({ key: 'admin_pin_hash', value: hash })
      if (e) { setError('Gagal menyimpan PIN'); return }
      setPinHash(hash)
      setChangingPin(false)
      onToast('PIN Kelola disimpan')
    } else if ((await sha256(pin)) !== pinHash) {
      setPin('')
      setError('PIN salah')
      return
    }
    setPin('')
    setPin2('')
    setError('')
    setUnlocked(true)
  }

  const pinInput = (value: string, onChange: (v: string) => void, autoFocus = false) => (
    <input
      autoFocus={autoFocus}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={6}
      value={value}
      onChange={e => { onChange(e.target.value.replace(/\D/g, '').slice(0, 6)); setError('') }}
      onKeyDown={e => e.key === 'Enter' && submitPin()}
      placeholder="••••"
      className="w-full px-4 py-3 mb-3 border-[1.5px] border-[var(--color-border)] rounded-xl text-[length:calc(20px*var(--fs))] tracking-[0.5em] text-center outline-none bg-transparent text-[var(--color-text)] focus:border-[var(--color-primary)]"
    />
  )

  const btn = 'px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 transition-colors text-[length:calc(14px*var(--fs))] font-bold whitespace-nowrap'
  const back = screen === 'home' ? null : MORE.some(t => t.id === screen) ? 'lainnya' : 'home'

  const tileGrid = (tiles: Tile[]) => (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {tiles.map(t => (
        <button key={t.id} onClick={() => setScreen(t.id)}
          className="flex flex-col items-start text-left gap-1 p-4 min-h-[calc(120px*var(--fs))] rounded-2xl bg-[var(--color-surface)] border-[1.5px] border-[var(--color-border)] hover:border-[var(--color-primary)] active:scale-[0.98] transition-all">
          <span className="text-[length:calc(30px*var(--fs))] leading-none mb-1">{t.icon}</span>
          <span className="text-[length:calc(16px*var(--fs))] font-extrabold text-[var(--color-text)]">{t.label}</span>
          <span className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] leading-snug">{t.hint}</span>
        </button>
      ))}
    </div>
  )

  const rowBtn = 'w-full flex items-center gap-3 px-4 py-3.5 rounded-xl bg-[var(--color-surface)] border-[1.5px] border-[var(--color-border)] text-left text-[length:calc(15px*var(--fs))] font-bold text-[var(--color-text)] hover:border-[var(--color-primary)] transition-colors'

  return (
    <div className="fixed inset-0 z-40 bg-[var(--color-bg)] flex justify-center">
      <div className="flex flex-col w-full max-w-[1024px] h-full">
        <header className="bg-[var(--color-brand)] text-white px-4 py-2.5 flex items-center gap-3 flex-shrink-0">
          {unlocked && back ? (
            <button onClick={() => setScreen(back)} className={btn}>← Kembali</button>
          ) : null}
          <div className="text-[length:calc(17px*var(--fs))] font-extrabold truncate">
            {unlocked ? TITLE[screen] : 'Kelola'}
          </div>
          <span className="flex-1" />
          {(!unlocked || screen === 'home') && <button onClick={onClose} className={btn}>✕ Tutup</button>}
        </header>

        {!unlocked ? (
          <div className="flex-1 flex items-center justify-center px-4">
            <div className="w-full max-w-xs text-center">
              <div className="text-5xl mb-3">🔒</div>
              {pinHash === undefined ? (
                <p className="text-[var(--color-muted)]">Memuat...</p>
              ) : (
                <>
                  <h2 className="text-[length:calc(18px*var(--fs))] font-extrabold mb-1">{creating ? 'Buat PIN Kelola' : 'Masukkan PIN Kelola'}</h2>
                  <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-muted)] mb-4">
                    {creating ? '4–6 angka. Dipakai untuk membuka Menu, Stok, Rekap, HPP, dan Pengaturan.' : 'Untuk mengubah menu, stok, rekap, HPP, dan pengaturan.'}
                  </p>
                  {pinInput(pin, setPin, true)}
                  {creating && pinInput(pin2, setPin2)}
                  {error && <p className="text-[length:calc(12px*var(--fs))] text-[var(--color-danger-text)] font-bold mb-2">{error}</p>}
                  <button onClick={submitPin} disabled={pin.length < 4 || (creating && pin2.length < 4)}
                    className="w-full py-3 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(15px*var(--fs))] font-bold disabled:opacity-40">
                    {creating ? 'Simpan PIN & Buka' : 'Buka'}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : screen === 'home' ? (
          <div className="flex-1 overflow-y-auto p-4">{tileGrid(HOME)}</div>
        ) : screen === 'lainnya' ? (
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
            {tileGrid(MORE)}
            <div className="flex flex-col gap-2">
              <button onClick={() => setShowSettings(true)} className={rowBtn}>🖨️ Pengaturan (printer, QRIS, PIN pelanggan)</button>
              <button onClick={() => setShowQR(true)} className={rowBtn}>📱 QR Pesan untuk pelanggan</button>
              <button onClick={() => { setChangingPin(true); setUnlocked(false) }} className={rowBtn}>🔑 Ganti PIN Kelola</button>
              <button onClick={onLogout} className={`${rowBtn} !text-[var(--color-danger-text)] !border-[var(--color-danger)]`}>🚪 Keluar dari akun</button>
            </div>
          </div>
        ) : screen.startsWith('hpp-') ? (
          <HppPanel key={screen} view={screen.slice(4) as HppView} onToast={onToast} />
        ) : (
          <div className="flex-1 overflow-hidden flex flex-col">
            {screen === 'menu' && <MenuTab onToast={onToast} />}
            {screen === 'stok' && <StokTab onToast={onToast} />}
            {screen === 'rekap' && <RekapTab onToast={onToast} />}
          </div>
        )}
      </div>

      {showQR && <QRModal onClose={() => setShowQR(false)} />}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} onToast={onToast} />}
    </div>
  )
}
