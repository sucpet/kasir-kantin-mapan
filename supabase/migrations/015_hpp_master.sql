-- HPP terhubung ke "Master Bahan & Overhead" (BUSSINESS.xlsx):
-- • Pelengkap pakai satuan pembelian asli (bal/galon/pack) → biaya per porsi = harga ÷ isi
-- • Bahan ditandai peruntukan overhead (panas/dingin/keduanya) → overhead dihitung otomatis per penyajian
-- • Takaran kopi & gula jadi parameter (settings 'hpp_params'); resep kopi pakai takaran standar (qty kosong)
-- • Gula jadi pilihan per menu (add_sugar); harga jual sachet mengikuti tier modal bahan (auto_price);
--   harga dingin kosong = harga panas + selisih (Rp1.000)
-- Jalankan di Supabase Dashboard → SQL Editor (sekali; satu transaksi).

begin;

-- 1. Kolom baru
alter table public.hpp_ingredients drop constraint if exists hpp_ingredients_unit_check;
alter table public.hpp_ingredients add constraint hpp_ingredients_unit_check
  check (unit in ('gr', 'ml', 'pcs', 'sachet', 'cup', 'porsi'));
alter table public.hpp_ingredients add column overhead text check (overhead in ('hot', 'cold', 'both'));
alter table public.hpp_ingredients add column retail_price numeric;  -- harga beli satuan/eceran per kemasan (pembanding)

alter table public.hpp_menus add column add_sugar boolean not null default false;
alter table public.hpp_menus add column auto_price boolean not null default false;

alter table public.hpp_recipe_items alter column qty drop not null;  -- null = takaran standar kopi
alter table public.hpp_recipe_items drop constraint if exists hpp_recipe_items_qty_check;
alter table public.hpp_recipe_items add constraint hpp_recipe_items_qty_check check (qty is null or qty > 0);

-- 2. Pelengkap: satuan pembelian & peruntukan dari sheet Master Bahan & Overhead
update public.hpp_ingredients i set pack_price = v.price, pack_qty = v.qty, unit = v.unit, overhead = v.oh, note = v.note
  from (values
    ('Gelas Aqua (panas)', 275000, 2000, 'pcs',   'hot',  'Bal isi 2.000 pcs'),
    ('Gelas Plastik 16oz', 370000, 2000, 'pcs',   'cold', 'Bal isi 2.000 pcs'),
    ('Sedotan Steril',      11500,  385, 'pcs',   'cold', 'Bal/Pack isi 385 pcs'),
    ('Air Galon',            8000,   76, 'porsi', 'both', 'Galon ≈ 76 porsi'),
    ('Es Batu Kristal',     22000,   90, 'porsi', 'cold', 'Pack ≈ 90 porsi')
  ) as v(name, price, qty, unit, oh, note)
 where i.name = v.name;

insert into public.hpp_price_history (ingredient_id, price, note)
select id, pack_price, 'Satuan pembelian dari Master Bahan & Overhead'
  from public.hpp_ingredients where overhead is not null;

