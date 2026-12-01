-- =====================================================================
-- TaadiPOS 0006: owner protection
--  * staff.perms: what each MANAGER may do without the owner's PIN (owner sets it; default = nothing)
--  * audit_log: who cancelled / changed / discounted / lowered stock / opened the drawer / counted cash.
--    APPEND-ONLY: a shop can add entries and read its own, but nobody (not even the owner) can edit or
--    delete them. Not visible to the platform admin (it's the shop's private business).
-- =====================================================================

alter table public.staff add column if not exists perms jsonb not null default '{}'::jsonb;

create table if not exists public.audit_log (
  id          uuid primary key,
  shop_id     uuid not null references public.shops(id) on delete cascade,
  staff_id    uuid,
  staff_name  text not null default '' check (length(staff_name) <= 80),
  action      text not null check (action ~ '^[a-z_]{2,30}$'),
  summary     text not null default '' check (length(summary) <= 500),
  amount      numeric(12,2),
  details     jsonb not null default '{}'::jsonb check (length(details::text) <= 8000),
  approved_by text check (length(approved_by) <= 80),
  device_id   text check (length(device_id) <= 20),
  created_at  timestamptz not null,
  synced_at   timestamptz not null default now()
);
create index if not exists audit_log_shop_synced_idx  on public.audit_log(shop_id, synced_at);
create index if not exists audit_log_shop_created_idx on public.audit_log(shop_id, created_at);

alter table public.audit_log enable row level security;
drop policy if exists audit_read on public.audit_log;
drop policy if exists audit_insert on public.audit_log;
create policy audit_read   on public.audit_log for select using (shop_id = public.my_shop_id());
create policy audit_insert on public.audit_log for insert with check (shop_id = public.my_shop_id());
-- no update / delete policies → impossible through the API
revoke update, delete, truncate on public.audit_log from public, anon, authenticated;
grant select, insert on public.audit_log to authenticated;

-- Server stamps the upload time (used for syncing to the owner's other devices) and keeps the
-- device's time honest (can't be dated more than a day into the future).
create or replace function public.audit_log_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.synced_at := now();
  if new.created_at > now() + interval '1 day' then new.created_at := now(); end if;
  return new;
end $$;
revoke execute on function public.audit_log_stamp() from public, anon, authenticated;
drop trigger if exists trg_audit_log_stamp on public.audit_log;
create trigger trg_audit_log_stamp before insert on public.audit_log
  for each row execute function public.audit_log_stamp();

-- Belt and braces: even with direct database access, log lines can't be edited, and can only be
-- removed together with the whole shop (TaadiPOS "delete shop" → ON DELETE CASCADE).
create or replace function public.audit_log_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then raise exception 'The activity log cannot be changed'; end if;
  if exists (select 1 from public.shops where id = old.shop_id) then
    raise exception 'The activity log cannot be deleted';
  end if;
  return old;
end $$;
revoke execute on function public.audit_log_lock() from public, anon, authenticated;
drop trigger if exists trg_audit_log_lock on public.audit_log;
create trigger trg_audit_log_lock before update or delete on public.audit_log
  for each row execute function public.audit_log_lock();
