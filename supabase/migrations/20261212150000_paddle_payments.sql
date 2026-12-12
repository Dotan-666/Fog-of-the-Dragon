-- =============================================================================
-- Fog of the Dragon — Paddle payments and the campaign-wide book (launch readiness, stage 5; owner decisions 2026-12-11)
--
-- Paddle replaces Lemon Squeezy, which was never switched on. As before, the provider reports through a signed webhook
-- (Edge Function payments-webhook), and only the service role may record what it says. A browser can't grant a plan or a
-- book, and it can't choose who a payment is for.
--
--   1. payment_events     one row per Paddle event (event_id). A repeated delivery or a replayed request is answered
--                         "duplicate" and changes nothing. Failed events can be retried; an event being handled right now
--                         is "busy" (the webhook asks Paddle to retry later).
--   2. payment_checkouts  every checkout the server opened: transaction id + a random reference that travels in Paddle's
--                         custom_data → whose purchase it is. A checkout opened in a browser with made-up custom data
--                         matches no row and grants nothing.
--   3. apply_paddle_subscription / apply_paddle_book / apply_paddle_adjustment   service role only.
--      Out-of-order events: an older event never overwrites a newer one. Refunds (approved, full) and chargebacks
--      revoke the plan or the book. A revoked subscription is never re-activated by a later event.
--   4. The campaign book is ONE purchase per campaign for the whole group: reading and the DM's editing, for good (sound
--      while reading and sharing are planned, not built yet). Price by the owner's plan: Free $24.99, Adventurer $19.99, DM $14.99,
--      Guildmaster included. A campaign archived while its owner has Guildmaster keeps its book forever (a zero-price
--      entitlement, provider 'plan'); other campaigns' books are included only while the owner is on Guildmaster.
--      The per-person copies (campaign_book_copies, $9.99 / $34.99) are no longer sold. Copies already bought keep working.
--   5. create_order (the demo checkout) sells the campaign-wide book at the same price. Everything else in it is unchanged.
--
-- Additive: no table, column or row is dropped. Functions are replaced in place; running the file twice is safe.
-- Prices in Paddle are the source of truth for what is charged; the cents here are for display and the demo checkout.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Events (idempotency and replay protection)
-- -----------------------------------------------------------------------------
create table if not exists public.payment_events (
  event_id     text primary key check (char_length(event_id) between 4 and 100),
  provider     text not null default 'paddle',
  event_type   text not null check (char_length(event_type) <= 100),
  occurred_at  timestamptz,
  status       text not null default 'received' check (status in ('received', 'processed', 'ignored', 'failed')),
  result       text check (char_length(result) <= 300),
  attempts     integer not null default 1,
  received_at  timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists payment_events_type on public.payment_events (event_type, received_at desc);
revoke all on public.payment_events from anon, authenticated;
alter table public.payment_events enable row level security;   -- no policy: only the service role (and admins, stage 8)

-- 'new' (handle it), 'duplicate' (already handled: answer 200), 'busy' (another delivery is handling it right now).
create or replace function public.payment_event_claim(p_event text, p_type text, p_occurred timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.payment_events%rowtype;
begin
  if coalesce(p_event, '') = '' or char_length(p_event) > 100 then
    raise exception 'Missing event id.' using errcode = '22023';
  end if;
  insert into public.payment_events (event_id, event_type, occurred_at) values (p_event, left(coalesce(p_type, ''), 100), p_occurred)
  on conflict (event_id) do nothing;
  if found then return 'new'; end if;
  select * into e from public.payment_events where event_id = p_event for update;
  if e.status in ('processed', 'ignored') then return 'duplicate'; end if;
  if e.status = 'received' and e.received_at > now() - interval '2 minutes' then return 'busy'; end if;
  update public.payment_events set status = 'received', attempts = attempts + 1, received_at = now() where event_id = p_event;
  return 'new';
end;
$$;

create or replace function public.payment_event_done(p_event text, p_status text, p_result text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payment_events
     set status = case when p_status in ('processed', 'ignored', 'failed') then p_status else 'failed' end,
         result = left(p_result, 300), processed_at = now()
   where event_id = p_event;
$$;

-- -----------------------------------------------------------------------------
-- 2. Checkouts the server opened
-- -----------------------------------------------------------------------------
create table if not exists public.payment_checkouts (
  ref            uuid primary key default gen_random_uuid(),     -- travels in Paddle custom_data as fod_ref
  transaction_id text unique check (transaction_id is null or transaction_id ~ '^txn_[a-z0-9]{10,60}$'),
  user_id        uuid not null references auth.users (id) on delete cascade,
  product        text not null check (product ~ '^(plan_(adventurer|dm|guild)_(monthly|yearly)|book_(free|adventurer|dm)_owner)$'),
  campaign_id    uuid references public.campaigns (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists payment_checkouts_user on public.payment_checkouts (user_id, created_at desc);
revoke all on public.payment_checkouts from anon, authenticated;
alter table public.payment_checkouts enable row level security;

create or replace function public.payment_checkout_open(p_user uuid, p_product text, p_campaign uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r uuid;
begin
  if p_product like 'book_%' and p_campaign is null then
    raise exception 'A book checkout needs its campaign.' using errcode = '22023';
  end if;
  insert into public.payment_checkouts (user_id, product, campaign_id) values (p_user, p_product, p_campaign) returning ref into r;
  return r;
end;
$$;

create or replace function public.payment_checkout_attach(p_ref uuid, p_transaction text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payment_checkouts set transaction_id = p_transaction where ref = p_ref and transaction_id is null;
$$;

-- -----------------------------------------------------------------------------
-- 3. Subscriptions
-- -----------------------------------------------------------------------------
alter table public.account_plans add column if not exists revoked_ref text;   -- a subscription ended by a refund or chargeback

create or replace function public.apply_paddle_subscription(
  p_subscription text, p_ref uuid, p_transaction text, p_plan text, p_status text, p_period_end timestamptz,
  p_customer text, p_portal_url text, p_updated_at timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  cur public.account_plans%rowtype;
begin
  if p_plan not in ('dungeon-master', 'fogger-of-the-dragons', 'guildmaster') or p_status not in ('active', 'canceled', 'past_due')
     or coalesce(p_subscription, '') !~ '^sub_[a-z0-9]{10,60}$' then
    raise exception 'Unknown plan, status or subscription.' using errcode = '22023';
  end if;
  -- Whose subscription: one we already know, else the checkout we opened (reference in custom data, or the first transaction).
  select a.user_id into uid from public.account_plans a where a.provider = 'paddle' and a.provider_ref = p_subscription;
  if uid is null and p_ref is not null then
    select k.user_id into uid from public.payment_checkouts k where k.ref = p_ref and k.product like 'plan_%';
  end if;
  if uid is null and coalesce(p_transaction, '') <> '' then
    select k.user_id into uid from public.payment_checkouts k where k.transaction_id = p_transaction and k.product like 'plan_%';
  end if;
  if uid is null then
    return 'unknown_subscription';
  end if;

  perform pg_advisory_xact_lock(hashtext('account_plan:' || uid::text));
  select * into cur from public.account_plans a where a.user_id = uid;
  if found then
    if cur.revoked_ref = p_subscription and p_status = 'active' then
      return 'revoked';
    end if;
    if cur.provider = 'paddle' and cur.provider_ref = p_subscription then
      if cur.provider_updated_at is not null and p_updated_at is not null and p_updated_at < cur.provider_updated_at then
        return 'stale';
      end if;
    elsif cur.provider = 'paddle' and coalesce(cur.provider_ref, '') <> '' and p_status <> 'active'
          and cur.status = 'active' and (cur.current_period_end is null or cur.current_period_end > now()) then
      -- the end of an older subscription doesn't touch the newer one that replaced it
      return 'not_current';
    end if;
  end if;

  insert into public.account_plans (user_id, plan_id, status, current_period_end, provider, provider_ref, customer_id, portal_url, provider_updated_at)
  values (uid, p_plan, p_status, p_period_end, 'paddle', p_subscription, p_customer,
          case when p_portal_url ~ '^https://' then p_portal_url end, p_updated_at)
  on conflict (user_id) do update
    set plan_id = excluded.plan_id, status = excluded.status, current_period_end = excluded.current_period_end,
        provider = 'paddle', provider_ref = excluded.provider_ref, customer_id = coalesce(excluded.customer_id, public.account_plans.customer_id),
        portal_url = coalesce(excluded.portal_url, public.account_plans.portal_url),
        provider_updated_at = excluded.provider_updated_at, updated_at = now();
  return 'applied';
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. The campaign book
-- -----------------------------------------------------------------------------
-- The plan that counts for the book: a demo-checkout plan counts only while demo payments are on (so a free demo
-- Guildmaster can't make a real book free once real payments start).
create or replace function private.billing_plan(uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when coalesce((select a.provider = 'demo' from public.account_plans a where a.user_id = uid), false)
                   and not private.flag('demo_payments') then 'warlord'
              else private.user_plan(uid) end;
$$;

-- Price key of a campaign's book (null = included with the owner's Guildmaster plan).
create or replace function private.book_price_key(target uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case private.billing_plan(c.owner_id)
           when 'guildmaster' then null
           when 'fogger-of-the-dragons' then 'book_dm_owner'
           when 'dungeon-master' then 'book_adventurer_owner'
           else 'book_free_owner' end
    from public.campaigns c where c.id = target;
$$;

create or replace function private.book_price(p_key text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_key when 'book_free_owner' then 2499 when 'book_adventurer_owner' then 1999 when 'book_dm_owner' then 1499 end;
$$;

-- Unlocked for the whole group: a paid entitlement (bought, or kept for good from a Guildmaster campaign), or the owner
-- is on Guildmaster now.
create or replace function private.campaign_book_group_unlocked(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.campaign_entitlements e where e.campaign_id = target and e.product = 'campaign_book_digital' and e.status = 'paid')
      or coalesce((select private.billing_plan(c.owner_id) = 'guildmaster' from public.campaigns c where c.id = target), false);
$$;

-- Who can read it: the whole group when it is unlocked, plus anyone who bought their own copy before this change.
create or replace function private.campaign_book_unlocked(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.campaign_book_group_unlocked(target)
      or exists (select 1 from public.campaign_book_copies k where k.campaign_id = target and k.user_id = (select auth.uid()) and k.status = 'paid');
$$;

revoke all on function private.billing_plan(uuid), private.book_price_key(uuid), private.book_price(text),
  private.campaign_book_group_unlocked(uuid), private.campaign_book_unlocked(uuid) from public, anon, authenticated;

create or replace function public.campaign_feature_access(target_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_plan text;
  bought public.campaign_entitlements%rowtype;
  forever boolean;
  by_name text;
  pkey text;
begin
  if not (private.is_campaign_owner(target_campaign) or private.is_active_campaign_member(target_campaign)) then
    raise exception 'Campaign not found.' using errcode = 'P0002';
  end if;
  select private.user_plan(c.owner_id) into owner_plan from public.campaigns c where c.id = target_campaign;
  select * into bought from public.campaign_entitlements e
   where e.campaign_id = target_campaign and e.product = 'campaign_book_digital' and e.status = 'paid' and coalesce(e.provider, '') <> 'plan' limit 1;
  select exists (select 1 from public.campaign_entitlements e where e.campaign_id = target_campaign and e.product = 'campaign_book_digital'
                  and e.status = 'paid' and e.provider = 'plan') into forever;
  if bought.id is not null then
    select p.display_name into by_name from public.profiles p where p.id = bought.purchased_by;
  end if;
  pkey := private.book_price_key(target_campaign);
  return jsonb_build_object(
    'owner_plan', owner_plan,
    'memories', private.campaign_has_memories(target_campaign),
    'book_unlocked', private.campaign_book_unlocked(target_campaign),
    'book_group_unlocked', private.campaign_book_group_unlocked(target_campaign),
    'book_included_by_plan', private.billing_plan((select c.owner_id from public.campaigns c where c.id = target_campaign)) = 'guildmaster',
    'book_forever', forever,
    'book_purchased', bought.id is not null,
    'book_purchased_by', by_name,
    'book_price_key', pkey,
    'book_price_cents', private.book_price(pkey),
    'book_pricing', 4,
    'book_print_ready', private.flag('book_print_partner'));
end;
$$;
revoke all on function public.campaign_feature_access(uuid) from public, anon;
grant execute on function public.campaign_feature_access(uuid) to authenticated;

-- has_copy now means "may open the clean digital copy": the book is unlocked for the group, or an own copy from before.
create or replace function public.my_campaign_book(target_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  c public.campaigns%rowtype;
  copies jsonb;
  legacy boolean;
  grp boolean;
  dismissed boolean;
begin
  if me is null or not (private.is_campaign_owner(target_campaign) or private.is_active_campaign_member(target_campaign)) then
    raise exception 'Campaign not found.' using errcode = 'P0002';
  end if;
  select * into c from public.campaigns where id = target_campaign;
  select coalesce(jsonb_agg(jsonb_build_object(
           'format', k.format, 'cover', k.cover, 'at', k.created_at,
           'gift_from', case when k.purchased_by is distinct from me then (select p.display_name from public.profiles p where p.id = k.purchased_by) end)
           order by k.created_at), '[]'::jsonb)
    into copies
    from public.campaign_book_copies k where k.campaign_id = target_campaign and k.user_id = me and k.status = 'paid';
  select exists (select 1 from public.campaign_entitlements e where e.campaign_id = target_campaign and e.product = 'campaign_book_digital'
                  and e.status = 'paid' and e.purchased_by = me and coalesce(e.provider, '') <> 'plan') into legacy;
  grp := private.campaign_book_group_unlocked(target_campaign);
  select o.dismissed_at is not null into dismissed from public.campaign_book_offers o where o.campaign_id = target_campaign and o.user_id = me;
  dismissed := coalesce(dismissed, false);
  return jsonb_build_object(
    'has_copy', grp or legacy or jsonb_array_length(copies) > 0,
    'group_unlocked', grp,
    'legacy_purchase', legacy,
    'copies', copies,
    'name', coalesce((select p.display_name from public.profiles p where p.id = me), 'Reader'),
    'archived', c.status = 'archived',
    'dismissed', dismissed,
    'offer_open', c.status = 'archived' and not dismissed and not private.campaign_book_unlocked(target_campaign),
    'others_without_copy', 0);
end;
$$;
revoke all on function public.my_campaign_book(uuid) from public, anon;
grant execute on function public.my_campaign_book(uuid) to authenticated;

-- When a campaign is archived: with Guildmaster its book is kept for good; otherwise the group is offered the book once.
create or replace function private.offer_campaign_book_on_archive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'archived' and old.status is distinct from 'archived' then
    if private.billing_plan(new.owner_id) = 'guildmaster' then
      insert into public.campaign_entitlements (campaign_id, product, purchased_by, status, provider, provider_ref, amount_cents, currency)
      select new.id, 'campaign_book_digital', new.owner_id, 'paid', 'plan', 'guildmaster:' || new.id::text, 0, 'usd'
       where not exists (select 1 from public.campaign_entitlements e where e.campaign_id = new.id and e.product = 'campaign_book_digital' and e.status = 'paid');
      if found then
        perform private.notify_campaign(new.id, 'book', 'The campaign book is yours to keep',
          '“' || left(new.name, 120) || '” ended while its Dungeon Master had the Guildmaster plan, so its book stays unlocked for everyone in the campaign, for good.', 'logbook/book');
      end if;
      return null;
    end if;
    if not private.campaign_book_group_unlocked(new.id)
       and (exists (select 1 from public.campaign_memories x where x.campaign_id = new.id and x.status = 'published' and x.visibility = 'players')
            or exists (select 1 from public.campaign_meetings t where t.campaign_id = new.id and t.status = 'completed')) then
      with fresh as (
        insert into public.campaign_book_offers (campaign_id, user_id, notified_at)
        select new.id, m.user_id, now() from public.campaign_members m where m.campaign_id = new.id and m.status = 'active'
        on conflict (campaign_id, user_id) do nothing
        returning user_id
      )
      insert into public.campaign_notifications (user_id, campaign_id, kind, title, body, link)
      select f.user_id, new.id, 'book', 'The campaign has ended: keep its book',
             left('“' || new.name || '” is complete. One purchase unlocks its book for the whole group, for good: everyone reads it, the Dungeon Master keeps editing it, and each member gets a digital copy.', 500),
             'campaign.html?c=' || new.id::text || '#logbook/book'
        from fresh f;
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.offer_campaign_book_on_archive() from public, anon, authenticated;
drop trigger if exists campaigns_offer_book_on_archive on public.campaigns;
create trigger campaigns_offer_book_on_archive
  after update of status on public.campaigns
  for each row execute function private.offer_campaign_book_on_archive();

-- A paid Paddle book transaction, by the checkout we opened (reference or transaction id).
create or replace function public.apply_paddle_book(p_transaction text, p_ref uuid, p_amount integer, p_currency text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  k public.payment_checkouts%rowtype;
begin
  if coalesce(p_transaction, '') !~ '^txn_[a-z0-9]{10,60}$' then
    raise exception 'Missing transaction.' using errcode = '22023';
  end if;
  select * into k from public.payment_checkouts where transaction_id = p_transaction and product like 'book_%';
  if not found and p_ref is not null then
    select * into k from public.payment_checkouts where ref = p_ref and product like 'book_%';
  end if;
  if not found or k.campaign_id is null then
    return 'unknown_checkout';
  end if;
  if not exists (select 1 from public.campaigns where id = k.campaign_id) then
    return 'unknown_campaign';
  end if;
  perform pg_advisory_xact_lock(hashtext('campaign_book:' || k.campaign_id::text));
  return private.unlock_campaign_book(k.campaign_id, k.user_id, 'paddle', p_transaction, p_amount, coalesce(p_currency, 'usd'));
end;
$$;

-- Refunds and chargebacks. Approved full refunds and chargebacks revoke; anything else is only recorded.
create or replace function public.apply_paddle_adjustment(p_transaction text, p_subscription text, p_action text, p_type text, p_status text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  uid uuid;
begin
  if not ((p_action = 'refund' and p_status = 'approved' and p_type = 'full')
          or (p_action = 'chargeback' and coalesce(p_status, '') not in ('rejected', 'reversed'))) then
    return 'logged';
  end if;
  update public.campaign_entitlements set status = 'refunded'
   where provider = 'paddle' and provider_ref = p_transaction and status in ('paid', 'pending');
  get diagnostics n = row_count;
  if n > 0 then
    return case when p_action = 'chargeback' then 'book_revoked_chargeback' else 'book_revoked' end;
  end if;
  if coalesce(p_subscription, '') <> '' then
    update public.account_plans
       set status = 'canceled', current_period_end = now(), revoked_ref = p_subscription, updated_at = now()
     where provider = 'paddle' and provider_ref = p_subscription
    returning user_id into uid;
    if uid is not null then
      return case when p_action = 'chargeback' then 'plan_revoked_chargeback' else 'plan_revoked' end;
    end if;
  end if;
  return 'no_match';
end;
$$;

-- For payments-checkout and payments-portal (service role): the account's Paddle subscription and customer.
create or replace function public.paddle_account(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'subscription', case when a.provider = 'paddle' then a.provider_ref end,
    'customer', case when a.provider = 'paddle' then a.customer_id end,
    'status', a.status,
    'plan', a.plan_id,
    'live', a.provider = 'paddle' and a.status in ('active', 'past_due') and (a.current_period_end is null or a.current_period_end > now()))
    from public.account_plans a where a.user_id = p_user;
$$;

revoke all on function public.payment_event_claim(text, text, timestamptz), public.payment_event_done(text, text, text),
  public.payment_checkout_open(uuid, text, uuid), public.payment_checkout_attach(uuid, text),
  public.apply_paddle_subscription(text, uuid, text, text, text, timestamptz, text, text, timestamptz),
  public.apply_paddle_book(text, uuid, integer, text), public.apply_paddle_adjustment(text, text, text, text, text),
  public.paddle_account(uuid) from public, anon, authenticated;
grant execute on function public.payment_event_claim(text, text, timestamptz), public.payment_event_done(text, text, text),
  public.payment_checkout_open(uuid, text, uuid), public.payment_checkout_attach(uuid, text),
  public.apply_paddle_subscription(text, uuid, text, text, text, timestamptz, text, text, timestamptz),
  public.apply_paddle_book(text, uuid, integer, text), public.apply_paddle_adjustment(text, text, text, text, text),
  public.paddle_account(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 5. create_order: same as 20261205130000_book_binding_prices.sql except the 'campaign_book' branch (campaign-wide book
--    at the price for the owner's plan; per-person bindings are no longer sold).
-- -----------------------------------------------------------------------------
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
      -- One purchase per campaign, for the whole group, at the price for the campaign owner's plan.
      select * into c from public.campaigns where id = private.try_uuid(it ->> 'ref');
      if not found or not (c.owner_id = me or exists (select 1 from public.campaign_members m where m.campaign_id = c.id and m.user_id = me and m.status = 'active')) then
        raise exception 'Only members of a campaign can buy its book.' using errcode = '42501';
      end if;
      if private.campaign_book_group_unlocked(c.id) then
        raise exception 'The campaign book is already unlocked for everyone in this campaign.' using errcode = 'P0001';
      end if;
      price := private.book_price(private.book_price_key(c.id));
      if price is null then raise exception 'The campaign book is included with this campaign’s plan.' using errcode = 'P0001'; end if;
      insert into public.marketplace_order_items (order_id, item_type, ref, title, unit_cents, quantity, options)
      values (oid, 'campaign_book', c.id::text, 'Campaign book (whole group): ' || c.name, price, 1, '{}'::jsonb);
      sub := sub + price;
    else
      raise exception 'Unknown item in the cart.' using errcode = '22023';
    end if;
  end loop;
  update public.marketplace_orders set subtotal_cents = sub, total_cents = sub, has_physical = phys where id = oid;
  return jsonb_build_object('id', oid, 'reference', ref, 'total', sub, 'currency', 'usd');
end;
$$;
revoke all on function public.create_order(jsonb, jsonb) from public, anon;
grant execute on function public.create_order(jsonb, jsonb) to authenticated;
