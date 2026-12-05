-- 0009 · Admin growth tools
--   1. Referrals: a shop can be "referred by" another shop. The first time the new shop pays rent,
--      the shop that referred it gets ONE FREE MONTH automatically (recorded as a GH₵0 "referral" payment).
--   2. Announcements: messages from TaadiPOS shown inside every shop's app (all / by plan / one shop).
--   3. Shop health: each device reports its app version; devices refused because of the device limit
--      are recorded (for the upgrade list); admin_shop_health() gives the admin one row per shop.

-- ------------------------------------------------------------------ 1. Referrals
alter table public.shops
  add column if not exists referred_by uuid references public.shops(id) on delete set null,
  add column if not exists referral_rewarded_at timestamptz;
do $$ begin
  alter table public.shops add constraint shops_no_self_referral check (referred_by is null or referred_by <> id);
exception when duplicate_object then null; end $$;

alter table public.rent_payments add column if not exists kind text not null default 'rent';
do $$ begin
  alter table public.rent_payments add constraint rent_payments_kind_chk check (kind in ('rent', 'referral'));
exception when duplicate_object then null; end $$;
-- free months are GH₵0 rows; real rent must still be > 0
alter table public.rent_payments drop constraint if exists rent_payments_amount_check;
do $$ begin
  alter table public.rent_payments add constraint rent_payments_amount_check
    check ((kind = 'rent' and amount > 0) or (kind = 'referral' and amount = 0));
exception when duplicate_object then null; end $$;

-- shops can't change who referred them (or fake a reward) from their own device
create or replace function public.protect_shop_billing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() and coalesce(auth.role(), '') <> 'service_role' then
    new.paid_until    := old.paid_until;
    new.status        := old.status;
    new.monthly_fee   := old.monthly_fee;
    new.plan          := old.plan;
    new.grace_days    := old.grace_days;
    new.code          := old.code;
    new.suspended_at  := old.suspended_at;
    new.extra_devices := old.extra_devices;
    new.referred_by   := old.referred_by;
    new.referral_rewarded_at := old.referral_rewarded_at;
  end if;
  if new.status = 'suspended' and old.status is distinct from 'suspended' then new.suspended_at := now(); end if;
  if new.status = 'active' then new.suspended_at := null; end if;
  return new;
end $$;

create or replace function public.referral_reward() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ref uuid; v_name text; v_start date; v_end date;
begin
  if new.kind <> 'rent' or new.amount <= 0 then return new; end if;
  select referred_by, name into v_ref, v_name from public.shops
    where id = new.shop_id and referral_rewarded_at is null for update;
  if v_ref is null then return new; end if;
  select greatest(paid_until, current_date) into v_start from public.shops where id = v_ref for update;
  if v_start is null then return new; end if;
  v_end := (v_start + interval '1 month')::date;
  update public.shops set referral_rewarded_at = now() where id = new.shop_id;
  insert into public.rent_payments(shop_id, amount, months, period_start, period_end, received_by, note, kind)
    values (v_ref, 0, 1, v_start, v_end, 'Referral', left('Free month for bringing ' || v_name || ' to TaadiPOS', 300), 'referral');
  update public.shops set paid_until = v_end where id = v_ref;
  return new;
end $$;
drop trigger if exists trg_referral_reward on public.rent_payments;
create trigger trg_referral_reward after insert on public.rent_payments
  for each row execute function public.referral_reward();
revoke execute on function public.referral_reward() from public, anon, authenticated;

-- ------------------------------------------------------------------ 2. Announcements
create table if not exists public.announcements (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (length(title) between 1 and 80),
  body       text not null default '' check (length(body) <= 500),
  tone       text not null default 'info' check (tone in ('info', 'new', 'warning')),
  target     text not null default 'all' check (target in ('all', 'starter', 'standard', 'supermarket', 'shop')),
  shop_id    uuid references public.shops(id) on delete cascade,
  starts_at  timestamptz not null default now(),
  ends_at    timestamptz,
  created_at timestamptz not null default now(),
  constraint announcements_shop_chk check (target <> 'shop' or shop_id is not null)
);
create index if not exists announcements_live_idx on public.announcements (starts_at desc);
alter table public.announcements enable row level security;
drop policy if exists ann_read on public.announcements;
create policy ann_read on public.announcements for select to authenticated using (
  public.is_platform_admin() or (
    public.my_shop_id() is not null
    and starts_at <= now() and (ends_at is null or ends_at > now())
    and (target = 'all'
         or (target = 'shop' and shop_id = public.my_shop_id())
         or target = (select s.plan from public.shops s where s.id = public.my_shop_id()))));
drop policy if exists ann_admin_insert on public.announcements;
create policy ann_admin_insert on public.announcements for insert to authenticated with check (public.is_platform_admin());
drop policy if exists ann_admin_update on public.announcements;
create policy ann_admin_update on public.announcements for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
drop policy if exists ann_admin_delete on public.announcements;
create policy ann_admin_delete on public.announcements for delete to authenticated using (public.is_platform_admin());
revoke all on public.announcements from anon;
grant select, insert, update, delete on public.announcements to authenticated;

