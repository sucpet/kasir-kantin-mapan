-- Pesanan dari /order baru masuk POS kasir setelah pelanggan menekan "Sudah Bayar".
-- Sebelum itu pelanggan boleh membatalkan. Jalankan di Supabase Dashboard → SQL Editor (setelah 015).

alter table public.orders
  add column if not exists customer_paid_at timestamptz;  -- null = pelanggan belum menekan "Sudah Bayar"

-- Pesanan pelanggan lama dianggap sudah dikirim ke kasir (agar tidak hilang dari riwayat)
update public.orders set customer_paid_at = created_at
 where source = 'customer' and customer_paid_at is null;

-- Tanpa QRIS (bayar di kasir) tidak ada langkah "Sudah Bayar": langsung masuk kasir
create or replace function public.orders_customer_paid_default()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.source = 'customer' and new.payment_method is null and new.customer_paid_at is null then
    new.customer_paid_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists orders_customer_paid_default on public.orders;
create trigger orders_customer_paid_default
  before insert on public.orders
  for each row execute function public.orders_customer_paid_default();

-- Status untuk halaman pelanggan (sama dengan 010 + customer_paid_at)
create or replace function public.order_progress(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('status', status, 'served_at', served_at, 'queue_no', queue_no,
                            'payment_issue_at', payment_issue_at, 'customer_paid_at', customer_paid_at)
    from orders where id = p_order_id;
$$;
grant execute on function public.order_progress(uuid) to anon, authenticated;

-- Pelanggan menekan "Sudah Bayar": pesanan masuk POS kasir. Setelah ini tidak bisa dibatalkan.
create or replace function public.customer_mark_paid(p_order_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  update orders set customer_paid_at = now()
   where id = p_order_id and source = 'customer' and status = 'open' and customer_paid_at is null;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;
grant execute on function public.customer_mark_paid(uuid) to anon, authenticated;

-- Pelanggan membatalkan sebelum "Sudah Bayar" (kasir belum melihatnya). Poin yang ditahan ikut lepas.
create or replace function public.customer_cancel_order(p_order_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  delete from orders
   where id = p_order_id and source = 'customer' and status = 'open' and customer_paid_at is null;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;
grant execute on function public.customer_cancel_order(uuid) to anon, authenticated;
