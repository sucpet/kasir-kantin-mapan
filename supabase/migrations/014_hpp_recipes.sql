-- HPP berbasis resep: hpp_products → bahan baku (hpp_ingredients); menu HPP punya resep Panas & Dingin.
-- Data lama dipindahkan: tiap produk yang punya harga jual menjadi menu dengan resep setara rumus lama
-- (kopi: takaran gr + gula; sachet: 1 sachet; + gelas/air/es/sedotan), jadi margin tidak berubah.
-- Takaran & harga pelengkap diambil dari settings 'hpp_params' (Biaya Dasar lama).
-- Jalankan di Supabase Dashboard → SQL Editor (sekali; semuanya dalam satu transaksi).

begin;

-- 1. Produk → bahan baku
alter table public.hpp_products rename to hpp_ingredients;
alter table public.hpp_ingredients drop constraint if exists hpp_products_category_check;
alter table public.hpp_ingredients add constraint hpp_ingredients_category_check
  check (category in ('kopi', 'sachet', 'makanan', 'pelengkap'));
alter table public.hpp_ingredients add column unit text not null default 'pcs'
  check (unit in ('gr', 'ml', 'pcs', 'sachet', 'cup'));
update public.hpp_ingredients set unit = case category when 'kopi' then 'gr' when 'sachet' then 'sachet' else 'pcs' end;
comment on column public.hpp_ingredients.pack_qty is 'isi per kemasan, dalam satuan unit';

alter table public.hpp_price_history rename column product_id to ingredient_id;

-- 2. Menu HPP & resep
create table public.hpp_menus (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (category in ('kopi', 'sachet', 'makanan', 'lainnya')),
  sell_hot integer,   -- harga jual panas (makanan: harga jual)
  sell_cold integer,  -- harga jual dingin; makanan tidak punya
  note text,
  created_at timestamptz not null default now()
);

create table public.hpp_recipe_items (
  id uuid primary key default gen_random_uuid(),
  menu_id uuid not null references public.hpp_menus(id) on delete cascade,
  serve text not null check (serve in ('hot', 'cold')),
  ingredient_id uuid not null references public.hpp_ingredients(id) on delete restrict,
  qty numeric not null check (qty > 0)
);
create index hpp_recipe_items_menu on public.hpp_recipe_items (menu_id);
create index hpp_recipe_items_ingredient on public.hpp_recipe_items (ingredient_id);

alter table public.hpp_menus enable row level security;
alter table public.hpp_recipe_items enable row level security;
create policy staff_all on public.hpp_menus for all to authenticated using (true) with check (true);
create policy staff_all on public.hpp_recipe_items for all to authenticated using (true) with check (true);

-- 3. Pelengkap sebagai bahan baku + menu & resep dari data lama
do $$
declare
  p jsonb := coalesce((select value::jsonb from public.settings where key = 'hpp_params'), '{}'::jsonb);
  coffee_g numeric := coalesce((p->>'coffee_g')::numeric, 8);
  sugar_g numeric := coalesce((p->>'sugar_g')::numeric, 23);
  v_sugar uuid; v_hot_cup uuid; v_water uuid; v_cold_cup uuid; v_ice uuid; v_straw uuid;
  r record; v_menu uuid;
begin
  insert into public.hpp_ingredients (name, category, unit, pack_price, pack_qty) values
    ('Gula Pasir', 'pelengkap', 'gr', coalesce((p->>'sugar_price_kg')::numeric, 17500), 1000) returning id into v_sugar;
  insert into public.hpp_ingredients (name, category, unit, pack_price, pack_qty) values
    ('Gelas Aqua (panas)', 'pelengkap', 'pcs', coalesce((p->>'hot_cup')::numeric, 137.5), 1) returning id into v_hot_cup;
  insert into public.hpp_ingredients (name, category, unit, pack_price, pack_qty) values
    ('Air Galon', 'pelengkap', 'cup', coalesce((p->>'water')::numeric, 105.26), 1) returning id into v_water;
  insert into public.hpp_ingredients (name, category, unit, pack_price, pack_qty) values
    ('Gelas Plastik 16oz', 'pelengkap', 'pcs', coalesce((p->>'cold_cup')::numeric, 185), 1) returning id into v_cold_cup;
  insert into public.hpp_ingredients (name, category, unit, pack_price, pack_qty) values
    ('Es Batu Kristal', 'pelengkap', 'cup', coalesce((p->>'ice')::numeric, 244.44), 1) returning id into v_ice;
  insert into public.hpp_ingredients (name, category, unit, pack_price, pack_qty) values
    ('Sedotan Steril', 'pelengkap', 'pcs', coalesce((p->>'straw')::numeric, 29.87), 1) returning id into v_straw;

  for r in select * from public.hpp_ingredients
            where category <> 'pelengkap' and (sell_hot is not null or sell_cold is not null) loop
    insert into public.hpp_menus (name, category, sell_hot, sell_cold, created_at)
    values (r.name, r.category, r.sell_hot, case when r.category = 'makanan' then null else r.sell_cold end, r.created_at)
    returning id into v_menu;

    if r.category = 'makanan' then
      insert into public.hpp_recipe_items (menu_id, serve, ingredient_id, qty) values (v_menu, 'hot', r.id, 1);
      continue;
    end if;

    -- bahan utama + gula (kopi saja; sachet sudah premix)
    insert into public.hpp_recipe_items (menu_id, serve, ingredient_id, qty)
    select v_menu, s, r.id, case when r.category = 'kopi' then coffee_g else 1 end from unnest(array['hot', 'cold']) s;
    if r.category = 'kopi' then
      insert into public.hpp_recipe_items (menu_id, serve, ingredient_id, qty)
      select v_menu, s, v_sugar, sugar_g from unnest(array['hot', 'cold']) s;
    end if;

    insert into public.hpp_recipe_items (menu_id, serve, ingredient_id, qty) values
      (v_menu, 'hot',  v_hot_cup, 1), (v_menu, 'hot',  v_water, 1),
      (v_menu, 'cold', v_cold_cup, 1), (v_menu, 'cold', v_ice, 1), (v_menu, 'cold', v_straw, 1), (v_menu, 'cold', v_water, 1);
  end loop;
end $$;

-- 4. Harga jual sekarang milik menu
alter table public.hpp_ingredients drop column sell_hot, drop column sell_cold;

commit;
