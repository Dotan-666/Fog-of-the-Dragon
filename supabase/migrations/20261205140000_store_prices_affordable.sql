-- Store: more affordable prices (owner, 2026-12-05: "make the prices at the shop more affordable"; the catalog items are
-- placeholders until real products are added, so they are simply priced lower).
--
-- Every Store product drops by about 45%, rounded up to the next .99, and never below $6.99. Examples: 49.99 → 27.99,
-- 39.99 → 21.99, 29.99 → 16.99, 12.99 → 7.99, 69.99 → 38.99. create_order reads price_cents on the server, so the cart
-- and checkout follow without any other change.
--
-- Data only: one UPDATE on public.marketplace_store_products. No schema, policy or function changes. Running it again
-- would lower the prices again, so it is guarded by a marker row in private.applied_data_changes.

create table if not exists private.applied_data_changes (
  id         text primary key,
  applied_at timestamptz not null default now()
);
revoke all on private.applied_data_changes from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from private.applied_data_changes where id = 'store_prices_affordable_20261205') then
    update public.marketplace_store_products
       set price_cents = greatest(699, (ceil(price_cents * 0.55 / 100.0) * 100)::int - 1)
     where price_cents > 699;
    insert into private.applied_data_changes (id) values ('store_prices_affordable_20261205');
  end if;
end
$$;
