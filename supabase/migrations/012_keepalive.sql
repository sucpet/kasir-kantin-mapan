-- Keepalive: satu penulisan kecil agar Supabase menghitung ada aktivitas (query baca saja tidak cukup).
-- Hanya menulis satu baris settings ('_keepalive' = waktu); tidak menerima input.
create or replace function public.keepalive() returns timestamptz
language sql security definer set search_path = public as $$
  insert into public.settings (key, value) values ('_keepalive', now()::text)
  on conflict (key) do update set value = excluded.value
  returning now();
$$;

revoke execute on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
