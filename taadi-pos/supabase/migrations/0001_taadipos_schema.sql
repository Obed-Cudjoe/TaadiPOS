-- =====================================================================
--  TaadiPOS — Supabase schema (multi-shop / rental model)
--  Run this whole file once in Supabase Dashboard > SQL Editor.
--
--  Design:
--   * Every shop you rent the POS to is one row in `shops` (a "tenant").
--   * Every table carries shop_id and Row Level Security (RLS) makes sure a
--     shop can only ever see its own data.
--   * You (the platform owner) are listed in `platform_admins` and can see
--     and manage all shops, record cash rent payments and lock shops.
--   * Sales are written through the `record_sale` function so stock is
--     decreased atomically and offline sales can be re-sent safely
--     (same sale id twice = ignored, never double counted).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Core tables
-- ---------------------------------------------------------------------
create table if not exists public.shops (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  code           text not null unique,                 -- short shop code e.g. "MKC01"
  owner_name     text,
  phone          text,
  address        text,
  area           text default 'Takoradi',              -- Market Circle, Anaji, Effia, Kwesimintsim...
  receipt_header text,
  receipt_footer text default 'Thank you for buying! Come again.',
  receipt_width  int  not null default 58 check (receipt_width in (58, 80)),
  plan           text not null default 'standard' check (plan in ('starter','standard','supermarket')),
  monthly_fee    numeric(12,2) not null default 200,
  paid_until     date not null default (current_date + 14),   -- 14-day free trial
  grace_days     int  not null default 3,
  status         text not null default 'active' check (status in ('active','suspended')),
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- One login (email + password) per shop device/owner. Staff use PINs on top.
create table if not exists public.profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  shop_id    uuid not null references public.shops(id) on delete cascade,
  full_name  text,
  created_at timestamptz not null default now()
);

