-- =====================================================================================================================
-- Three subscription tiers, Supporter cosmetics, and coin packs inside the 30% AI-cost ceiling (2026-12-24)
--
-- WRITTEN, NOT APPLIED. Nothing here takes money: the new products are sold only once the owner creates them in Paddle
-- and adds their price ids to the PADDLE_PRICES secret (docs/planning/pricing-matrix-2026-12-24.md lists every key).
-- Additive and safe to run twice: no table is dropped, no row is deleted, no column is removed. Functions are replaced
-- with the same arguments and the same answers plus new fields.
--
-- 1. Tiers. Starter, Print & Prep and DM Pro are new Paddle prices for the SAME three plans (rank 1, 2, 3; plan ids
--    'dungeon-master', 'fogger-of-the-dragons', 'guildmaster'). New product keys plan_starter_*, plan_print_*,
--    plan_pro_* (monthly / yearly; yearly = 10 x monthly, two months free). The older keys (plan_adventurer_*,
--    plan_dm_*, plan_guild_*) keep working for the people who subscribed on them. The allowances are unchanged
--    (private.plan_limits); only the titles change.
-- 2. Supporter = cosmetics only. A Supporter purchase (Paddle; never a donation) unlocks the Supporter look, the Mimic
--    Hunt game and a level badge (Ember / Flame / Dragonfire), one-time (kept for good) or as a monthly / yearly
--    subscription of its own (public.supporter_purchases). It does NOT lift the campaign limit and adds no Gold Coins.
--    Every paid plan includes the cosmetics automatically (private.has_cosmetics).
--    The Mimic Hunt's +100 Gold Coins a month is retired (claim_mimic_reward answers 'retired'): the game stays, as a
--    cosmetic. Accounts the owner marked by hand in public.supporters keep what they had (private.is_supporter is
--    unchanged and still lifts the campaign limit).
-- 3. Coin packs re-sized so a fully used pack costs at most 30% of its price after Paddle's fee (5% + $0.50):
--       credits_pouch   $4.99    150 -> 120 coins    AI $1.20 / net $4.24   = 28.3%
--       credits_chest   $9.99    400 -> 260          AI $2.60 / net $8.99   = 28.9%
--       credits_hoard   $19.99  1000 -> 550          AI $5.50 / net $18.49  = 29.7%
--       credits_vault   $189.99 10000 -> 5300        AI $53.00 / net $179.99 = 29.4%
--    Coins already bought keep their number (the ledger holds what each transaction added). Packs stay behind the
--    coinPacks switch.
-- 4. The campaign-limit message no longer sends people to "become a Supporter" (Supporter no longer lifts it).
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Products a checkout may be for (same constraint as 20261223130000, plus the tier and Supporter keys)
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.payment_checkouts drop constraint if exists payment_checkouts_product_check;
alter table public.payment_checkouts add constraint payment_checkouts_product_check
  check (product ~ '^(plan_(adventurer|dm|guild|starter|print|pro)_(monthly|yearly)|book_(free|adventurer|dm)_owner|credits_(pouch|chest|hoard|vault)|supporter_(ember|flame|dragon)_(once|monthly|yearly))$');

-- The demo checkout's plan lookup (20261128120000_demo_plans_for_all.sql), with the tier keys.
create or replace function private.plan_for_product(p_product text)
returns text language sql immutable set search_path = ''
as $$
  select case
    when p_product in ('plan_adventurer_monthly', 'plan_adventurer_yearly', 'plan_starter_monthly', 'plan_starter_yearly') then 'dungeon-master'
    when p_product in ('plan_dm_monthly', 'plan_dm_yearly', 'plan_fogger_monthly', 'plan_fogger_yearly', 'plan_print_monthly', 'plan_print_yearly') then 'fogger-of-the-dragons'
    when p_product in ('plan_guild_monthly', 'plan_guild_yearly', 'plan_pro_monthly', 'plan_pro_yearly') then 'guildmaster'
    else null end;