-- ------------------------------------------------------------------ 3. Shop health
alter table public.shop_devices add column if not exists app_version text;

create table if not exists public.shop_device_denials (
  id         bigserial primary key,
  shop_id    uuid not null references public.shops(id) on delete cascade,
  install_id text not null,
  label      text,
  at         timestamptz not null default now()
);
create index if not exists shop_device_denials_idx on public.shop_device_denials (shop_id, at desc);
alter table public.shop_device_denials enable row level security;
drop policy if exists denials_admin_read on public.shop_device_denials;
create policy denials_admin_read on public.shop_device_denials for select to authenticated using (public.is_platform_admin());
revoke all on public.shop_device_denials from anon, authenticated;
grant select on public.shop_device_denials to authenticated;

-- Same rules as 0008, plus: remembers the app version, and writes down refused devices
-- (at most once every 6 hours per device, so a phone retrying doesn't flood the table).
drop function if exists public.device_checkin(text, text, text);
create or replace function public.device_checkin(p_install text, p_code text, p_label text, p_version text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_shop  uuid := public.my_shop_id();
  v_limit int;
  v_rank  int;
  v_used  int;
  d public.shop_devices;
begin
  if v_shop is null then raise exception 'No shop linked to this login'; end if;
  if p_install is null or p_install !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'Bad device id'; end if;
  perform pg_advisory_xact_lock(hashtext('taadi-devices:' || v_shop::text));
  v_limit := public.plan_device_limit(v_shop);
  select * into d from public.shop_devices where shop_id = v_shop and install_id = p_install;

  if found and d.removed_at is null and d.last_seen > now() - interval '30 days' then
    update public.shop_devices set last_seen = now(), code = left(p_code, 8), label = left(coalesce(p_label, ''), 80),
           app_version = coalesce(left(p_version, 40), app_version)
      where shop_id = v_shop and install_id = p_install;
    select count(*) + 1 into v_rank from public.active_devices(v_shop) a
      where (a.first_seen, a.install_id) < (d.first_seen, d.install_id);
    if v_rank > v_limit then return public.device_report(v_shop, p_install, false, 'full'); end if;
    return public.device_report(v_shop, p_install, true, null);
  end if;

  select count(*) into v_used from public.active_devices(v_shop);
  if v_used >= v_limit then
    if not exists (select 1 from public.shop_device_denials x where x.shop_id = v_shop and x.install_id = p_install and x.at > now() - interval '6 hours') then
      insert into public.shop_device_denials(shop_id, install_id, label) values (v_shop, p_install, left(coalesce(p_label, ''), 80));
    end if;
    return public.device_report(v_shop, p_install, false, case when found and d.removed_at is not null and d.removed_by <> 'self' then 'removed' else 'full' end);
  end if;
  insert into public.shop_devices(shop_id, install_id, code, label, first_seen, last_seen, app_version)
  values (v_shop, p_install, left(p_code, 8), left(coalesce(p_label, ''), 80), now(), now(), left(p_version, 40))
  on conflict (shop_id, install_id) do update
    set code = excluded.code, label = excluded.label, first_seen = now(), last_seen = now(), removed_at = null, removed_by = null,
        app_version = coalesce(excluded.app_version, public.shop_devices.app_version);
  return public.device_report(v_shop, p_install, true, null);
end $$;
revoke execute on function public.device_checkin(text, text, text, text) from public, anon;
grant execute on function public.device_checkin(text, text, text, text) to authenticated;

-- One row per shop for the admin: devices, versions, staff, refused devices.
create or replace function public.admin_shop_health()
returns table(shop_id uuid, device_limit int, devices_active int, devices jsonb, staff_active int, staff_limit int,
              denials_30d int, last_denied_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_platform_admin() then raise exception 'Only the platform owner can view shop health'; end if;
  return query
  select s.id,
         public.plan_device_limit(s.id),
         (select count(*)::int from public.active_devices(s.id)),
         coalesce((select jsonb_agg(jsonb_build_object('label', d.label, 'code', d.code, 'last_seen', d.last_seen,
                                                       'first_seen', d.first_seen, 'app_version', d.app_version) order by d.first_seen)
                   from public.active_devices(s.id) d), '[]'::jsonb),
         (select count(*)::int from public.staff st where st.shop_id = s.id and st.active),
         (case s.plan when 'starter' then 2 when 'standard' then 6 when 'supermarket' then 20 else 2 end),
         (select count(*)::int from public.shop_device_denials x where x.shop_id = s.id and x.at > now() - interval '30 days'),
         (select max(x.at) from public.shop_device_denials x where x.shop_id = s.id)
  from public.shops s;
end $$;
revoke execute on function public.admin_shop_health() from public, anon;
grant execute on function public.admin_shop_health() to authenticated;
