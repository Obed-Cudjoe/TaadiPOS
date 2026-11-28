-- TaadiPOS shops do not sell on credit: only cash and MoMo are allowed.
-- (The customers / customer_payments tables are kept but unused by the app.)
alter table public.sales drop constraint if exists sales_payment_method_check;
alter table public.sales add constraint sales_payment_method_check
  check (payment_method in ('cash', 'momo'));