$$;
revoke all on function private.plan_for_product(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Plan titles (allowances unchanged from 20261222120000_free_core.sql)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function private.plan_limits(p_plan text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select (case private.plan_rank(p_plan)
    when 3 then jsonb_build_object('plan', 'guildmaster', 'rank', 3, 'title', 'DM Pro',
      'textCredits', 6000, 'textDaily', 600, 'images', 40, 'imagesDaily', 4, 'listenCredits', 2400,
      'voiceHours', 100, 'videoHours', 30, 'storageBytes', 6::bigint * 1024 * 1024 * 1024)
    when 2 then jsonb_build_object('plan', 'fogger-of-the-dragons', 'rank', 2, 'title', 'Print & Prep',
      'textCredits', 2500, 'textDaily', 250, 'images', 20, 'imagesDaily', 2, 'listenCredits', 1200,
      'voiceHours', 50, 'videoHours', 15, 'storageBytes', 3::bigint * 1024 * 1024 * 1024)
    when 1 then jsonb_build_object('plan', 'dungeon-master', 'rank', 1, 'title', 'Starter',
      'textCredits', 1500, 'textDaily', 150, 'images', 10, 'imagesDaily', 1, 'listenCredits', 0,
      'voiceHours', 30, 'videoHours', 0, 'storageBytes', 1::bigint * 1024 * 1024 * 1024)
    else jsonb_build_object('plan', 'warlord', 'rank', 0, 'title', 'Free',
      'textCredits', 0, 'textDaily', 0, 'images', 0, 'imagesDaily', 0, 'listenCredits', 0,
      'voiceHours', 5, 'videoHours', 0, 'storageBytes', 200::bigint * 1024 * 1024)
  end)
  || jsonb_build_object('campaignsRun', case when private.plan_rank(p_plan) = 0 then 1 else 1000 end,
       'partySize', 10, 'campaignsJoined', 1000, 'characters', 300, 'homebrew', 2000);
$$;
grant execute on function private.plan_limits(text) to authenticated;
revoke all on function private.plan_limits(text) from public;

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Coin packs inside the 30% ceiling (units = coins x 20)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function private.credit_pack_credits(p_product text)
returns integer language sql immutable set search_path = ''
as $$
  select case p_product
    when 'credits_pouch' then 120 * 20      -- Pouch of Coins      $4.99
    when 'credits_chest' then 260 * 20      -- Adventurer's Chest  $9.99
    when 'credits_hoard' then 550 * 20      -- Dragon's Hoard      $19.99
    when 'credits_vault' then 5300 * 20     -- Dwarf's Vault       $189.99
  end;
$$;
revoke all on function private.credit_pack_credits(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Supporter purchases (written only by the Paddle webhook, through apply_paddle_supporter)
--    provider_ref: the transaction (one-time) or the subscription (monthly / yearly). One row per purchase.
-- ---------------------------------------------------------------------------------------------------------------------
create table if not exists public.supporter_purchases (
  id                  bigint generated always as identity primary key,
  user_id             uuid not null references auth.users (id) on delete cascade,
  product             text not null check (product ~ '^supporter_(ember|flame|dragon)_(once|monthly|yearly)$'),
  level               text not null check (level in ('ember', 'flame', 'dragon')),
  cadence             text not null check (cadence in ('once', 'monthly', 'yearly')),
  provider            text not null default 'paddle' check (provider = 'paddle'),
  provider_ref        text not null unique check (provider_ref ~ '^(txn|sub)_[a-z0-9]{10,60}$'),
  customer_id         text check (customer_id is null or customer_id ~ '^ctm_[a-z0-9]{10,60}$'),
  status              text not null check (status in ('active', 'canceled', 'past_due', 'refunded')),
  current_period_end  timestamptz,                    -- null for a one-time purchase: kept for good
  provider_updated_at timestamptz,
  revoked             boolean not null default false, -- a refund or chargeback: never comes back on a later event
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists supporter_purchases_user on public.supporter_purchases (user_id);
revoke all on public.supporter_purchases from anon, authenticated;
alter table public.supporter_purchases enable row level security;   -- no policy: read only through my_entitlements()

-- The highest Supporter level the account holds right now ('dragon' > 'flame' > 'ember'), or null.
-- Same access rules as plans: active (to the period end, or for good when one-time), cancelled until the paid period
-- ends, past due for 7 more days while Paddle retries.
create or replace function private.supporter_level(uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.level from public.supporter_purchases s
   where s.user_id = uid and not s.revoked
     and ((s.status = 'active' and (s.current_period_end is null or s.current_period_end > now()))
       or (s.status = 'canceled' and s.current_period_end > now())
       or (s.status = 'past_due' and s.current_period_end + interval '7 days' > now()))
   order by case s.level when 'dragon' then 3 when 'flame' then 2 else 1 end desc
   limit 1;
$$;
revoke all on function private.supporter_level(uuid) from public, anon, authenticated;

-- A live monthly / yearly Supporter subscription (a second one is refused at checkout).
create or replace function private.supporter_recurring(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.supporter_purchases s
                  where s.user_id = uid and s.cadence <> 'once' and not s.revoked and s.status in ('active', 'past_due')
                    and (s.current_period_end is null or s.current_period_end > now()));
$$;
revoke all on function private.supporter_recurring(uuid) from public, anon, authenticated;

-- Cosmetics (the Supporter look, the Mimic Hunt game): a Supporter purchase, ANY paid plan, or a hand-marked Supporter.
create or replace function private.has_cosmetics(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_supporter(uid)
      or private.plan_rank(private.user_plan(uid)) >= 1
      or private.supporter_level(uid) is not null;
$$;
revoke all on function private.has_cosmetics(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Paddle: a Supporter purchase or a Supporter subscription event
--    p_mode 'once': transaction.completed of a one-time price (p_transaction). 'subscription': subscription.* of a
--    monthly / yearly price (p_subscription). The buyer comes from our own checkout record, never from Paddle's data.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.apply_paddle_supporter(
  p_mode text, p_product text, p_subscription text, p_transaction text, p_ref uuid, p_status text,
  p_period_end timestamptz, p_customer text, p_updated_at timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  cur public.supporter_purchases%rowtype;
  have boolean := false;
  lvl text;
  cad text;
  pref text;
  added integer;
begin
  if coalesce(p_product, '') !~ '^supporter_(ember|flame|dragon)_(once|monthly|yearly)$'
     or p_status not in ('active', 'canceled', 'past_due') or p_mode not in ('once', 'subscription') then
    raise exception 'Unknown Supporter product, status or mode.' using errcode = '22023';
  end if;
  lvl := split_part(p_product, '_', 2);
  cad := split_part(p_product, '_', 3);
  if p_mode = 'once' then
    if cad <> 'once' or coalesce(p_transaction, '') !~ '^txn_[a-z0-9]{10,60}$' then
      raise exception 'A one-time Supporter purchase needs its transaction.' using errcode = '22023';
    end if;
    pref := p_transaction;
  else
    if cad = 'once' or coalesce(p_subscription, '') !~ '^sub_[a-z0-9]{10,60}$' then
      raise exception 'A Supporter subscription needs its subscription.' using errcode = '22023';
    end if;
    pref := p_subscription;
  end if;

  select * into cur from public.supporter_purchases s where s.provider_ref = pref;
  have := found;
  if have then
    uid := cur.user_id;
  elsif p_ref is not null then
    select k.user_id into uid from public.payment_checkouts k where k.ref = p_ref and k.product like 'supporter_%';
  end if;
  if uid is null and coalesce(p_transaction, '') <> '' then
    select k.user_id into uid from public.payment_checkouts k where k.transaction_id = p_transaction and k.product like 'supporter_%';
  end if;
  if uid is null then return 'unknown_checkout'; end if;

  perform pg_advisory_xact_lock(hashtext('supporter:' || pref));
  if have then
    if cur.revoked then return 'revoked'; end if;
    if p_mode = 'once' then return 'duplicate'; end if;
    if cur.provider_updated_at is not null and p_updated_at is not null and p_updated_at < cur.provider_updated_at then
      return 'stale';
    end if;
    update public.supporter_purchases
       set product = p_product, level = lvl, cadence = cad, status = p_status, current_period_end = p_period_end,
           customer_id = coalesce(case when p_customer ~ '^ctm_[a-z0-9]{10,60}$' then p_customer end, customer_id),
           provider_updated_at = p_updated_at, updated_at = now()
     where id = cur.id;
    return 'supporter_updated';
  end if;

  insert into public.supporter_purchases (user_id, product, level, cadence, provider_ref, customer_id, status, current_period_end, provider_updated_at)
  values (uid, p_product, lvl, cad, pref, case when p_customer ~ '^ctm_[a-z0-9]{10,60}$' then p_customer end, p_status,
          case when p_mode = 'once' then null else p_period_end end, p_updated_at)
  on conflict (provider_ref) do nothing;
  get diagnostics added = row_count;
  if added = 0 then return 'duplicate'; end if;
  if p_status = 'active' then
    perform private.notify_account(uid, 'account', 'Thank you for supporting Fog of the Dragon',
      'Your Supporter cosmetics are on. Switch them on or off in Settings.', 'dashboard.html#settings');
  end if;
  return 'supporter_applied';
end;
$$;

-- Same rules as 20261223130000_foggie_credit_packs.sql, with Supporter purchases checked before the plan subscription.
create or replace function public.apply_paddle_adjustment(p_transaction text, p_subscription text, p_action text, p_type text, p_status text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  uid uuid;
  bought public.foggie_credit_ledger%rowtype;
  back integer;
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
  select * into bought from public.foggie_credit_ledger where reason = 'purchase' and ref = p_transaction;
  if found then
    if exists (select 1 from public.foggie_credit_ledger where reason = 'revoke' and ref = p_transaction) then return 'credits_already_revoked'; end if;
    select least(b.credits, bought.delta) into back from public.foggie_credit_balance b where b.account_id = bought.account_id for update;
    back := coalesce(back, 0);
    update public.foggie_credit_balance set credits = credits - back, updated_at = now() where account_id = bought.account_id;
    insert into public.foggie_credit_ledger (account_id, delta, reason, ref, product) values (bought.account_id, -back, 'revoke', p_transaction, bought.product);
    return case when p_action = 'chargeback' then 'credits_revoked_chargeback' else 'credits_revoked' end;
  end if;
  -- Supporter: the one-time purchase (its transaction) or the Supporter subscription (any of its payments).
  update public.supporter_purchases
     set status = 'refunded', revoked = true, current_period_end = now(), updated_at = now()
   where not revoked
     and (provider_ref = p_transaction or (coalesce(p_subscription, '') <> '' and provider_ref = p_subscription));
  get diagnostics n = row_count;
  if n > 0 then
    return case when p_action = 'chargeback' then 'supporter_revoked_chargeback' else 'supporter_revoked' end;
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

-- For payments-checkout and payments-portal (service role). Same fields as 20261212150000_paddle_payments.sql (the plan
-- subscription only: 'subscription' and 'live' never describe a Supporter subscription), plus:
--   customer            falls back to the customer of a Supporter purchase, so a Supporter without a plan can open the portal
--   supporterRecurring  a live monthly / yearly Supporter subscription (checkout refuses a second one)
-- Answers an object for an account with no plan row too (live false) instead of null.
create or replace function public.paddle_account(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'subscription', case when a.provider = 'paddle' then a.provider_ref end,
    'customer', coalesce(case when a.provider = 'paddle' then a.customer_id end,
                         (select s.customer_id from public.supporter_purchases s
                           where s.user_id = me.uid and s.customer_id is not null order by s.updated_at desc limit 1)),
    'status', a.status,
    'plan', a.plan_id,
    'live', coalesce(a.provider = 'paddle' and a.status in ('active', 'past_due') and (a.current_period_end is null or a.current_period_end > now()), false),
    'supporterRecurring', private.supporter_recurring(me.uid))
    from (select p_user as uid) me
    left join public.account_plans a on a.user_id = me.uid;
$$;

revoke all on function public.apply_paddle_supporter(text, text, text, text, uuid, text, timestamptz, text, timestamptz),
  public.apply_paddle_adjustment(text, text, text, text, text), public.paddle_account(uuid) from public, anon, authenticated;
grant execute on function public.apply_paddle_supporter(text, text, text, text, uuid, text, timestamptz, text, timestamptz),
  public.apply_paddle_adjustment(text, text, text, text, text), public.paddle_account(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6. The Mimic Hunt becomes a cosmetic game: no more Gold Coins from it. Same signature; signed-in callers get
--    { ok: false, reason: 'retired' }. Rewards already given stay in the ledger.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.claim_mimic_reward()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return jsonb_build_object('ok', false, 'reason', 'retired');
end;
$$;
revoke all on function public.claim_mimic_reward() from public, anon;
grant execute on function public.claim_mimic_reward() to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 7. Campaigns you run: same trigger as 20261223130000, with a message that points to the plans (Supporter is cosmetic)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function private.enforce_campaign_plan_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim jsonb := private.plan_limits(private.user_plan(new.owner_id));
  max_run integer := case when private.is_supporter(new.owner_id) then 1000 else (lim ->> 'campaignsRun')::integer end;
  max_party integer := (lim ->> 'partySize')::integer;
  running integer;
begin
  if new.required_players > max_party
     and (tg_op = 'INSERT' or new.required_players > old.required_players) then
    raise exception 'A campaign can have up to % people, including you.', max_party
      using errcode = 'P0001', hint = 'party_limit';
  end if;
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    perform pg_advisory_xact_lock(hashtext('campaigns_run:' || new.owner_id::text)); -- two tabs can't both take the last slot
    select count(*) into running from public.campaigns c where c.owner_id = new.owner_id and c.status = 'active' and c.id <> new.id;
    if running >= max_run then
      raise exception 'A free account runs % active campaign% as Dungeon Master. Archive one, or choose any plan to run more. Joining campaigns as a player is unlimited.',
        max_run, case when max_run = 1 then '' else 's' end
        using errcode = 'P0001', hint = 'campaign_limit';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_campaign_plan_limits() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 8. What the signed-in person sees: same answer as 20261223130000, plus
--      cosmetics           the Supporter look and the Mimic Hunt game are unlocked (private.has_cosmetics)
--      supporterLevel      'ember' | 'flame' | 'dragon' | null (a Supporter purchase that is live now)
--      supporterRecurring  a live monthly / yearly Supporter subscription
--    'supporter' keeps its meaning: marked by hand in public.supporters (it still lifts the campaign limit).
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.my_entitlements()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  plan text;
  pools jsonb := '{}'::jsonb;
  p text;
  lim record;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  plan := private.user_plan(me);
  foreach p in array array['text', 'image', 'listen'] loop
    select * into lim from private.usage_pool_limits(me, p);
    pools := pools || jsonb_build_object(p, jsonb_build_object(
      'monthly', lim.monthly,
      'monthlyUsed', coalesce((select c.used from public.usage_counters c where c.account_id = me and c.pool = p and c.window_kind = 'month' and c.window_start = private.usage_month()), 0),
      'daily', lim.daily,
      'dailyUsed', case when lim.daily is null then null else coalesce((select c.used from public.usage_counters c where c.account_id = me and c.pool = p and c.window_kind = 'day' and c.window_start = private.usage_day()), 0) end));
  end loop;
  return jsonb_build_object(
    'plan', plan,
    'limits', private.plan_limits(plan),
    'demo', coalesce((select a.provider = 'demo' from public.account_plans a where a.user_id = me), false),
    'status', (select a.status from public.account_plans a where a.user_id = me),
    'periodEnd', (select a.current_period_end from public.account_plans a where a.user_id = me),
    'pools', pools,
    'credits', private.credit_balance(me),
    'packRates', jsonb_build_object('text', private.credit_pack_rate('text'), 'image', private.credit_pack_rate('image')),
    'supporter', private.is_supporter(me),
    'cosmetics', private.has_cosmetics(me),
    'supporterLevel', private.supporter_level(me),
    'supporterRecurring', private.supporter_recurring(me),
    'coinUnits', private.coin_units(),
    'campaignsRun', case when private.is_supporter(me) then 1000 else (private.plan_limits(plan) ->> 'campaignsRun')::integer end,
    'mimicClaimed', exists (select 1 from public.foggie_credit_ledger l where l.account_id = me and l.reason = 'reward'
                              and l.ref = 'mimic:' || me::text || ':' || to_char(private.usage_month(), 'YYYY-MM')),
    'resetsOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.my_entitlements() from public, anon;
grant execute on function public.my_entitlements() to authenticated;
