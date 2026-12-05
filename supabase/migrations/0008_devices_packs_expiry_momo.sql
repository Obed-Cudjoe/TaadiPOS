-- =====================================================================
-- TaadiPOS 0008: device limits per plan, crate/pack selling, expiry dates,
--                MoMo transaction ID, owner's WhatsApp for daily summaries,
--                staff PIN limit per plan.
-- Safe to re-run.
--
-- DEVICE LIMIT: every phone / tablet / laptop that signs in with the shop login takes a slot.
--   Starter 1 · Standard 2 · Supermarket 5, plus shops.extra_devices (GH₵50/month each, set by admin).
--   A device not seen for 30 days frees its slot by itself (lost / broken phones).
--   The shop owner can remove a device 3 times per 30 days; TaadiPOS admin can always remove.
--   Signing out a device (online) frees its slot.
--   Sales from a removed device are STILL accepted, so no sale is ever lost.
-- =====================================================================

-- ---------------------------------------------------------------- new columns
alter table public.shops add column if not exists extra_devices int not null default 0;
alter table public.shops drop constraint if exists shops_extra_devices_chk;
alter table public.shops add constraint shops_extra_devices_chk check (extra_devices between 0 and 50);
alter table public.shops add column if not exists whatsapp text;
alter table public.shops drop constraint if exists shops_whatsapp_chk;
alter table public.shops add constraint shops_whatsapp_chk check (whatsapp is null or length(whatsapp) <= 20);
alter table public.shops add column if not exists momo_ref_required boolean not null default false;

alter table public.products add column if not exists pack_size  numeric(12,3);
alter table public.products add column if not exists pack_name  text;
alter table public.products add column if not exists pack_price numeric(12,2);
alter table public.products add column if not exists expiry     date;
alter table public.products drop constraint if exists products_pack_chk;
alter table public.products add constraint products_pack_chk check (
  (pack_size is null or (pack_size > 1 and pack_size <= 10000))
  and (pack_name is null or length(pack_name) <= 20)
  and (pack_price is null or pack_price >= 0));

alter table public.sales add column if not exists momo_ref text;
alter table public.sales drop constraint if exists sales_momo_ref_chk;
alter table public.sales add constraint sales_momo_ref_chk check (momo_ref is null or length(momo_ref) <= 40);

-- extra_devices is billing: only TaadiPOS admin may change it (same as plan / fee)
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
  end if;
  if new.status = 'suspended' and old.status is distinct from 'suspended' then new.suspended_at := now(); end if;
  if new.status = 'active' then new.suspended_at := null; end if;
  return new;
end $$;

-- ---------------------------------------------------------------- record_sale (+ MoMo transaction ID)
create or replace function public.record_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_shop uuid := public.my_shop_id();
  v_sale uuid := (p->>'id')::uuid;
  v_created timestamptz := coalesce((p->>'created_at')::timestamptz, now());
  v_item jsonb;
  v_pid  uuid;
  v_qty  numeric;
begin
  if v_shop is null then raise exception 'No shop linked to this login'; end if;
  if exists (select 1 from sales where id = v_sale) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if v_created > now() + interval '1 day' then
    raise exception 'This sale has a future date. Check the date and time on this device.';
  end if;
  if v_created >= public.shop_lock_at(v_shop) then
    raise exception 'Rent unpaid: this TaadiPOS shop is locked. The sale will upload after rent is paid.';
  end if;
  if coalesce(p->>'payment_method', 'cash') not in ('cash', 'momo') then
    raise exception 'Only cash and MoMo sales are allowed';
  end if;

  insert into sales(id, shop_id, receipt_no, staff_id, staff_name, customer_id, subtotal, discount,
                    total, paid, change_given, payment_method, status, device_id, created_at, momo_ref)
  values (v_sale, v_shop, left(p->>'receipt_no', 40), nullif(p->>'staff_id','')::uuid, left(p->>'staff_name', 80),
          null, (p->>'subtotal')::numeric, coalesce((p->>'discount')::numeric,0),
          (p->>'total')::numeric, coalesce((p->>'paid')::numeric,0), coalesce((p->>'change_given')::numeric,0),
          coalesce(p->>'payment_method','cash'), 'completed', left(p->>'device_id', 80), v_created,
          nullif(left(trim(coalesce(p->>'momo_ref','')), 40), ''));

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_pid := nullif(v_item->>'product_id','')::uuid;
    v_qty := (v_item->>'qty')::numeric;
    if v_pid is not null and not exists (select 1 from products where id = v_pid and shop_id = v_shop) then
      v_pid := null;
    end if;
    insert into sale_items(sale_id, shop_id, product_id, name, qty, price, cost, line_total)
    values (v_sale, v_shop, v_pid, left(v_item->>'name', 160), v_qty, (v_item->>'price')::numeric,
            coalesce((v_item->>'cost')::numeric,0), (v_item->>'line_total')::numeric);
    if v_pid is not null then
      update products set stock = stock - v_qty, updated_at = now() where id = v_pid and shop_id = v_shop;
      insert into stock_movements(shop_id, product_id, qty_change, reason, ref_id, staff_name)
      values (v_shop, v_pid, -v_qty, 'sale', v_sale, left(p->>'staff_name', 80));
    end if;
  end loop;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.record_sale(jsonb) to authenticated;

