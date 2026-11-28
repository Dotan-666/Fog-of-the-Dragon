-- =============================================================================
-- Plans for everyone through the demo checkout (Fog of the Dragon). Owner decisions of 2026-11-28:
--   * Everyone can buy the Adventurer and Dungeon Master tiers through the simulated demo checkout (no real payment
--     provider is set up yet; the checkout says it is a demo). A real paid plan is never replaced by a demo one.
--   * Tiers are matched by price to the plan ids the database already uses:
--       Adventurer      ($3.99 / $39.99)  = 'dungeon-master'          (Foggie: dashboard Foggy)
--       Dungeon Master  ($5.99 / $59.99)  = 'fogger-of-the-dragons'   (Foggie+: campaign Foggy, Listen, campaign book)
--     Product keys are the website's (and the Lemon Squeezy functions'): plan_adventurer_monthly | _yearly,
--     plan_dm_monthly | _yearly. The old plan_fogger_* keys still work as the Dungeon Master tier.
--   * Plans bought through the demo checkout get lower daily Foggy limits (they cost real Gemini credit). foggy_access()
--     now says whether the plan is a demo plan; the Edge Functions pick the limits.
-- =============================================================================

-- Product key → plan id in account_plans (null = not a plan).
create or replace function private.plan_for_product(p_product text)
returns text language sql immutable set search_path = ''
as $$
  select case
    when p_product in ('plan_adventurer_monthly', 'plan_adventurer_yearly') then 'dungeon-master'
    when p_product in ('plan_dm_monthly', 'plan_dm_yearly', 'plan_fogger_monthly', 'plan_fogger_yearly') then 'fogger-of-the-dragons'
    else null end;
$$;
create or replace function private.plan_title(p_product text)
returns text language sql immutable set search_path = ''
as $$
  select case private.plan_for_product(p_product) when 'dungeon-master' then 'Adventurer' when 'fogger-of-the-dragons' then 'Dungeon Master' else 'Plan' end
    || case when p_product like '%yearly' then ' (yearly)' else ' (monthly)' end;
$$;
-- Prices of the pricing page; the server never trusts browser prices.
create or replace function private.plan_price(p_product text)
returns integer language sql immutable set search_path = ''
as $$
  select case p_product
    when 'plan_adventurer_monthly' then 399 when 'plan_adventurer_yearly' then 3999
    when 'plan_dm_monthly' then 599 when 'plan_dm_yearly' then 5999
    when 'plan_fogger_monthly' then 599 when 'plan_fogger_yearly' then 5999
    else null end;
$$;
revoke all on function private.plan_for_product(text), private.plan_title(text) from public, anon, authenticated;

