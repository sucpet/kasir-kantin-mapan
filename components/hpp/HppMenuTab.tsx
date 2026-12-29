'use client'
import { useState } from 'react'
import { HppMenu, MenuCategory, MENU_CATEGORY, menuRow, MenuRow, servesOf, serveLabel, lineQty, lineCost } from '@/lib/hpp'
import Modal from '@/components/Modal'
import type { HppData } from './HppPanel'
import MenuEditor from './MenuEditor'
import { Chip, rpr, pct, fmtQty, profitStatus } from './ui'

type Filter = 'all' | MenuCategory

interface Card { menu: HppMenu; rows: MenuRow[]; worst: MenuRow }

// rows[0] = panas/porsi, rows[1] = dingin (urutan servesOf)
// Menu yang paling perlu diperhatikan di atas: belum ada harga, lalu margin terkecil
const rank = (r: MenuRow) => r.margin === null ? -Infinity : r.margin

export default function HppMenuTab(data: HppData) {
  const { menus } = data
  const [filter, setFilter] = useState<Filter>('all')
  const [detail, setDetail] = useState<HppMenu | null>(null)
  const [editing, setEditing] = useState<HppMenu | 'new' | null>(null)

  const cards: Card[] = menus
    .filter(m => filter === 'all' || m.category === filter)
    .map(menu => {
      const rows = servesOf(menu).map(s => menuRow(menu, s, data)).filter((r): r is MenuRow => r !== null)
      return { menu, rows, worst: rows.reduce((a, b) => rank(b) < rank(a) ? b : a) }
    })
    .sort((a, b) => rank(a.worst) - rank(b.worst) || a.menu.name.localeCompare(b.menu.name))

  const count = (label: string) => cards.filter(c => profitStatus(c.worst.margin, c.worst.profit).label === label).length
  const summary = [
    { icon: '🔴', label: 'perlu dicek', n: count('Rugi') + count('Untung kecil') },
    { icon: '🟡', label: 'tipis', n: count('Untung tipis') },
    { icon: '🟢', label: 'bagus', n: count('Untung bagus') },
    { icon: '⚪', label: 'belum ada harga', n: count('Harga jual belum diisi') },
  ].filter(s => s.n > 0)

  const detailCard = detail && cards.find(c => c.menu.id === detail.id)

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <div className="px-3 py-2.5 bg-white border-b border-[var(--color-border)] flex-shrink-0 flex flex-col gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
          <Chip on={filter === 'all'} onClick={() => setFilter('all')}>Semua</Chip>
          {(Object.keys(MENU_CATEGORY) as MenuCategory[]).filter(c => menus.some(m => m.category === c)).map(c =>
            <Chip key={c} on={filter === c} onClick={() => setFilter(c)}>{MENU_CATEGORY[c]}</Chip>)}
          <span className="flex-1" />
          <button onClick={() => setEditing('new')}
            className="px-4 py-2 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(14px*var(--fs))] font-bold whitespace-nowrap">
            + Menu baru
          </button>
        </div>
        {summary.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[length:calc(14px*var(--fs))] font-semibold">
            {summary.map(s => <span key={s.label}>{s.icon} {s.n} {s.label}</span>)}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 pb-8">
        {cards.length === 0 && (
          <div className="text-center py-8 text-[var(--color-muted)] text-[length:calc(15px*var(--fs))]">
            {menus.length === 0 ? 'Belum ada menu. Tekan "+ Menu baru".' : 'Tidak ada menu di kelompok ini.'}
          </div>
        )}
        {cards.map(({ menu, rows, worst }) => {
          const st = profitStatus(worst.margin, worst.profit)
          const noRecipe = rows.every(r => r.lines.length === 0)
          return (
            <button key={menu.id} onClick={() => setDetail(menu)}
              className="w-full text-left bg-white border-[1.5px] border-[var(--color-border)] rounded-xl mb-2.5 px-4 py-3 hover:border-[var(--color-primary)] active:scale-[0.99] transition-all">
              <div className="flex items-start justify-between gap-2 mb-2">
                <span className="text-[length:calc(17px*var(--fs))] font-extrabold">{menu.name}</span>
                <span className={`text-[length:calc(13px*var(--fs))] font-bold whitespace-nowrap ${st.tone}`}>{st.icon} {st.label}</span>
              </div>
              {noRecipe && <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-danger-text)] font-semibold mb-1.5">⚠ Bahan belum diisi — modal belum lengkap</p>}
              {rows.map((r, i) => (
                <div key={i} className="grid grid-cols-[4.5rem_1fr_1fr_1fr] gap-2 items-baseline py-1 border-t border-[var(--color-border)] tabular-nums">
                  <span className="text-[length:calc(13px*var(--fs))] font-bold text-[var(--color-muted)]">{rows.length > 1 ? (i === 0 ? '☕ ' : '🧊 ') : ''}{serveLabel(menu, i === 0 ? 'hot' : 'cold')}</span>
                  <Num label="Jual" value={r.sell ? rpr(r.sell) : '—'} />
                  <Num label="Modal" value={rpr(r.cost)} />
                  <Num label="Untung" value={r.profit === null ? '—' : rpr(r.profit)} strong tone={profitStatus(r.margin, r.profit).tone} />
                </div>
              ))}
            </button>
          )
        })}
      </div>

      {detailCard && (
        <MenuDetail card={detailCard} data={data} onClose={() => setDetail(null)}
          onEdit={() => { setEditing(detailCard.menu); setDetail(null) }} />
      )}
      {editing && <MenuEditor {...data} menu={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function Num({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="text-right">
      <div className="text-[length:calc(11px*var(--fs))] text-[var(--color-muted)]">{label}</div>
      <div className={`${strong ? 'text-[length:calc(16px*var(--fs))] font-extrabold' : 'text-[length:calc(14px*var(--fs))] font-semibold'} ${tone ?? ''}`}>{value}</div>
    </div>
  )
}

// Rincian modal per gelas/porsi; mengubah resep lewat tombol terpisah
function MenuDetail({ card, data, onClose, onEdit }: { card: Card; data: HppData; onClose: () => void; onEdit: () => void }) {
  const { menu, rows } = card
  const { ingById, params } = data
  const line = (label: string, value: number) => (
    <div className="flex justify-between gap-2 py-1 text-[length:calc(14px*var(--fs))]">
      <span className="min-w-0">{label}</span><span className="tabular-nums whitespace-nowrap">{rpr(value)}</span>
    </div>
  )
  return (
    <Modal onClose={onClose}>
      <h2 className="text-[length:calc(18px*var(--fs))] font-extrabold mb-3">{menu.name}</h2>
      {rows.map((r, i) => {
        const serve = i === 0 ? 'hot' : 'cold'
        const st = profitStatus(r.margin, r.profit)
        return (
          <div key={serve} className="rounded-xl bg-[var(--color-surface2)] border border-[var(--color-border)] p-3 mb-3">
            <div className="flex justify-between items-baseline mb-1.5">
              <span className="text-[length:calc(16px*var(--fs))] font-extrabold">{rows.length > 1 ? (serve === 'hot' ? '☕ ' : '🧊 ') : ''}{serveLabel(menu, serve)}</span>
              <span className={`text-[length:calc(13px*var(--fs))] font-bold ${st.tone}`}>{st.icon} {st.label}</span>
            </div>
            {r.lines.length === 0 && <p className="text-[length:calc(13px*var(--fs))] text-[var(--color-danger-text)]">⚠ Bahan belum diisi</p>}
            {r.lines.map((l, j) => {
              const ing = ingById.get(l.ingredient_id)
              return ing && <div key={l.id ?? j}>{line(`${ing.name} · ${fmtQty(lineQty(l, params))} ${ing.unit}`, lineCost(l, ingById, params))}</div>
            })}
            {r.sugar > 0 && line(`Gula · ${fmtQty(params.sugar_g)} gr`, r.sugar)}
            {r.overhead > 0 && line(serve === 'hot' ? 'Gelas & air' : 'Gelas, sedotan, es & air', r.overhead)}
            <div className="border-t border-[var(--color-border)] mt-1.5 pt-1.5">
              {line('Modal', r.cost)}
              <div className="flex justify-between py-1 text-[length:calc(14px*var(--fs))]">
                <span>Harga jual{menu.auto_price && serve === 'hot' ? ' (otomatis)' : ''}</span>
                <span className="tabular-nums">{r.sell ? rpr(r.sell) : '—'}</span>
              </div>
              <div className="flex justify-between py-1 text-[length:calc(17px*var(--fs))] font-extrabold">
                <span>Untung</span>
                <span className={`tabular-nums ${st.tone}`}>{r.profit === null ? '—' : rpr(r.profit)} <span className="text-[length:calc(12px*var(--fs))] font-semibold">({pct(r.margin)})</span></span>
              </div>
            </div>
          </div>
        )
      })}
      <button onClick={onEdit}
        className="w-full py-3 rounded-xl border-[1.5px] border-[var(--color-primary)] text-[var(--color-primary)] text-[length:calc(15px*var(--fs))] font-bold mb-2">
        ✏️ Ubah resep & harga jual
      </button>
      <button onClick={onClose}
        className="w-full py-3.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[length:calc(16px*var(--fs))] font-extrabold">
        Tutup
      </button>
    </Modal>
  )
}