-- ---------------------------------------------------------------- devices
create table if not exists public.shop_devices (
  shop_id    uuid not null references public.shops(id) on delete cascade,
  install_id text not null check (install_id ~ '^[A-Za-z0-9-]{8,64}$'),
  code       text check (length(code) <= 8),
  label      text not null default '' check (length(label) <= 80),
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  removed_at timestamptz,
  removed_by text check (removed_by in ('shop', 'admin', 'self')),
  primary key (shop_id, install_id)
);
alter table public.shop_devices enable row level security;
-- Every removal by the shop owner, kept even if that device later comes back (the 3-per-30-days limit counts these)
create table if not exists public.shop_device_removals (
  id         bigint generated always as identity primary key,
  shop_id    uuid not null references public.shops(id) on delete cascade,
  install_id text not null,
  removed_at timestamptz not null default now()
);
create index if not exists shop_device_removals_idx on public.shop_device_removals(shop_id, removed_at);
alter table public.shop_device_removals enable row level security;
revoke all on public.shop_device_removals from public, anon, authenticated;
drop policy if exists devices_read on public.shop_devices;
create policy devices_read on public.shop_devices for select using (shop_id = public.my_shop_id() or public.is_platform_admin());
revoke insert, update, delete, truncate on public.shop_devices from public, anon, authenticated;
grant select on public.shop_devices to authenticated;

create or replace function public.plan_device_limit(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select (case s.plan when 'starter' then 1 when 'standard' then 2 when 'supermarket' then 5 else 1 end)
         + coalesce(s.extra_devices, 0)
  from public.shops s where s.id = p_shop;
$$;

-- The devices that hold a slot right now, oldest first
create or replace function public.active_devices(p_shop uuid) returns setof public.shop_devices
language sql stable security definer set search_path = public as $$
  select * from public.shop_devices
  where shop_id = p_shop and removed_at is null and last_seen > now() - interval '30 days'
  order by first_seen, install_id;
$$;

create or replace function public.device_report(p_shop uuid, p_install text, p_ok boolean, p_reason text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'ok', p_ok, 'reason', p_reason, 'limit', public.plan_device_limit(p_shop),
    'removals_left', greatest(0, 3 - (select count(*) from public.shop_device_removals
                                        where shop_id = p_shop and removed_at > now() - interval '30 days')),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('install_id', d.install_id, 'code', d.code, 'label', d.label,
                                                              'first_seen', d.first_seen, 'last_seen', d.last_seen, 'me', d.install_id = p_install))
                         from public.active_devices(p_shop) d), '[]'::jsonb));
$$;

