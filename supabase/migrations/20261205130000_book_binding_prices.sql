-- =============================================================================
-- The campaign book: "choose your binding" (Fog of the Dragon). Owner decisions of 2026-12-05:
--   * When a campaign ends (the DM archives it), every active member, players and the DM, is offered the book: a
--     notification (kind 'book') once per person per campaign, and a "Choose your binding" panel in the Logbook until
--     they buy or choose "Not now".
--   * Each person buys their OWN copy: a cover (leather, cloth or parchment) and a format.
--       Digital  $9.99   a clean, print-quality copy with the buyer's name in the footer (print it or save it as PDF)
--       Printed  $34.99  a bound book, shipped; it includes the digital copy. Sold only once a printing and shipping
--                        partner is connected (app_flags 'book_print_partner', off here).
--     No party discount. One person may still buy a digital copy for everyone in the campaign who has none, at the same
--     price per copy.
--   * The book read on the site stays readable for those who could read it before (the DM's top plan, or an earlier
--     campaign-wide purchase), and now also for anyone with their own copy. It is watermarked in the browser and is not
--     the digital copy.
--
-- What this migration does (additive; no table, column, policy or row is dropped or loosened):
--   1. campaign_book_copies   one row per person per paid copy (format + cover + order). Read by the owner and the buyer.
--   2. campaign_book_offers   per person per campaign: when the binding offer was sent and whether they said "Not now".
--   3. create_order           same as 20261128120000_demo_plans_for_all.sql except the 'campaign_book' branch (new prices,
--                             per-person copies, cover and format kept in the order item's options).
--   4. fulfil_order           same as before except 'campaign_book' items with a cover go to private.grant_campaign_book
--                             (orders created by the old create_order still use private.unlock_campaign_book).
--   5. campaign_book_unlocked also true for a member with their own paid copy (so they can read the book and get the copy).
--   6. campaign_feature_access the same answer plus book_pricing = 3 (binding prices installed) and book_print_ready.
--   7. my_campaign_book() and dismiss_campaign_book_offer() for the Logbook.
--   8. The archive trigger: offers the book once per person when a campaign is archived.
-- Not changed: the Lemon Squeezy webhook and checkout Edge Functions and public.apply_provider_book (the live provider path
-- still sells the old campaign-wide book; the website does not offer it for bindings until those are updated).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Per-person copies
-- -----------------------------------------------------------------------------
create table if not exists public.campaign_book_copies (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,      -- whose copy it is
  format       text not null check (format in ('digital', 'printed')),           -- printed includes the digital copy
  cover        text not null default 'leather' check (cover in ('leather', 'cloth', 'parchment')),
  purchased_by uuid references auth.users (id) on delete set null,               -- differs from user_id for a gift
  order_id     uuid references public.marketplace_orders (id) on delete set null,
  status       text not null default 'paid' check (status in ('paid', 'refunded')),
  provider     text,
  provider_ref text,
  amount_cents integer check (amount_cents >= 0),
  currency     text check (currency is null or char_length(currency) = 3),
  created_at   timestamptz not null default now()
);
create unique index if not exists campaign_book_copies_one_paid on public.campaign_book_copies (campaign_id, user_id, format) where status = 'paid';
create index if not exists campaign_book_copies_user on public.campaign_book_copies (user_id, campaign_id);
revoke all on public.campaign_book_copies from anon, authenticated;
grant select on public.campaign_book_copies to authenticated;
alter table public.campaign_book_copies enable row level security;
drop policy if exists "Book copies: the owner and the buyer read" on public.campaign_book_copies;
create policy "Book copies: the owner and the buyer read" on public.campaign_book_copies for select to authenticated
  using (user_id = (select auth.uid()) or purchased_by = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. The binding offer, per person per campaign
-- -----------------------------------------------------------------------------
create table if not exists public.campaign_book_offers (
  campaign_id  uuid not null references public.campaigns (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  notified_at  timestamptz,
  dismissed_at timestamptz,
  primary key (campaign_id, user_id)
);
revoke all on public.campaign_book_offers from anon, authenticated;
grant select on public.campaign_book_offers to authenticated;
alter table public.campaign_book_offers enable row level security;
drop policy if exists "Book offers: read own" on public.campaign_book_offers;
create policy "Book offers: read own" on public.campaign_book_offers for select to authenticated using (user_id = (select auth.uid()));

-- Printed copies are sold only when a printing and shipping partner is connected (off until then).
insert into public.app_flags (key, enabled, note)
values ('book_print_partner', false, 'Printed campaign books: on only when a printing and shipping partner is connected.')
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- 3. create_order: same as 20261128120000_demo_plans_for_all.sql except the 'campaign_book' branch (and its four
--    variables bfmt, bcover, bparty, recips):
--      * options.format 'digital' (999) or 'printed' (3499, needs the 'book_print_partner' flag); options.cover
--        'leather' | 'cloth' | 'parchment'; options.party true = a digital copy for every active member without one.
--      * refused when that person already has the copy (no more "already unlocked for the campaign": each person buys
--        their own, even where the plan lets everyone read the book on the site).
--      * the options stored on the order item are built here (format, cover, party, recipients), never taken from the
--        browser as they are.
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
  bfmt text;
  bcover text;
  bparty boolean;
  recips uuid[];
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
      if private.user_plan(c.owner_id) not in ('dungeon-master', 'fogger-of-the-dragons') then
        raise exception 'The campaign book needs the Logbook (the DM’s plan must include it).' using errcode = 'P0001';
      end if;
      bfmt := coalesce(it -> 'options' ->> 'format', 'digital');
      bcover := coalesce(it -> 'options' ->> 'cover', 'leather');
      bparty := coalesce(it -> 'options' ->> 'party', 'false') = 'true';
      if bfmt not in ('digital', 'printed') then raise exception 'Unknown book format.' using errcode = '22023'; end if;
      if bcover not in ('leather', 'cloth', 'parchment') then raise exception 'Unknown cover.' using errcode = '22023'; end if;
      if bfmt = 'printed' and not private.flag('book_print_partner') then
        raise exception 'Printed copies aren’t available yet: no printing and shipping partner is connected.' using errcode = 'P0001';
      end if;
      if bparty then
        if bfmt <> 'digital' then
          raise exception 'Printed copies are ordered one per person (each needs its own shipping address).' using errcode = 'P0001';
        end if;
        select coalesce(array_agg(m.user_id order by m.joined_at), '{}') into recips
          from public.campaign_members m
         where m.campaign_id = c.id and m.status = 'active'
           and not exists (select 1 from public.campaign_book_copies k where k.campaign_id = c.id and k.user_id = m.user_id and k.status = 'paid');
        if coalesce(array_length(recips, 1), 0) = 0 then
          raise exception 'Everyone in the campaign already has a copy.' using errcode = 'P0001';
        end if;
        if array_length(recips, 1) > 10 then
          raise exception 'One order covers up to 10 copies.' using errcode = 'P0001';
        end if;
      else
        if exists (select 1 from public.campaign_book_copies k where k.campaign_id = c.id and k.user_id = me and k.status = 'paid'
                    and (bfmt = 'digital' or k.format = 'printed')) then
          raise exception 'You already have this copy of the book.' using errcode = 'P0001';
        end if;
        recips := array[me];
      end if;
      q := array_length(recips, 1);
      price := case bfmt when 'printed' then 3499 else 999 end;
      insert into public.marketplace_order_items (order_id, item_type, ref, title, unit_cents, quantity, options)
      values (oid, 'campaign_book', c.id::text,
              'Campaign Book (' || initcap(bcover) || ', ' || bfmt || case when q > 1 then ', ' || q || ' copies' else '' end || '): ' || c.name,
              price, q, jsonb_build_object('format', bfmt, 'cover', bcover, 'party', bparty, 'recipients', to_jsonb(recips)));
      sub := sub + price * q;
      if bfmt = 'printed' then phys := true; end if;
    else
      raise exception 'Unknown item in the cart.' using errcode = '22023';
    end if;
  end loop;
  update public.marketplace_orders set subtotal_cents = sub, total_cents = sub, has_physical = phys where id = oid;
  return jsonb_build_object('id', oid, 'reference', ref, 'total', sub, 'currency', 'usd');
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Fulfilment
-- -----------------------------------------------------------------------------
-- A paid binding order: a copy for each recipient (idempotent: one paid copy per person and format), a notification for a
-- gift, and a print request (campaign_book_orders, shipping = the order's customer details) for a printed copy.
create or replace function private.grant_campaign_book(p_order uuid, p_item uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  o public.marketplace_orders%rowtype;
  it public.marketplace_order_items%rowtype;
  bfmt text;
  bcover text;
  who uuid;
  giver text;
  cname text;
  n integer := 0;
begin
  select * into o from public.marketplace_orders where id = p_order;
  select * into it from public.marketplace_order_items where id = p_item and order_id = p_order and item_type = 'campaign_book';
  if not found then return 'unknown_item'; end if;
  bfmt := coalesce(it.options ->> 'format', 'digital');
  bcover := coalesce(it.options ->> 'cover', 'leather');
  select coalesce(p.display_name, 'A member') into giver from public.profiles p where p.id = o.buyer_id;
  select c.name into cname from public.campaigns c where c.id = it.ref::uuid;
  for who in select (jsonb_array_elements_text(coalesce(it.options -> 'recipients', jsonb_build_array(o.buyer_id::text))))::uuid loop
    insert into public.campaign_book_copies (campaign_id, user_id, format, cover, purchased_by, order_id, status, provider, provider_ref, amount_cents, currency)
    values (it.ref::uuid, who, bfmt, bcover, o.buyer_id, o.id, 'paid', o.provider, o.reference, it.unit_cents, lower(o.currency))
    on conflict do nothing;
    if found then
      n := n + 1;
      if who <> o.buyer_id then
        perform private.notify_user(it.ref::uuid, who, 'book', coalesce(giver, 'A member') || ' gave you the campaign book',
          'Your digital copy of “' || coalesce(cname, 'the campaign') || '” is ready in the Logbook.', 'logbook/book');
      end if;
    end if;
  end loop;
  if bfmt = 'printed' and n > 0 then
    insert into public.campaign_book_orders (campaign_id, purchased_by, status, shipping, provider, provider_ref)
    values (it.ref::uuid, o.buyer_id, 'paid', o.customer, o.provider, o.reference);
  end if;
  return case when n > 0 then 'applied' else 'unchanged' end;
end;
$$;
revoke all on function private.grant_campaign_book(uuid, uuid) from public, anon, authenticated;

-- Same as 20261128120000_demo_plans_for_all.sql, except binding orders (items with a cover) go to grant_campaign_book.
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
      if it.options ? 'cover' then
        perform private.grant_campaign_book(o.id, it.id);
      else
        perform private.unlock_campaign_book(it.ref::uuid, o.buyer_id, o.provider, o.reference, it.unit_cents, o.currency);
      end if;
    end if;
  end loop;
  if o.has_physical then
    update public.marketplace_orders set fulfilment = case when o.provider = 'demo' then 'not_fulfilled_demo' else 'pending' end where id = p_order;
  end if;
end;
$$;
revoke all on function private.fulfil_order(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Who can read the book on the site: as before (an earlier campaign-wide purchase, or the DM's top plan), plus the
--    signed-in member's own paid copy.
-- -----------------------------------------------------------------------------
create or replace function private.campaign_book_unlocked(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.campaign_entitlements e where e.campaign_id = target and e.product = 'campaign_book_digital' and e.status = 'paid')
      or coalesce((select private.user_plan(c.owner_id) = 'fogger-of-the-dragons' from public.campaigns c where c.id = target), false)
      or exists (select 1 from public.campaign_book_copies k where k.campaign_id = target and k.user_id = (select auth.uid()) and k.status = 'paid');
$$;
revoke all on function private.campaign_book_unlocked(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. campaign_feature_access: the same answer as 20261113120000_campaign_refinements.sql, plus
--    book_pricing = 3 (per-person binding prices installed) and book_print_ready (a printing partner is connected).
-- -----------------------------------------------------------------------------
create or replace function public.campaign_feature_access(target_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner_plan text;
  paid boolean;
  by_name text;
begin
  if not (private.is_campaign_owner(target_campaign) or private.is_active_campaign_member(target_campaign)) then
    raise exception 'Campaign not found.' using errcode = 'P0002';
  end if;
  select private.user_plan(c.owner_id) into owner_plan from public.campaigns c where c.id = target_campaign;
  select exists (select 1 from public.campaign_entitlements e where e.campaign_id = target_campaign and e.product = 'campaign_book_digital' and e.status = 'paid') into paid;
  select p.display_name into by_name from public.campaign_entitlements e left join public.profiles p on p.id = e.purchased_by
   where e.campaign_id = target_campaign and e.product = 'campaign_book_digital' and e.status = 'paid' limit 1;
  return jsonb_build_object(
    'owner_plan', owner_plan,
    'memories', private.campaign_has_memories(target_campaign),
    'book_unlocked', private.campaign_book_unlocked(target_campaign),
    'book_included_by_plan', owner_plan = 'fogger-of-the-dragons',
    'book_purchased', paid,
    'book_purchased_by', by_name,
    'book_pricing', 3,
    'book_print_ready', private.flag('book_print_partner'));
end;
$$;
revoke all on function public.campaign_feature_access(uuid) from public, anon;
grant execute on function public.campaign_feature_access(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. The Logbook's questions: my copy, and "Not now"
-- -----------------------------------------------------------------------------
-- has_copy: a paid copy of my own (digital or printed), or an earlier campaign-wide purchase that I made.
-- offer_open: the campaign has ended, its book can be bought, I have no copy and haven't said "Not now".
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
  has_copy boolean;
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
                  and e.status = 'paid' and e.purchased_by = me) into legacy;
  has_copy := jsonb_array_length(copies) > 0 or legacy;
  select o.dismissed_at is not null into dismissed from public.campaign_book_offers o where o.campaign_id = target_campaign and o.user_id = me;
  dismissed := coalesce(dismissed, false);
  return jsonb_build_object(
    'has_copy', has_copy,
    'legacy_purchase', legacy,
    'copies', copies,
    'name', coalesce((select p.display_name from public.profiles p where p.id = me), 'Reader'),
    'archived', c.status = 'archived',
    'dismissed', dismissed,
    'offer_open', c.status = 'archived' and not dismissed and not has_copy and private.campaign_has_memories(target_campaign),
    'others_without_copy', (select count(*) from public.campaign_members m
                             where m.campaign_id = target_campaign and m.status = 'active' and m.user_id <> me
                               and not exists (select 1 from public.campaign_book_copies k where k.campaign_id = m.campaign_id and k.user_id = m.user_id and k.status = 'paid')));
end;
$$;

create or replace function public.dismiss_campaign_book_offer(target_campaign uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (private.is_campaign_owner(target_campaign) or private.is_active_campaign_member(target_campaign)) then
    raise exception 'Campaign not found.' using errcode = 'P0002';
  end if;
  insert into public.campaign_book_offers (campaign_id, user_id, dismissed_at) values (target_campaign, auth.uid(), now())
  on conflict (campaign_id, user_id) do update set dismissed_at = coalesce(public.campaign_book_offers.dismissed_at, excluded.dismissed_at);
end;
$$;
revoke all on function public.my_campaign_book(uuid), public.dismiss_campaign_book_offer(uuid) from public, anon;
grant execute on function public.my_campaign_book(uuid), public.dismiss_campaign_book_offer(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. When a campaign is archived: offer the book once per person (only when it can be bought and has something in it)
-- -----------------------------------------------------------------------------
create or replace function private.offer_campaign_book_on_archive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'archived' and old.status is distinct from 'archived'
     and private.campaign_has_memories(new.id)
     and (exists (select 1 from public.campaign_memories x where x.campaign_id = new.id and x.status = 'published' and x.visibility = 'players')
          or exists (select 1 from public.campaign_meetings t where t.campaign_id = new.id and t.status = 'completed')) then
    -- a row per active member without a copy; members who were offered it before (archived, restored, archived again) are skipped
    with fresh as (
      insert into public.campaign_book_offers (campaign_id, user_id, notified_at)
      select new.id, m.user_id, now()
        from public.campaign_members m
       where m.campaign_id = new.id and m.status = 'active'
         and not exists (select 1 from public.campaign_book_copies k where k.campaign_id = new.id and k.user_id = m.user_id and k.status = 'paid')
      on conflict (campaign_id, user_id) do nothing
      returning user_id
    )
    insert into public.campaign_notifications (user_id, campaign_id, kind, title, body, link)
    select f.user_id, new.id, 'book', 'The campaign has ended: choose your binding',
           left('“' || new.name || '” is complete. Bind its chronicle as a book: pick a cover, then a digital copy ($9.99) or a printed one ($34.99, digital included).', 500),
           'campaign.html?c=' || new.id::text || '#logbook/book'
      from fresh f;
  end if;
  return null;
end;
$$;
revoke all on function private.offer_campaign_book_on_archive() from public, anon, authenticated;
drop trigger if exists campaigns_offer_book_on_archive on public.campaigns;
create trigger campaigns_offer_book_on_archive
  after update of status on public.campaigns
  for each row execute function private.offer_campaign_book_on_archive();
