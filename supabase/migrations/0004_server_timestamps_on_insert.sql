-- Use the SERVER clock for updated_at on insert too (not the device clock), so phones/laptops with
-- different clocks never miss each other's products, staff or categories when syncing.
do $$ declare t text; begin
  foreach t in array array['staff','categories','products','customers','shops'] loop
    execute format('drop trigger if exists trg_touch_%1$s on public.%1$s', t);
    execute format('create trigger trg_touch_%1$s before insert or update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