-- Called by every device when it opens / every few minutes online. Takes a free slot if there is one.
create or replace function public.device_checkin(p_install text, p_code text, p_label text) returns jsonb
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
    update public.shop_devices set last_seen = now(), code = left(p_code, 8), label = left(coalesce(p_label, ''), 80)
      where shop_id = v_shop and install_id = p_install;
    -- After a plan downgrade the oldest devices keep working
    select count(*) + 1 into v_rank from public.active_devices(v_shop) a
      where (a.first_seen, a.install_id) < (d.first_seen, d.install_id);
    if v_rank > v_limit then return public.device_report(v_shop, p_install, false, 'full'); end if;
    return public.device_report(v_shop, p_install, true, null);
  end if;

  select count(*) into v_used from public.active_devices(v_shop);
  if v_used >= v_limit then
    return public.device_report(v_shop, p_install, false, case when found and d.removed_at is not null and d.removed_by <> 'self' then 'removed' else 'full' end);
  end if;
  insert into public.shop_devices(shop_id, install_id, code, label, first_seen, last_seen)
  values (v_shop, p_install, left(p_code, 8), left(coalesce(p_label, ''), 80), now(), now())
  on conflict (shop_id, install_id) do update
    set code = excluded.code, label = excluded.label, first_seen = now(), last_seen = now(), removed_at = null, removed_by = null;
  return public.device_report(v_shop, p_install, true, null);
end $$;

-- Shop owner removes another device (lost phone, old laptop). 3 per 30 days, so slots can't be passed around all day.
create or replace function public.remove_device(p_install text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := public.my_shop_id();
begin
  if v_shop is null then raise exception 'No shop linked to this login'; end if;
  perform pg_advisory_xact_lock(hashtext('taadi-devices:' || v_shop::text));
  if (select count(*) from public.shop_device_removals where shop_id = v_shop and removed_at > now() - interval '30 days') >= 3 then
    raise exception 'You have already removed 3 devices in the last 30 days. WhatsApp TaadiPOS to remove another.';
  end if;
  update public.shop_devices set removed_at = now(), removed_by = 'shop'
    where shop_id = v_shop and install_id = p_install and removed_at is null;
  if not found then raise exception 'That device is not on the list any more.'; end if;
  insert into public.shop_device_removals(shop_id, install_id) values (v_shop, p_install);
  return jsonb_build_object('ok', true);
end $$;

-- A device signing out (online) gives its slot back. Doesn't count toward the 3 removals.
create or replace function public.device_leave(p_install text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := public.my_shop_id();
begin
  if v_shop is null then return jsonb_build_object('ok', false); end if;
  update public.shop_devices set removed_at = now(), removed_by = 'self'
    where shop_id = v_shop and install_id = p_install and removed_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- TaadiPOS admin: remove any device of any shop, no limit
create or replace function public.admin_remove_device(p_shop uuid, p_install text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Admins only'; end if;
  update public.shop_devices set removed_at = now(), removed_by = 'admin'
    where shop_id = p_shop and install_id = p_install and removed_at is null;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.plan_device_limit(uuid) from public, anon;
revoke execute on function public.active_devices(uuid) from public, anon, authenticated;
revoke execute on function public.device_report(uuid, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.device_checkin(text, text, text) from public, anon;
revoke execute on function public.remove_device(text) from public, anon;
revoke execute on function public.device_leave(text) from public, anon;
revoke execute on function public.admin_remove_device(uuid, text) from public, anon;
grant execute on function public.device_checkin(text, text, text) to authenticated;
grant execute on function public.remove_device(text) to authenticated;
grant execute on function public.device_leave(text) to authenticated;
grant execute on function public.admin_remove_device(uuid, text) to authenticated;
grant execute on function public.plan_device_limit(uuid) to authenticated;

-- ---------------------------------------------------------------- staff PIN limit per plan
-- Starter 2 · Standard 6 · Supermarket 20 ACTIVE staff (owner included). Editing existing staff always works.
create or replace function public.staff_limit_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int; v_n int; v_was_active boolean;
begin
  if not new.active then return new; end if;
  select active into v_was_active from public.staff where id = new.id;
  if found and v_was_active then return new; end if;   -- already counted (an upsert of an existing person)
  v_max := case (select plan from public.shops where id = new.shop_id)
             when 'starter' then 2 when 'standard' then 6 when 'supermarket' then 20 else 6 end;
  select count(*) into v_n from public.staff where shop_id = new.shop_id and active and id <> new.id;
  if v_n >= v_max then
    raise exception 'Your TaadiPOS plan allows % staff PINs. Turn off a staff member or ask TaadiPOS to upgrade.', v_max;
  end if;
  return new;
end $$;
revoke execute on function public.staff_limit_guard() from public, anon, authenticated;
drop trigger if exists trg_staff_limit on public.staff;
create trigger trg_staff_limit before insert or update on public.staff
  for each row execute function public.staff_limit_guard();
