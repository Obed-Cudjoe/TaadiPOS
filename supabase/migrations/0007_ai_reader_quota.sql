-- =====================================================================
-- TaadiPOS 0007: daily limit for the camera "AI reader" (product names / barcode numbers from a photo).
-- Keeps the Cloudflare Workers AI free allowance from being used up by one shop or by strangers.
-- Only the Worker (service role) can call ai_take(); shops can't change their own counter.
-- =====================================================================
create table if not exists public.ai_usage (
  key  text not null check (length(key) <= 80),
  day  date not null default (now() at time zone 'utc')::date,
  n    int  not null default 0,
  primary key (key, day)
);
alter table public.ai_usage enable row level security;   -- no policies: invisible to shops
revoke all on public.ai_usage from public, anon, authenticated;

create or replace function public.ai_take(p_key text, p_limit int) returns boolean
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.ai_usage(key, day, n) values (p_key, (now() at time zone 'utc')::date, 1)
  on conflict (key, day) do update set n = ai_usage.n + 1
  returning n into v;
  delete from public.ai_usage where day < (now() at time zone 'utc')::date - 7;
  return v <= p_limit;
end $$;
revoke execute on function public.ai_take(text, int) from public, anon, authenticated;
grant execute on function public.ai_take(text, int) to service_role;
