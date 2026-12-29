'use client'
import { Ingredient } from '@/lib/hpp'
import { rp } from '@/lib/utils'

export const inputCls = 'w-full px-3 py-2 border-[1.5px] border-[var(--color-border)] rounded-lg text-[length:calc(13px*var(--fs))] outline-none focus:border-[var(--color-primary)] bg-transparent text-[var(--color-text)] tabular-nums'
export const labelCls = 'block text-[length:calc(11px*var(--fs))] font-bold uppercase tracking-wider text-[var(--color-muted)] mb-1'
export const primaryBtn = 'w-full py-2.5 rounded-lg text-[length:calc(13px*var(--fs))] font-bold bg-[var(--color-primary)] text-[var(--color-on-primary)] disabled:opacity-50 hover:bg-[var(--color-primary-mid)] transition-colors'
export const secondaryBtn = 'w-full py-2.5 rounded-lg text-[length:calc(13px*var(--fs))] font-semibold bg-[var(--color-surface2)] border border-[var(--color-border)] text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors'

// Rupiah dibulatkan (HPP bisa pecahan)
export const rpr = (n: number) => rp(Math.round(n))
export const pct = (n: number | null) => n === null ? '—' : `${n.toFixed(1).replace('.', ',')}%`

export function marginTone(m: number | null): string {
  if (m === null) return 'text-[var(--color-muted)]'
  if (m >= 65) return 'text-[var(--color-success-text)]'
  if (m >= 50) return 'text-[var(--color-accent-text)]'
  return 'text-[var(--color-danger-text)]'
}

export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick}
      className={`px-3.5 py-1.5 rounded-full text-[length:calc(12px*var(--fs))] font-bold whitespace-nowrap border-[1.5px] transition-all
        ${on ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-on-primary)]' : 'border-[var(--color-border)] text-[var(--color-muted)]'}`}>
      {children}
    </button>
  )
}

export function MovingBadge({ moving }: { moving: Ingredient['moving'] }) {
  if (!moving) return null
  return moving === 'fast'
    ? <span className="px-1.5 py-0.5 rounded-full text-[length:calc(10px*var(--fs))] font-bold bg-[var(--color-success-light)] text-[var(--color-success-text)]">⚡ Fast</span>
    : <span className="px-1.5 py-0.5 rounded-full text-[length:calc(10px*var(--fs))] font-bold bg-[var(--color-accent-light)] text-[var(--color-accent-text)]">🐢 Slow</span>
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="mb-3">
      <label className={labelCls}>{label}</label>
      {children}
      {hint && <p className="text-[length:calc(10px*var(--fs))] text-[var(--color-muted)] mt-1">{hint}</p>}
    </div>
  )
}

// Angka dari input teks; kosong/tidak valid = null
export function num(s: string): number | null {
  if (s.trim() === '') return null
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : null
}

// Jumlah takaran: maks 2 desimal, format Indonesia (8 · 0,5 · 23)
export const fmtQty = (n: number) => n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