create table if not exists public.staff (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null references public.shops(id) on delete cascade,
  name       text not null,
  role       text not null default 'cashier' check (role in ('owner','manager','cashier')),
  pin_hash   text not null,                              -- sha256(shop_id || ':' || pin)
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null references public.shops(id) on delete cascade,
  name       text not null,
  color      text not null default '#14B8A6',
  sort       int  not null default 0,
  deleted    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  name        text not null,
  barcode     text,
  price       numeric(12,2) not null default 0 check (price >= 0),
  cost        numeric(12,2) not null default 0 check (cost >= 0),
  stock       numeric(12,3) not null default 0,         -- changed ONLY by record_sale / adjust_stock
  low_stock   numeric(12,3) not null default 5,
  unit        text not null default 'pc',
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists products_shop_barcode_uq
  on public.products(shop_id, barcode) where barcode is not null and barcode <> '';

create table if not exists public.customers (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null references public.shops(id) on delete cascade,
  name       text not null,
  phone      text,
  balance    numeric(12,2) not null default 0,          -- amount the customer owes ("book")
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sales (
  id             uuid primary key,                       -- generated on the device (offline safe)
  shop_id        uuid not null references public.shops(id) on delete cascade,
  receipt_no     text not null,
  staff_id       uuid references public.staff(id) on delete set null,
  staff_name     text,
  customer_id    uuid references public.customers(id) on delete set null,
  subtotal       numeric(12,2) not null,
  discount       numeric(12,2) not null default 0,
  total          numeric(12,2) not null,
  paid           numeric(12,2) not null default 0,
  change_given   numeric(12,2) not null default 0,
  payment_method text not null default 'cash' check (payment_method in ('cash','momo','credit')),
  status         text not null default 'completed' check (status in ('completed','voided')),
  void_reason    text,
  device_id      text,
  created_at     timestamptz not null,
  synced_at      timestamptz not null default now()
);
create index if not exists sales_shop_created_idx on public.sales(shop_id, created_at desc);

create table if not exists public.sale_items (
  id          uuid primary key default gen_random_uuid(),
  sale_id     uuid not null references public.sales(id) on delete cascade,
  shop_id     uuid not null references public.shops(id) on delete cascade,
  product_id  uuid references public.products(id) on delete set null,
  name        text not null,
  qty         numeric(12,3) not null,
  price       numeric(12,2) not null,
  cost        numeric(12,2) not null default 0,
  line_total  numeric(12,2) not null
);
create index if not exists sale_items_sale_idx on public.sale_items(sale_id);

create table if not exists public.stock_movements (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  qty_change  numeric(12,3) not null,
  reason      text not null check (reason in ('sale','restock','adjust','void','opening')),
  ref_id      uuid,
  staff_name  text,
  note        text,
  created_at  timestamptz not null default now()
);

create table if not exists public.customer_payments (
  id          uuid primary key,
  shop_id     uuid not null references public.shops(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  amount      numeric(12,2) not null check (amount > 0),
  staff_name  text,
  created_at  timestamptz not null default now()
);

-- Cash rent you collect from each shop every month.
create table if not exists public.rent_payments (
  id           uuid primary key default gen_random_uuid(),
  shop_id      uuid not null references public.shops(id) on delete cascade,
  amount       numeric(12,2) not null check (amount > 0),
  months       int not null default 1 check (months between 1 and 24),
  period_start date not null,
  period_end   date not null,
  received_by  text,
  note         text,
  created_at   timestamptz not null default now()
);

-- "Book a free demo" form on the public website.
create table if not exists public.leads (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  phone      text not null,
  business   text,
  area       text,
  message    text,
  status     text not null default 'new' check (status in ('new','contacted','won','lost')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['shops','staff','categories','products','customers'] loop
    execute format('drop trigger if exists trg_touch_%1$s on public.%1$s', t);
    execute format('create trigger trg_touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

create or replace function public.my_shop_id() returns uuid
language sql stable security definer set search_path = public as $$
  select shop_id from public.profiles where user_id = auth.uid();
$$;

-- Shop owners may edit their receipt details but NEVER their rent fields.
create or replace function public.protect_shop_billing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    new.paid_until  := old.paid_until;
    new.status      := old.status;
    new.monthly_fee := old.monthly_fee;
    new.plan        := old.plan;
    new.grace_days  := old.grace_days;
    new.code        := old.code;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_shop_billing on public.shops;
create trigger trg_protect_shop_billing before update on public.shops
  for each row execute function public.protect_shop_billing();

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.shops             enable row level security;
alter table public.platform_admins   enable row level security;
alter table public.profiles          enable row level security;
alter table public.staff             enable row level security;
alter table public.categories        enable row level security;
alter table public.products          enable row level security;
alter table public.customers         enable row level security;
alter table public.sales             enable row level security;
alter table public.sale_items        enable row level security;
alter table public.stock_movements   enable row level security;
alter table public.customer_payments enable row level security;
alter table public.rent_payments     enable row level security;
alter table public.leads             enable row level security;

drop policy if exists shops_select on public.shops;
create policy shops_select on public.shops for select
  using (id = public.my_shop_id() or public.is_platform_admin());
drop policy if exists shops_update on public.shops;
create policy shops_update on public.shops for update
  using (id = public.my_shop_id() or public.is_platform_admin());
drop policy if exists shops_admin_insert on public.shops;
create policy shops_admin_insert on public.shops for insert with check (public.is_platform_admin());
drop policy if exists shops_admin_delete on public.shops;
create policy shops_admin_delete on public.shops for delete using (public.is_platform_admin());

drop policy if exists admins_self on public.platform_admins;
create policy admins_self on public.platform_admins for select using (user_id = auth.uid());

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for select
  using (user_id = auth.uid() or public.is_platform_admin());

-- Same tenant policy for every shop-owned table
do $$ declare t text; begin
  foreach t in array array['staff','categories','products','customers','sales','sale_items','stock_movements','customer_payments'] loop
    execute format('drop policy if exists %1$s_tenant on public.%1$s', t);
    execute format($p$create policy %1$s_tenant on public.%1$s for all
      using (shop_id = public.my_shop_id() or public.is_platform_admin())
      with check (shop_id = public.my_shop_id() or public.is_platform_admin())$p$, t);
  end loop;
end $$;

-- Shops can read their own rent history; only you can write it.
drop policy if exists rent_read on public.rent_payments;
create policy rent_read on public.rent_payments for select
  using (shop_id = public.my_shop_id() or public.is_platform_admin());
drop policy if exists rent_admin_write on public.rent_payments;
create policy rent_admin_write on public.rent_payments for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Anyone can submit the demo form; only you can read leads.
drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads for insert to anon, authenticated
  with check (char_length(name) between 2 and 120 and char_length(phone) between 9 and 20);
drop policy if exists leads_admin on public.leads;
create policy leads_admin on public.leads for all
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- ---------------------------------------------------------------------
-- Business functions (called from the app with supabase.rpc)
-- ---------------------------------------------------------------------

-- Record one sale. Idempotent: re-sending the same sale id does nothing.
create or replace function public.record_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_shop uuid := public.my_shop_id();
  v_sale uuid := (p->>'id')::uuid;
  v_item jsonb;
  v_pid  uuid;
  v_qty  numeric;
begin
  if v_shop is null then raise exception 'No shop linked to this login'; end if;
  if exists (select 1 from sales where id = v_sale) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  insert into sales(id, shop_id, receipt_no, staff_id, staff_name, customer_id, subtotal, discount,
                    total, paid, change_given, payment_method, status, device_id, created_at)
  values (v_sale, v_shop, p->>'receipt_no', nullif(p->>'staff_id','')::uuid, p->>'staff_name',
          nullif(p->>'customer_id','')::uuid, (p->>'subtotal')::numeric, coalesce((p->>'discount')::numeric,0),
          (p->>'total')::numeric, coalesce((p->>'paid')::numeric,0), coalesce((p->>'change_given')::numeric,0),
          coalesce(p->>'payment_method','cash'), 'completed', p->>'device_id',
          coalesce((p->>'created_at')::timestamptz, now()));

  for v_item in select * from jsonb_array_elements(p->'items') loop
    v_pid := nullif(v_item->>'product_id','')::uuid;
    v_qty := (v_item->>'qty')::numeric;
    insert into sale_items(sale_id, shop_id, product_id, name, qty, price, cost, line_total)
    values (v_sale, v_shop, v_pid, v_item->>'name', v_qty, (v_item->>'price')::numeric,
            coalesce((v_item->>'cost')::numeric,0), (v_item->>'line_total')::numeric);
    if v_pid is not null then
      update products set stock = stock - v_qty, updated_at = now() where id = v_pid and shop_id = v_shop;
      insert into stock_movements(shop_id, product_id, qty_change, reason, ref_id, staff_name)
      values (v_shop, v_pid, -v_qty, 'sale', v_sale, p->>'staff_name');
    end if;
  end loop;

  if p->>'payment_method' = 'credit' and nullif(p->>'customer_id','') is not null then
    update customers set balance = balance + ((p->>'total')::numeric - coalesce((p->>'paid')::numeric,0))
    where id = (p->>'customer_id')::uuid and shop_id = v_shop;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Void a sale and put the items back on the shelf.
create or replace function public.void_sale(p_sale uuid, p_reason text, p_staff text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := public.my_shop_id(); r record; s record;
begin
  select * into s from sales where id = p_sale and shop_id = v_shop;
  if not found then raise exception 'Sale not found'; end if;
  if s.status = 'voided' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  update sales set status = 'voided', void_reason = p_reason where id = p_sale;
  for r in select * from sale_items where sale_id = p_sale and product_id is not null loop
    update products set stock = stock + r.qty, updated_at = now() where id = r.product_id;
    insert into stock_movements(shop_id, product_id, qty_change, reason, ref_id, staff_name, note)
    values (v_shop, r.product_id, r.qty, 'void', p_sale, p_staff, p_reason);
  end loop;
  if s.payment_method = 'credit' and s.customer_id is not null then
    update customers set balance = balance - (s.total - s.paid) where id = s.customer_id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Restock / correct stock with a +/- delta (never overwrites concurrent sales).
create or replace function public.adjust_stock(p_id uuid, p_product uuid, p_delta numeric, p_reason text,
                                               p_staff text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := public.my_shop_id();
begin
  if exists (select 1 from stock_movements where id = p_id) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  update products set stock = stock + p_delta, updated_at = now() where id = p_product and shop_id = v_shop;
  if not found then raise exception 'Product not found'; end if;
  insert into stock_movements(id, shop_id, product_id, qty_change, reason, staff_name, note)
  values (p_id, v_shop, p_product, p_delta, p_reason, p_staff, p_note);
  return jsonb_build_object('ok', true);
end $$;

-- Customer pays part of their debt.
create or replace function public.record_customer_payment(p_id uuid, p_customer uuid, p_amount numeric,
                                                          p_staff text, p_created timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := public.my_shop_id();
begin
  if exists (select 1 from customer_payments where id = p_id) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  insert into customer_payments(id, shop_id, customer_id, amount, staff_name, created_at)
  values (p_id, v_shop, p_customer, p_amount, p_staff, coalesce(p_created, now()));
  update customers set balance = balance - p_amount where id = p_customer and shop_id = v_shop;
  return jsonb_build_object('ok', true);
end $$;

-- ADMIN: record cash rent received and push paid_until forward.
create or replace function public.admin_record_rent(p_shop uuid, p_amount numeric, p_months int,
                                                    p_received_by text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_start date; v_end date;
begin
  if not public.is_platform_admin() then raise exception 'Only the platform owner can record rent'; end if;
  select greatest(paid_until, current_date) into v_start from shops where id = p_shop;
  if v_start is null then raise exception 'Shop not found'; end if;
  v_end := (v_start + make_interval(months => p_months))::date;
  insert into rent_payments(shop_id, amount, months, period_start, period_end, received_by, note)
  values (p_shop, p_amount, p_months, v_start, v_end, p_received_by, p_note);
  update shops set paid_until = v_end, status = 'active' where id = p_shop;
  return jsonb_build_object('ok', true, 'paid_until', v_end);
end $$;

grant execute on function public.record_sale(jsonb) to authenticated;
grant execute on function public.void_sale(uuid, text, text) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, numeric, text, text, text) to authenticated;
grant execute on function public.record_customer_payment(uuid, uuid, numeric, text, timestamptz) to authenticated;
grant execute on function public.admin_record_rent(uuid, numeric, int, text, text) to authenticated;
