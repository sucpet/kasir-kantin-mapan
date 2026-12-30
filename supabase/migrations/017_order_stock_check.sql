-- Tolak pesanan /order bila ada menu yang Habis / stoknya kurang.
-- Sebelumnya menu habis tetap masuk ke order_items (bahkan tidak dihitung di total).
-- Sama dengan 008, hanya ditambah pengecekan stok. create or replace mempertahankan grant.
create or replace function public.customer_create_order(
  p_token          uuid,
  p_customer_name  text,
  p_payment_method text,
  p_redeem_points  integer,
  p_dining_type    text,
  p_items          jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text;
  v_out   text;
begin
  if p_token is not null then
    v_phone := customer_phone_from_token(p_token);
    if v_phone is null then raise exception 'session expired'; end if;
  end if;

  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'pesanan kosong';
  end if;

  -- jumlah per menu (baris dengan pilihan berbeda digabung)
  select string_agg(coalesce(m.name, '?'), ', ')
    into v_out
    from (
      select (item->>'menu_item_id')::uuid as id, sum((item->>'qty')::integer) as qty
        from jsonb_array_elements(p_items) item
       group by 1
    ) want
    left join public.menu_items m on m.id = want.id
   where m.id is null
      or not m.available
      or (m.stock is not null and m.stock < want.qty);

  if v_out is not null then
    raise exception 'stok habis: %', v_out;
  end if;

  return create_order(p_customer_name, v_phone, p_payment_method, 'customer',
                      case when v_phone is null then 0 else p_redeem_points end,
                      p_dining_type, p_items);
end $$;

grant execute on function public.customer_create_order(uuid, text, text, integer, text, jsonb) to anon, authenticated;
