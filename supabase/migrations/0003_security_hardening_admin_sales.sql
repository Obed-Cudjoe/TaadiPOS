-- =====================================================================
-- TaadiPOS 0003: security hardening + admin sales reports
-- Safe to re-run.
--
-- 1. Sales, sale items and stock history become READ-ONLY for shop logins.
--    They can only be written through record_sale / void_sale / adjust_stock,
--    so nobody can quietly delete or edit a sale to hide money.
-- 2. Rent lock is enforced by the DATABASE too (not just the app): a locked
--    shop cannot upload new sales or change products until rent is paid.
-- 3. Admin 2-step login: once you turn on an authenticator code, admin powers
--    need the code (AAL2), not just the password.
-- 4. Not-logged-in visitors lose every table permission except sending the
--    demo-request form; functions are no longer callable by visitors.
-- 5. Demo-request form: size limits + flood guard.
-- 6. Admin sales report functions.
-- =====================================================================

-- ---------------------------------------------------------------- helpers
alter table public.shops add column if not exists suspended_at timestamptz;

-- Admin = in platform_admins AND (has passed 2-step login OR has not turned 2-step on)
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
     and (coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
          or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'));
$$;

-- The moment a shop's till locks: end of grace period, or when you locked it by hand.
-- (Ghana is UTC+0, so dates line up with the app.)
create or replace function public.shop_lock_at(p_shop uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select least(
           case when s.status = 'suspended' then coalesce(s.suspended_at, '-infinity'::timestamptz) else 'infinity'::timestamptz end,
           ((s.paid_until + s.grace_days + 1)::timestamp at time zone 'UTC'))
  from public.shops s where s.id = p_shop;
$$;

create or replace function public.shop_writable(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(now() < public.shop_lock_at(p_shop), false);
$$;

-- Trusted clock for the app (stops "set the phone date back" tricks)
create or replace function public.server_now() returns timestamptz
language sql stable as $$ select now() $$;

-- Billing fields stay protected; also stamp when a shop is locked by hand.
create or replace function public.protect_shop_billing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- (current_user is the function owner inside SECURITY DEFINER, so check the API caller's role instead)
  if not public.is_platform_admin() and coalesce(auth.role(), '') <> 'service_role' then
    new.paid_until   := old.paid_until;
    new.status       := old.status;
    new.monthly_fee  := old.monthly_fee;
    new.plan         := old.plan;
    new.grace_days   := old.grace_days;
    new.code         := old.code;
    new.suspended_at := old.suspended_at;
  end if;
  if new.status = 'suspended' and old.status is distinct from 'suspended' then new.suspended_at := now(); end if;
  if new.status = 'active' then new.suspended_at := null; end if;
  return new;
end $$;

-- ---------------------------------------------------------------- policies
do $$ declare t text; p record; begin
  -- remove the old catch-all tenant policies
  foreach t in array array['staff','categories','products','customers','sales','sale_items','stock_movements','customer_payments'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I', p.policyname, t);
    end loop;
  end loop;

  -- Shop catalogue: read always; change only while the shop is not locked
  foreach t in array array['staff','categories','products','customers'] loop
    execute format($p$create policy %1$s_read on public.%1$s for select to authenticated
      using (shop_id = public.my_shop_id() or public.is_platform_admin())$p$, t);
    execute format($p$create policy %1$s_insert on public.%1$s for insert to authenticated
      with check (shop_id = public.my_shop_id() and public.shop_writable(shop_id))$p$, t);
    execute format($p$create policy %1$s_update on public.%1$s for update to authenticated
      using (shop_id = public.my_shop_id() and public.shop_writable(shop_id))
      with check (shop_id = public.my_shop_id() and public.shop_writable(shop_id))$p$, t);
    execute format($p$create policy %1$s_delete on public.%1$s for delete to authenticated
      using (shop_id = public.my_shop_id() and public.shop_writable(shop_id))$p$, t);
  end loop;

  -- Money records: READ-ONLY through the API (written only by the functions below)
  foreach t in array array['sales','sale_items','stock_movements','customer_payments'] loop
    execute format($p$create policy %1$s_read on public.%1$s for select to authenticated
      using (shop_id = public.my_shop_id() or public.is_platform_admin())$p$, t);
  end loop;
end $$;

drop policy if exists shops_select on public.shops;
create policy shops_select on public.shops for select to authenticated
  using (id = public.my_shop_id() or public.is_platform_admin());
drop policy if exists shops_update on public.shops;
create policy shops_update on public.shops for update to authenticated
  using (id = public.my_shop_id() or public.is_platform_admin())
  with check (id = public.my_shop_id() or public.is_platform_admin());
drop policy if exists shops_admin_insert on public.shops;
create policy shops_admin_insert on public.shops for insert to authenticated with check (public.is_platform_admin());
drop policy if exists shops_admin_delete on public.shops;
create policy shops_admin_delete on public.shops for delete to authenticated using (public.is_platform_admin());

drop policy if exists admins_self on public.platform_admins;
create policy admins_self on public.platform_admins for select to authenticated using (user_id = auth.uid());

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());

drop policy if exists rent_read on public.rent_payments;
create policy rent_read on public.rent_payments for select to authenticated
  using (shop_id = public.my_shop_id() or public.is_platform_admin());
drop policy if exists rent_admin_write on public.rent_payments;  -- rent is written only by admin_record_rent()

drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads for insert to anon, authenticated
  with check (char_length(name) between 2 and 120 and char_length(phone) between 9 and 20);
drop policy if exists leads_admin on public.leads;
create policy leads_admin on public.leads for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- ---------------------------------------------------------------- table permissions
revoke all on all tables in schema public from anon;
grant insert on public.leads to anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke insert, update, delete on public.sales, public.sale_items, public.stock_movements,
  public.customer_payments, public.rent_payments, public.platform_admins, public.profiles from authenticated;
alter default privileges in schema public revoke all on tables from anon;

-- ---------------------------------------------------------------- demo-request form
alter table public.leads drop constraint if exists leads_sizes;
alter table public.leads add constraint leads_sizes check (
  char_length(name) <= 120 and char_length(coalesce(business, '')) <= 120 and char_length(coalesce(area, '')) <= 80
  and char_length(coalesce(message, '')) <= 1000 and phone ~ '^[0-9+ ()-]{9,20}$') not valid;

create or replace function public.leads_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    if (select count(*) from public.leads where created_at > now() - interval '1 hour') >= 30 then
      raise exception 'Too many requests right now. Please call or WhatsApp us instead.';
    end if;
    new.status := 'new';
    new.created_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_leads_guard on public.leads;
create trigger trg_leads_guard before insert on public.leads for each row execute function public.leads_guard();

-- ---------------------------------------------------------------- business functions (lock-aware)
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
  -- Sales made before the lock (e.g. offline) are still accepted; sales after it are not.
  if v_created >= public.shop_lock_at(v_shop) then
    raise exception 'Rent unpaid: this TaadiPOS shop is locked. The sale will upload after rent is paid.';
  end if;
  if coalesce(p->>'payment_method', 'cash') not in ('cash', 'momo') then
    raise exception 'Only cash and MoMo sales are allowed';
  end if;

  insert into sales(id, shop_id, receipt_no, staff_id, staff_name, customer_id, subtotal, discount,
                    total, paid, change_given, payment_method, status, device_id, created_at)
  values (v_sale, v_shop, left(p->>'receipt_no', 40), nullif(p->>'staff_id','')::uuid, left(p->>'staff_name', 80),
          null, (p->>'subtotal')::numeric, coalesce((p->>'discount')::numeric,0),
          (p->>'total')::numeric, coalesce((p->>'paid')::numeric,0), coalesce((p->>'change_given')::numeric,0),
          coalesce(p->>'payment_method','cash'), 'completed', left(p->>'device_id', 80), v_created);

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_pid := nullif(v_item->>'product_id','')::uuid;
    v_qty := (v_item->>'qty')::numeric;
    if v_pid is not null and not exists (select 1 from products where id = v_pid and shop_id = v_shop) then
      v_pid := null;  -- never touch another shop's product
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

create or replace function public.void_sale(p_sale uuid, p_reason text, p_staff text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := public.my_shop_id(); r record; s record;
begin
  select * into s from sales where id = p_sale and shop_id = v_shop;
  if not found then raise exception 'Sale not found'; end if;
  if s.status = 'voided' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if not public.shop_writable(v_shop) then raise exception 'Rent unpaid: this TaadiPOS shop is locked.'; end if;
  update sales set status = 'voided', void_reason = left(p_reason, 300) where id = p_sale;
  for r in select * from sale_items where sale_id = p_sale and product_id is not null loop
    update products set stock = stock + r.qty, updated_at = now() where id = r.product_id and shop_id = v_shop;
    insert into stock_movements(shop_id, product_id, qty_change, reason, ref_id, staff_name, note)
    values (v_shop, r.product_id, r.qty, 'void', p_sale, left(p_staff, 80), left(p_reason, 300));
  end loop;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.adjust_stock(p_id uuid, p_product uuid, p_delta numeric, p_reason text,
                                               p_staff text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := public.my_shop_id();
begin
  if v_shop is null then raise exception 'No shop linked to this login'; end if;
  if exists (select 1 from stock_movements where id = p_id) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if not public.shop_writable(v_shop) then raise exception 'Rent unpaid: this TaadiPOS shop is locked.'; end if;
  if p_reason not in ('restock', 'adjust', 'opening') then raise exception 'Invalid stock reason'; end if;
  update products set stock = stock + p_delta, updated_at = now() where id = p_product and shop_id = v_shop;
  if not found then raise exception 'Product not found'; end if;
  insert into stock_movements(id, shop_id, product_id, qty_change, reason, staff_name, note)
  values (p_id, v_shop, p_product, p_delta, p_reason, left(p_staff, 80), left(p_note, 300));
  return jsonb_build_object('ok', true);
end $$;

-- Credit was removed from TaadiPOS: this old function now refuses.
create or replace function public.record_customer_payment(p_id uuid, p_customer uuid, p_amount numeric,
                                                          p_staff text, p_created timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Customer credit is not used in TaadiPOS';
end $$;

create or replace function public.admin_record_rent(p_shop uuid, p_amount numeric, p_months int,
                                                    p_received_by text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_start date; v_end date;
begin
  if not public.is_platform_admin() then raise exception 'Only the platform owner can record rent'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then raise exception 'Enter a valid amount'; end if;
  if p_months is null or p_months < 1 or p_months > 24 then raise exception 'Months must be between 1 and 24'; end if;
  select greatest(paid_until, current_date) into v_start from shops where id = p_shop;
  if v_start is null then raise exception 'Shop not found'; end if;
  v_end := (v_start + make_interval(months => p_months))::date;
  insert into rent_payments(shop_id, amount, months, period_start, period_end, received_by, note)
  values (p_shop, p_amount, p_months, v_start, v_end, left(p_received_by, 80), left(p_note, 300));
  update shops set paid_until = v_end, status = 'active' where id = p_shop;
  return jsonb_build_object('ok', true, 'paid_until', v_end);
end $$;

-- ---------------------------------------------------------------- admin sales reports
create or replace function public.admin_sales_overview(p_from timestamptz, p_to timestamptz)
returns table(shop_id uuid, sales_count bigint, revenue numeric, cash numeric, momo numeric,
              voided_count bigint, voided_total numeric, profit numeric, items_sold numeric,
              last_sale_at timestamptz, last_sync_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_platform_admin() then raise exception 'Only the platform owner can view sales'; end if;
  return query
  select sh.id,
         coalesce(a.cnt, 0)::bigint, coalesce(a.rev, 0)::numeric, coalesce(a.cash, 0)::numeric, coalesce(a.momo, 0)::numeric,
         coalesce(a.vcnt, 0)::bigint, coalesce(a.vtot, 0)::numeric,
         (coalesce(a.rev, 0) - coalesce(c.cost, 0))::numeric, coalesce(c.qty, 0)::numeric,
         l.last_sale, l.last_sync
  from public.shops sh
  left join lateral (
    select count(*) filter (where x.status = 'completed') cnt,
           sum(x.total) filter (where x.status = 'completed') rev,
           sum(x.total) filter (where x.status = 'completed' and x.payment_method = 'cash') cash,
           sum(x.total) filter (where x.status = 'completed' and x.payment_method = 'momo') momo,
           count(*) filter (where x.status = 'voided') vcnt,
           sum(x.total) filter (where x.status = 'voided') vtot
    from public.sales x where x.shop_id = sh.id and x.created_at >= p_from and x.created_at < p_to) a on true
  left join lateral (
    select sum(i.cost * i.qty) cost, sum(i.qty) qty
    from public.sale_items i join public.sales x on x.id = i.sale_id
    where i.shop_id = sh.id and x.status = 'completed' and x.created_at >= p_from and x.created_at < p_to) c on true
  left join lateral (
    select max(x.created_at) last_sale, max(x.synced_at) last_sync from public.sales x where x.shop_id = sh.id) l on true;
end $$;

create or replace function public.admin_shop_sales(p_shop uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_platform_admin() then raise exception 'Only the platform owner can view sales'; end if;
  with s as (select * from public.sales x where x.shop_id = p_shop and x.created_at >= p_from and x.created_at < p_to),
       ok as (select * from s where s.status = 'completed')
  select jsonb_build_object(
    'daily', coalesce((select jsonb_agg(d order by d.day) from (
        select (ok.created_at at time zone 'UTC')::date as day, count(*) as count, sum(ok.total) as revenue
        from ok group by 1) d), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(h order by h.hour) from (
        select extract(hour from ok.created_at at time zone 'UTC')::int as hour, count(*) as count, sum(ok.total) as revenue
        from ok group by 1) h), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(t) from (
        select i.name, sum(i.qty) as qty, sum(i.line_total) as revenue
        from public.sale_items i join ok on ok.id = i.sale_id
        group by i.name order by 3 desc limit 10) t), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(t) from (
        select coalesce(nullif(ok.staff_name, ''), '—') as staff_name, count(*) as count, sum(ok.total) as revenue
        from ok group by 1 order by 3 desc) t), '[]'::jsonb),
    'voids', coalesce((select jsonb_agg(v) from (
        select s.receipt_no, s.total, s.void_reason, s.staff_name, s.created_at
        from s where s.status = 'voided' order by s.created_at desc limit 20) v), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------- function permissions
revoke execute on all functions in schema public from public, anon;
alter default privileges in schema public revoke execute on functions from public, anon;
grant execute on function public.record_sale(jsonb) to authenticated;
grant execute on function public.void_sale(uuid, text, text) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, numeric, text, text, text) to authenticated;
grant execute on function public.record_customer_payment(uuid, uuid, numeric, text, timestamptz) to authenticated;
grant execute on function public.admin_record_rent(uuid, numeric, int, text, text) to authenticated;
grant execute on function public.admin_sales_overview(timestamptz, timestamptz) to authenticated;
grant execute on function public.admin_shop_sales(uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.my_shop_id() to authenticated;
grant execute on function public.shop_lock_at(uuid) to authenticated;
grant execute on function public.shop_writable(uuid) to authenticated;
grant execute on function public.server_now() to authenticated;
revoke execute on function public.touch_updated_at() from authenticated;
revoke execute on function public.protect_shop_billing() from authenticated;
revoke execute on function public.leads_guard() from authenticated;