-- Same as 20261117120000_marketplace.sql, except the plan branch: any signed-in user may buy a plan while demo payments
-- are on (it used to be test owners only), and the plan names follow the tiers above.
create or replace function public.create_order(p_items jsonb, p_customer jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  it jsonb;
  oid uuid;
  ref text;
  fee integer := (select fee_bps from public.marketplace_settings where id);
  sub integer := 0;
  phys boolean := false;
  q integer;
  t text;
  l public.marketplace_listings%rowtype;
  p public.marketplace_store_products%rowtype;
  c public.campaigns%rowtype;
  price integer;
  seen text[] := '{}';
begin
  if me is null then raise exception 'Sign in to check out.' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 30 then
    raise exception 'Your cart is empty.' using errcode = '22023';
  end if;
  ref := 'FOD-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
  insert into public.marketplace_orders (buyer_id, reference, subtotal_cents, total_cents, customer)
  values (me, ref, 0, 0, coalesce(p_customer, '{}'::jsonb) - 'card' - 'cardNumber' - 'cvc') returning id into oid;
  for it in select * from jsonb_array_elements(p_items) loop
    t := it ->> 'type';
    q := greatest(1, least(10, coalesce((it ->> 'quantity')::integer, 1)));
    if (t || ':' || coalesce(it ->> 'ref', '')) = any (seen) then raise exception 'An item is in the cart twice.' using errcode = '22023'; end if;
    seen := seen || (t || ':' || coalesce(it ->> 'ref', ''));
    if t = 'listing' then
      select * into l from public.marketplace_listings where id = (it ->> 'ref')::uuid and status = 'published';
      if not found then raise exception 'A listing in your cart is no longer available.' using errcode = 'P0001'; end if;
      if l.price_cents = 0 then raise exception '“%” is free: get it from its page instead.', l.title using errcode = 'P0001'; end if;
      if l.creator_id = me then raise exception 'You can’t buy your own listing.' using errcode = 'P0001'; end if;
      if exists (select 1 from public.marketplace_library b where b.user_id = me and b.listing_id = l.id) then
        raise exception 'You already have “%”.', l.title using errcode = 'P0001';
      end if;
      insert into public.marketplace_order_items (order_id, item_type, ref, title, unit_cents, quantity, creator_id, fee_cents, creator_cents)
      values (oid, 'listing', l.id::text, l.title, l.price_cents, 1, l.creator_id, (l.price_cents * fee + 5000) / 10000, l.price_cents - (l.price_cents * fee + 5000) / 10000);
      sub := sub + l.price_cents;
    elsif t = 'store' then
      select * into p from public.marketplace_store_products where sku = it ->> 'ref' and active;
      if not found then raise exception 'A product in your cart is no longer available.' using errcode = 'P0001'; end if;
      insert into public.marketplace_order_items (order_id, item_type, ref, title, unit_cents, quantity, options)
      values (oid, 'store', p.sku, p.name, p.price_cents, q, coalesce(it -> 'options', '{}'::jsonb));
      sub := sub + p.price_cents * q;
      phys := true;
    elsif t = 'plan' then
      price := private.plan_price(it ->> 'ref');
      if price is null or private.plan_for_product(it ->> 'ref') is null then raise exception 'Unknown plan.' using errcode = '22023'; end if;
      if not private.flag('demo_payments') then
        raise exception 'Plans can’t be bought here yet.' using errcode = '42501';
      end if;
      if exists (select 1 from public.account_plans a where a.user_id = me and coalesce(a.provider, '') <> 'demo') then
        raise exception 'You have a real plan; a demo purchase won’t replace it.' using errcode = 'P0001';
      end if;
      insert into public.marketplace_order_items (order_id, item_type, ref, title, unit_cents, quantity)
      values (oid, 'plan', it ->> 'ref', private.plan_title(it ->> 'ref'), price, 1);
      sub := sub + price;
    elsif t = 'campaign_book' then
      select * into c from public.campaigns where id = (it ->> 'ref')::uuid;
      if not found or not exists (select 1 from public.campaign_members m where m.campaign_id = c.id and m.user_id = me and m.status = 'active') then
        raise exception 'Only members of a campaign can buy its book.' using errcode = '42501';
      end if;
      if exists (select 1 from public.campaign_entitlements e where e.campaign_id = c.id and e.product = 'campaign_book_digital' and e.status = 'paid')
         or private.user_plan(c.owner_id) = 'fogger-of-the-dragons' then
        raise exception 'This campaign’s book is already unlocked.' using errcode = 'P0001';
      end if;
      if private.user_plan(c.owner_id) not in ('dungeon-master', 'fogger-of-the-dragons') then
        raise exception 'The campaign book needs the Logbook (the DM’s plan must include it).' using errcode = 'P0001';
      end if;
      insert into public.marketplace_order_items (order_id, item_type, ref, title, unit_cents, quantity)
      values (oid, 'campaign_book', c.id::text, 'Campaign Book (digital): ' || c.name, 499, 1);
      sub := sub + 499;
    else
      raise exception 'Unknown item in the cart.' using errcode = '22023';
    end if;
  end loop;
  update public.marketplace_orders set subtotal_cents = sub, total_cents = sub, has_physical = phys where id = oid;
  return jsonb_build_object('id', oid, 'reference', ref, 'total', sub, 'currency', 'usd');
end;
$$;

-- Same as before, except plans use private.plan_for_product (Adventurer = dungeon-master, Dungeon Master = fogger).
create or replace function private.fulfil_order(p_order uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  o public.marketplace_orders%rowtype;
  it public.marketplace_order_items%rowtype;
begin
  select * into o from public.marketplace_orders where id = p_order;
  for it in select * from public.marketplace_order_items where order_id = p_order loop
    if it.item_type = 'listing' then
      insert into public.marketplace_library (user_id, listing_id, source, order_id) values (o.buyer_id, it.ref::uuid, 'purchase', o.id) on conflict do nothing;
      if found then update public.marketplace_listings set downloads = downloads + 1 where id = it.ref::uuid; end if;
    elsif it.item_type = 'plan' then
      perform private.set_account_plan(o.buyer_id, coalesce(private.plan_for_product(it.ref), 'fogger-of-the-dragons'), 'active',
        now() + case when it.ref like '%yearly' then interval '1 year' else interval '1 month' end, o.provider, o.reference);
    elsif it.item_type = 'campaign_book' then
      perform private.unlock_campaign_book(it.ref::uuid, o.buyer_id, o.provider, o.reference, it.unit_cents, o.currency);
    end if;
  end loop;
  if o.has_physical then
    update public.marketplace_orders set fulfilment = case when o.provider = 'demo' then 'not_fulfilled_demo' else 'pending' end where id = p_order;
  end if;
end;
$$;
revoke all on function private.fulfil_order(uuid) from public, anon, authenticated;

-- Foggy access (same as 20261116120000_foggy.sql) plus `demo`: true when the plan came from the demo checkout, so the
-- Edge Functions use lower daily limits. public.foggy_access() wraps this function and is unchanged.
create or replace function private.foggy_access(uid uuid, p_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  plan text := private.user_plan(uid);
  tier text := case plan when 'dungeon-master' then 'foggie' when 'fogger-of-the-dragons' then 'foggie_plus' else null end;
  on_flag boolean := coalesce((select f.enabled from public.app_flags f where f.key = 'foggy'), false);
  campaign_ok boolean := false;
  is_demo boolean := coalesce((select a.provider = 'demo' from public.account_plans a where a.user_id = uid), false);
begin
  if p_campaign is not null then
    campaign_ok := plan = 'fogger-of-the-dragons'
      and exists (select 1 from public.campaigns c where c.id = p_campaign and c.owner_id = uid and c.status = 'active');
  end if;
  return jsonb_build_object(
    'plan', plan,
    'tier', tier,
    'demo', is_demo,
    'enabled', on_flag,
    'dashboard', tier is not null,
    'campaign', campaign_ok,
    -- What the Edge Function checks before it may generate anything.
    'canGenerate', on_flag and tier is not null and (p_campaign is null or campaign_ok)
  );
end;
$$;
revoke all on function private.foggy_access(uuid, uuid) from public, anon, authenticated;
