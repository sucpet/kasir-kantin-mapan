-- HPP & Belanja: produk bahan baku, histori harga, parameter biaya (di settings 'hpp_params').
-- Terpisah dari menu_items POS. Hanya kasir login (authenticated); anon tidak punya akses.
-- Jalankan di Supabase Dashboard → SQL Editor.

create table if not exists public.hpp_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (category in ('kopi', 'sachet', 'makanan')),
  pack_price numeric not null default 0,   -- harga grosir terbaik per kemasan
  pack_qty numeric not null default 1,     -- kopi: gram per kemasan; sachet/makanan: isi per kemasan
  sell_hot integer,                        -- harga jual panas (makanan: harga jual)
  sell_cold integer,                       -- harga jual dingin (kosong = tidak dijual dingin)
  moving text check (moving in ('fast', 'slow')),
  stock integer,                           -- stok dalam kemasan; null = tidak dipantau
  stock_threshold integer not null default 1,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.hpp_price_history (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.hpp_products(id) on delete cascade,
  price numeric not null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists hpp_price_history_product on public.hpp_price_history (product_id, created_at desc);

alter table public.hpp_products enable row level security;
alter table public.hpp_price_history enable row level security;
drop policy if exists staff_all on public.hpp_products;
drop policy if exists staff_all on public.hpp_price_history;
create policy staff_all on public.hpp_products for all to authenticated using (true) with check (true);
create policy staff_all on public.hpp_price_history for all to authenticated using (true) with check (true);

-- Parameter biaya standar (bisa diubah di aplikasi: Kelola → HPP → Biaya Dasar)
insert into public.settings (key, value) values ('hpp_params',
  '{"coffee_g":8,"sugar_g":23,"sugar_price_kg":17500,"hot_cup":137.5,"water":105.26,"cold_cup":185,"ice":244.44,"straw":29.87,"app_fee":1000}')
on conflict (key) do nothing;

-- Data awal (hanya jika tabel masih kosong)
do $$
begin
  if exists (select 1 from public.hpp_products) then return; end if;

  insert into public.hpp_products (name, category, pack_price, pack_qty, sell_hot, sell_cold, moving, note) values
    ('Sopic Aceh 1kg',                'kopi',   80000, 1000, 7000, 8000, null, null),
    ('Sopic Sidikalang 1kg',          'kopi',   60000, 1000, 6000, 7000, null, null),
    ('Kapal Api Silver 350gr',        'kopi',   30139,  350, 5000, 6000, 'fast', null),
    ('Gadjah 138gr',                  'kopi',   16000,  138, 5000, 6000, null, null),
    ('AMH Jahe Merah 10''s',          'sachet',  8600,   10, 5000, 6000, 'slow', null),
    ('Max Tea Lemon Tea 30''s',       'sachet', 47500,   30, 6000, 7000, null, 'Varian isi 5 (Rp9.900) terlalu mahal'),
    ('Frisian Flag Kental Manis 6''s','sachet',  8075,    6, 5000, 6000, null, null),
    ('Anget Sari Susu Jahe 10''s',    'sachet', 10600,   10, 5000, 6000, null, null),
    ('Beng Beng Drink 10''s',         'sachet', 20750,   10, 7000, 8000, null, null),
    ('Milo Biasa 10''s',              'sachet', 18175,   10, 6000, 7000, null, null),
    ('Nutrisari 10''s',               'sachet', 12800,   10, 5000, 6000, null, null),
    ('Chocodrink 10''s',              'sachet', 19006,   10, 6000, 7000, null, null),
    ('Energen 10''s',                 'sachet', 19250,   10, 6000, 7000, null, null),
    ('Adem Sari 24''s',               'sachet', 49375,   24, 7000, 8000, null, null),
    ('Max Tea Teh Tarik 50''s',       'sachet', 22938,   10, 7000, 8000, null, 'Harga per 10 sachet'),
    ('Good Day Cappuccino 10''s',     'sachet', 19875,   10, 6000, 7000, null, null),
    ('Good Day Merah & Putih 10''s',  'sachet', 13875,   10, 5000, 6000, 'slow', null),
    ('Caffino Coklat 30''s',          'sachet', 14806,   10, 5000, 6000, null, 'Harga per 10 sachet'),
    ('Luwak White Coffee 10''s',      'sachet', 14542,   10, 5000, 6000, null, null),
    ('Indocafe Coffeemix 100''s',     'sachet',162900,  100, 6000, 7000, 'fast', null),
    ('ABC Susu 10''s',                'sachet', 16325,   10, 6000, 7000, null, null),
    ('Caffino Hitam 30''s',           'sachet', 16814,   10, 6000, 7000, null, 'Harga per 10 sachet'),
    ('Indomie Goreng 80gr (isi 5)',   'makanan',15100,    5, 8000, null, 'fast', null),
    ('Indomie Kuah',                  'makanan', 3200,    1, 8000, null, 'fast', null),
    ('Indomie Jumbo',                 'makanan', 4200,    1,13000, null, 'fast', null);

  insert into public.hpp_price_history (product_id, price, note)
  select p.id, h.price, h.note
    from (values
      ('Kapal Api Silver 350gr',      35900, 'Harga online (bawah)'),
      ('Kapal Api Silver 350gr',      37900, 'Harga online (atas)'),
      ('Kapal Api Silver 350gr',      23598, 'Transaksi aktual setelah voucher'),
      ('Good Day Merah & Putih 10''s',15500, 'Harga online (bawah)'),
      ('Good Day Merah & Putih 10''s',15700, 'Harga online (atas)'),
      ('Gadjah 138gr',                21900, 'Harga online'),
      ('Indocafe Coffeemix 100''s',   59900, 'Harga online kemasan isi 30'),
      ('Max Tea Lemon Tea 30''s',     51500, 'Harga online')
    ) as h(name, price, note)
    join public.hpp_products p on p.name = h.name;
end $$;