-- 3. Harga eceran & keterangan grosir dari sheet HPP Minuman
update public.hpp_ingredients i
   set retail_price = v.retail,
       note = case when i.note is null then v.grosir
                   when position(v.grosir in i.note) > 0 then i.note
                   else i.note || ' · ' || v.grosir end
  from (values
    ('Sopic Aceh 1kg',                 80000,    'Satuan 1kg'),
    ('Sopic Sidikalang 1kg',           60000,    'Satuan 1kg'),
    ('Kapal Api Silver 350gr',         33000,    'Grosir 9 pouch (Rp271.250)'),
    ('Gadjah 138gr',                   17500,    'Grosir 20 pouch (Rp320.000)'),
    ('AMH Jahe Merah 10''s',            9200,    'Grosir 20 renceng (Rp172.000)'),
    ('Max Tea Lemon Tea 30''s',        47500,    'Satuan 30''s'),
    ('Frisian Flag Kental Manis 6''s',  8500,    'Diskon 6''s (Rp8.075)'),
    ('Anget Sari Susu Jahe 10''s',     11200,    'Grosir 25 renceng (Rp265.000)'),
    ('Beng Beng Drink 10''s',          22000,    'Grosir 12 renceng (Rp249.000)'),
    ('Milo Biasa 10''s',               19200,    'Grosir 4-20 renceng (Rp18.175/renceng)'),
    ('Nutrisari 10''s',                12800,    'Satuan 10''s'),
    ('Chocodrink 10''s',               20500,    'Grosir 8 renceng (Rp152.050)'),
    ('Energen 10''s',                  20500,    'Grosir 16 renceng (Rp308.000)'),
    ('Adem Sari 24''s',                49375,    'Grosir 24 hanger (Rp1.185.000)'),
    ('Max Tea Teh Tarik 50''s',        24380,    'Grosir 8x50''s (Rp917.500)'),
    ('Good Day Cappuccino 10''s',      21500,    'Grosir 12 renceng (Rp238.500)'),
    ('Good Day Merah & Putih 10''s',   15000,    'Grosir 12 renceng (Rp166.500)'),
    ('Caffino Coklat 30''s',           23766.67, 'Grosir 12 renceng (Rp177.672)'),
    ('Luwak White Coffee 10''s',       15700,    'Grosir 12 renceng (Rp174.500)'),
    ('Indocafe Coffeemix 100''s',     169900,    'Diskon 10 renceng (Rp162.900)'),
    ('ABC Susu 10''s',                 17100,    'Grosir 12 renceng (Rp195.900)'),
    ('Caffino Hitam 30''s',            26933.33, 'Grosir 12 renceng (Rp201.768)')
  ) as v(name, retail, grosir)
 where i.name = v.name;

-- 4. Parameter standar (sheet Master bagian A & D)
insert into public.settings (key, value) values ('hpp_params', '{}') on conflict (key) do nothing;
update public.settings
   set value = ((value::jsonb || jsonb_build_object(
         'coffee_g',    coalesce((value::jsonb->>'coffee_g')::numeric, 8),
         'sugar_g',     coalesce((value::jsonb->>'sugar_g')::numeric, 23),
         'sugar_id',    (select id from public.hpp_ingredients where name = 'Gula Pasir' limit 1),
         'cold_markup', 1000,
         'tier1_below', 1500,
         'tier2_upto',  2000,
         'tier_prices', jsonb_build_array(5000, 6000, 7000)
       )) - 'sugar_price_kg' - 'hot_cup' - 'water' - 'cold_cup' - 'ice' - 'straw')::text
 where key = 'hpp_params';

-- 5. Resep: gula → add_sugar, overhead → otomatis, kopi takaran standar → qty kosong
update public.hpp_menus m set add_sugar = true
 where exists (select 1 from public.hpp_recipe_items r join public.hpp_ingredients i on i.id = r.ingredient_id
                where r.menu_id = m.id and i.name = 'Gula Pasir');
delete from public.hpp_recipe_items r using public.hpp_ingredients i
 where i.id = r.ingredient_id and (i.name = 'Gula Pasir' or i.overhead is not null);
update public.hpp_recipe_items r set qty = null
  from public.hpp_ingredients i
 where i.id = r.ingredient_id and i.category = 'kopi'
   and r.qty = coalesce((select (value::jsonb->>'coffee_g')::numeric from public.settings where key = 'hpp_params'), 8);

-- 6. Harga jual sesuai sheet: sachet ikut tier (kecuali Indocafe manual Rp5.000); dingin = panas + 1.000
update public.hpp_menus set sell_hot = 5000, sell_cold = null where name = 'Indocafe Coffeemix 100''s';
update public.hpp_menus set auto_price = true where category = 'sachet' and name <> 'Indocafe Coffeemix 100''s';
update public.hpp_menus set sell_cold = null where category <> 'makanan' and (sell_cold is null or sell_cold = sell_hot + 1000);

commit;
