# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev          # start dev server at localhost:3000
npm run build        # production build
npm run lint         # ESLint
npx tsc --noEmit     # typecheck
```

## Environment

Copy `.env.local.example` to `.env.local` and fill in:

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

## Architecture

### Two user surfaces

**Cashier (`/`)** — requires Supabase auth. The entire UI is rendered by `components/App.tsx`, which hosts a tab bar and conditionally mounts one tab at a time:

| Tab | File | Purpose |
|-----|------|---------|
| Kasir | `components/tabs/KasirTab.tsx` | Build cart, create orders, print receipt |
| Pesanan | `components/tabs/PesananTab.tsx` | View/settle today's orders |
| Menu | `components/tabs/MenuTab.tsx` | Manage menu items |
| Stok | `components/tabs/StokTab.tsx` | Manage per-item stock |
| Rekap | `components/tabs/RekapTab.tsx` | Daily/weekly sales recap |

**Customer self-order (`/order`)** — no Supabase auth. Uses phone-number lookup against the `customers` table and stores a 5-minute session in `sessionStorage` (`kantin_order_session`). Built entirely inside `app/order/page.tsx`.

### HPP / COGS (Kelola → 💰 HPP)

Behind the Kelola PIN, `components/KelolaPanel.tsx` shows a home screen of big tiles (Penjualan, Stok Menu, Daftar Menu, Harga Bahan, Untung per Menu, Lainnya); "Lainnya" holds Takaran & Biaya Tetap, Simulator Belanja, Stok Bahan, settings, QR, PIN, logout. HPP screens render `components/hpp/HppPanel.tsx` with a `view` prop (menu, standar, bahan, belanja, stok). Mirrors the owner's BUSSINESS.xlsx (sheets "HPP Minuman" + "Master Bahan & Overhead"): HPP = recipe ingredients (`hpp_recipe_items`, qty null = standard coffee grams) + standard sugar if `hpp_menus.add_sugar` + overhead per serve (sum of `hpp_ingredients` flagged `overhead` hot/cold/both, 1 unit per cup; none for makanan). Sachet sell price can follow the modal-bahan tier (`auto_price`); cold price null = hot + markup. Standards live in `settings.hpp_params` (JSON). Migrations 013–015. Separate from POS `menu_items`. Formulas in `lib/hpp.ts`; `node scripts/check-hpp.mjs` checks them against the spreadsheet's values.

### Order lifecycle

`open` → `paid` → `done`

- **open**: created by kasir (tab mode) or customer self-order
- **paid**: payment confirmed; order is cooking
- **done**: food served

Orders from customers carry `source: 'customer'`; kasir-created orders carry `source: 'kasir'`.

Customer (`/order`) orders paid by QRIS stay hidden from the kasir (`orders.customer_paid_at` null, `isUnclaimed()` / `UNCLAIMED_EXCLUDE` in `lib/utils.ts`) until the customer taps "Sudah Bayar" (`customer_mark_paid` RPC); before that they may cancel (`customer_cancel_order`). On arrival `App.tsx` plays a chime and shows a system notification (`lib/notify.ts`); the kasir checks the QRIS app and taps Konfirmasi Pesanan, which auto-prints the receipt (for the kitchen, no prompt). Migration 016.

### Real-time

`App.tsx` and `PesananTab.tsx` each hold live Supabase channel subscriptions (`postgres_changes`) to update counts and order lists without polling. When a customer self-order arrives, `App.tsx` pops a new-order alert modal and redirects to the Pesanan tab.

### Data layer

All DB calls go through the singleton in `lib/supabase.ts` (browser-side `createBrowserClient`). There is no API route layer — components query Supabase directly.

Auth routing is handled by `proxy.ts` (Next.js middleware): unauthenticated users are redirected to `/login`; `/order` is always public.

### Printing

`lib/printer.ts` implements Web Bluetooth (BLE) thermal printer support via ESC/POS. It tries multiple known BLE service UUIDs in sequence. If no BLE printer is connected, printing falls back to `window.print()` via a hidden `#print-zone` element. Set `localStorage.printer_mock = 'true'` to simulate BLE print without hardware.

Auto-print on order creation is controlled by `localStorage.auto_print = 'true'`.

### Theming

CSS custom properties are defined in `app/globals.css`. Dark only (no light mode, no toggle); palette comes from the "Kantin MaPan 58" emblem: `--color-brand` red for headers, `--color-primary` gold for action buttons with `--color-on-primary` (dark) text on top — never `text-white` on primary. Users are the owner's parents (born 1969/1971): keep text large, labels in plain Indonesian, few choices per screen.

Always use CSS variables (e.g. `var(--color-primary)`) for colors — never raw hex values in component JSX.

### Points / loyalty

The `customers` table and points logic exist in the DB schema (`supabase/schema.sql`), including a server-side `create_order` RPC that validates and applies point redemption. The `orders` table has `pending_redeem` and `points_to_earn` columns used by the customer page. Schema changes must be applied manually in the Supabase SQL editor.

### Testing

Verify changes with `npx tsc --noEmit` and `npm run build` (the build needs the Supabase env vars set; dummy values work). Logic checks: `node scripts/check-utils.mjs`, `check-receipt.mjs`, `check-hpp.mjs`.

Device/E2E: `npm test` (Playwright, `playwright.config.ts`, specs in `tests/e2e/`) builds and starts the app on :3100 and runs every spec on 11 device profiles (Android phones incl. 320px, iPhone/iPhone SE, Android tablet and iPad portrait/landscape, laptop, full HD, Mac Safari). It talks to the REAL Supabase: `guardWrites()` in `tests/e2e/helpers.ts` blocks or mocks every insert/update/RPC write, and the Kelola PIN hash is mocked. Kasir specs need `E2E_EMAIL`/`E2E_PASSWORD` in `.env.local` (skipped otherwise). `order-flows.spec.ts` also fakes the menu (`GET menu_items`) and every customer RPC (login/PIN/register, create order, progress stages, cancel, points, stock rejection) so its results don't depend on live data. Note html/body are `overflow: hidden` (globals.css): any full page that can be taller than the screen needs its own `h-full overflow-y-auto` container — the audit flags pages that aren't. Each screen goes through `Audit.check()` (no sideways scroll, nothing cut off or unreachable, tap targets ≥ 32px on touch, text ≥ 11px, popups fit); `node scripts/e2e-summary.mjs` groups findings by device. Only run it when asked — it is slow and token-heavy.
