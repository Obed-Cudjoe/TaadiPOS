-- =====================================================================
-- TaadiPOS 0005: shop owners control their own password; privacy choice
--  * Temporary passwords: when the platform admin creates a shop or resets its password, the login is
--    flagged "must change password". The flag only clears once the password REALLY differs from the
--    temporary one (we compare the stored bcrypt hash, never the password itself).
--  * shops.share_details: the owner decides whether TaadiPOS support may see detailed sales
--    (top products, staff, voids). Daily totals stay visible (needed to run the service).
-- =====================================================================

alter table public.profiles add column if not exists must_change_password boolean not null default false;
alter table public.shops    add column if not exists share_details boolean not null default true;

-- Hash of the temporary password, kept away from every API role.
create table if not exists public.temp_passwords (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  pw_hash    text not null,
  created_at timestamptz not null default now()
);
alter table public.temp_passwords enable row level security;
revoke all on public.temp_passwords from public, anon, authenticated;

-- Called by the Worker (service role only) right after it sets a temporary password.
create or replace function public.mark_temp_password(p_user uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  insert into public.temp_passwords(user_id, pw_hash)
  select id, encrypted_password from auth.users where id = p_user
  on conflict (user_id) do update set pw_hash = excluded.pw_hash, created_at = now();
  update public.profiles set must_change_password = true where user_id = p_user;
end $$;

-- Called by the shop app after the owner picks a new password. Returns true when the flag is cleared.
create or replace function public.password_changed() returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare v_now text; v_temp text;
begin
  select encrypted_password into v_now from auth.users where id = auth.uid();
  select pw_hash into v_temp from public.temp_passwords where user_id = auth.uid();
  if v_temp is not null and v_temp = v_now then
    return false;  -- still the temporary password
  end if;
  delete from public.temp_passwords where user_id = auth.uid();
  update public.profiles set must_change_password = false where user_id = auth.uid();
  return true;
end $$;

-- The flagged state for the signed-in login (used by the app on sign-in and each sync).
create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('must_change_password', coalesce(p.must_change_password, false), 'shop_id', p.shop_id)
  from public.profiles p where p.user_id = auth.uid();
$$;

-- Detailed admin report respects the owner's privacy choice.
create or replace function public.admin_shop_sales(p_shop uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; v_share boolean;
begin
  if not public.is_platform_admin() then raise exception 'Only the platform owner can view sales'; end if;
  select share_details into v_share from public.shops where id = p_shop;
  with s as (select * from public.sales x where x.shop_id = p_shop and x.created_at >= p_from and x.created_at < p_to),
       ok as (select * from s where s.status = 'completed')
  select jsonb_build_object(
    'details_hidden', not coalesce(v_share, true),
    'daily', coalesce((select jsonb_agg(d order by d.day) from (
        select (ok.created_at at time zone 'UTC')::date as day, count(*) as count, sum(ok.total) as revenue
        from ok group by 1) d), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(h order by h.hour) from (
        select extract(hour from ok.created_at at time zone 'UTC')::int as hour, count(*) as count, sum(ok.total) as revenue
        from ok group by 1) h), '[]'::jsonb),
    'top_products', case when coalesce(v_share, true) then coalesce((select jsonb_agg(t) from (
        select i.name, sum(i.qty) as qty, sum(i.line_total) as revenue
        from public.sale_items i join ok on ok.id = i.sale_id
        group by i.name order by 3 desc limit 10) t), '[]'::jsonb) else '[]'::jsonb end,
    'staff', case when coalesce(v_share, true) then coalesce((select jsonb_agg(t) from (
        select coalesce(nullif(ok.staff_name, ''), '—') as staff_name, count(*) as count, sum(ok.total) as revenue
        from ok group by 1 order by 3 desc) t), '[]'::jsonb) else '[]'::jsonb end,
    'voids', case when coalesce(v_share, true) then coalesce((select jsonb_agg(v) from (
        select s.receipt_no, s.total, s.void_reason, s.staff_name, s.created_at
        from s where s.status = 'voided' order by s.created_at desc limit 20) v), '[]'::jsonb) else '[]'::jsonb end
  ) into r;
  return r;
end $$;

-- The admin can see who has / hasn't picked their own password yet.
create or replace function public.admin_login_status() returns table(shop_id uuid, email text, must_change_password boolean, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_platform_admin() then raise exception 'Only the platform owner'; end if;
  return query select p.shop_id, u.email::text, p.must_change_password, u.last_sign_in_at
    from public.profiles p join auth.users u on u.id = p.user_id;
end $$;

revoke execute on function public.mark_temp_password(uuid) from public, anon, authenticated;
grant  execute on function public.mark_temp_password(uuid) to service_role;
revoke execute on function public.password_changed(), public.my_account(), public.admin_login_status() from public, anon;
grant  execute on function public.password_changed(), public.my_account(), public.admin_login_status() to authenticated;
revoke execute on function public.admin_shop_sales(uuid, timestamptz, timestamptz) from public, anon;
grant  execute on function public.admin_shop_sales(uuid, timestamptz, timestamptz) to authenticated;

-- Only the SHOP can change its privacy choice; the platform admin can't switch it back on.
create or replace function public.protect_share_details() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.share_details is distinct from old.share_details
     and (public.my_shop_id() is distinct from old.id) then
    new.share_details := old.share_details;
  end if;
  return new;
end $$;
revoke execute on function public.protect_share_details() from public, anon, authenticated;
drop trigger if exists trg_protect_share_details on public.shops;
create trigger trg_protect_share_details before update on public.shops
  for each row execute function public.protect_share_details();
