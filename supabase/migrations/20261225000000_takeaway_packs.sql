-- Takeaway packs: customers build a plate from portions (2 jollof, 1 fried rice,
-- 3 beef...) and each pack carries the restaurant's takeaway fee.
--
-- vendors.pack_enabled      restaurant uses packs (turned on in vendor Settings)
-- vendors.pack_fee          naira charged per pack, kept in full by the vendor
-- vendors.pack_max_portions optional container limit (null = no limit)
-- products.needs_pack       false for things that need no container (bottled drinks)
-- orders.packaging_fee      total pack fees on the order (included in subtotal,
--                           excluded from commission)
-- orders.packs              [{ "number": 1, "fee": 300 }, ...]; each entry in
--                           orders.items carries "pack": <number> when it is in a pack

alter table public.vendors
  add column if not exists pack_enabled boolean not null default false,
  add column if not exists pack_fee numeric not null default 0,
  add column if not exists pack_max_portions integer;

alter table public.vendors
  drop constraint if exists vendors_pack_fee_check,
  add constraint vendors_pack_fee_check check (pack_fee >= 0 and pack_fee <= 10000),
  drop constraint if exists vendors_pack_max_portions_check,
  add constraint vendors_pack_max_portions_check check (pack_max_portions is null or pack_max_portions between 1 and 50);

alter table public.products
  add column if not exists needs_pack boolean not null default true;

alter table public.orders
  add column if not exists packaging_fee numeric not null default 0,
  add column if not exists packs jsonb not null default '[]'::jsonb;

alter table public.orders
  drop constraint if exists orders_packaging_fee_check,
  add constraint orders_packaging_fee_check check (packaging_fee >= 0 and packaging_fee <= subtotal);

-- Pack fees are fixed once the order exists.
create or replace function public.guard_order_packs()
returns trigger
language plpgsql
as $$
begin
  if public.bypass_guards() then
    return new;
  end if;
  if new.packaging_fee is distinct from old.packaging_fee or new.packs is distinct from old.packs then
    raise exception 'Not allowed to change: packaging_fee, packs' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_order_packs on public.orders;
create trigger guard_order_packs
  before update on public.orders
  for each row execute function public.guard_order_packs();
