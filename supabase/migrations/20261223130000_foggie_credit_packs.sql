-- =====================================================================================================================
-- Gold Coins (Foggie's AI currency), coin packs, the welcome coins, Supporters and the Mimic Hunt reward
-- (owner's "Go", 2026-12-22; phase 2 the same day: Gold Coins, four packs, 150 welcome coins, 1 DM campaign)
--
-- Applied to the FOD project on 2026-12-22 (supabase db push), after 20261222120000_free_core.sql.
-- Safe to run twice. Nothing here takes money: packs are sold only once the owner creates them in Paddle and adds
-- their price ids to the PADDLE_PRICES secret (credits_pouch, credits_chest, credits_hoard, credits_vault).
--
-- Units. The server keeps meter units as before (usage_reserve / usage_settle count AI work in them; a picture costs
-- 70). The website shows GOLD COINS: 1 Gold Coin = 20 units = $0.01 of AI time at the admin page's estimate of $0.0005
-- per unit (private.coin_units). The balance and the ledger are in units, so nothing is rounded per request.
--
-- How coins work after this file
--   * Every account gets 150 Gold Coins ONCE (3,000 units), when it is created; existing accounts get them once when
--     this file runs. They never reset. A free account has no monthly allowance any more (free_core.sql: 0).
--   * Subscriptions bought before the free core keep their monthly allowance, spent FIRST; then Gold Coins.
--   * Pictures cost 70 units (3.5 Gold Coins). Listening is not paid with coins.
--   * Packs (one-time, never expire), added only by Paddle's signed webhook, once per transaction; a full refund or a
--     chargeback takes back what is left of that pack:
--       credits_pouch  Pouch of Coins          150 coins  $4.99    AI cost  $1.50  (30%)
--       credits_chest  Adventurer's Chest      400 coins  $9.99    AI cost  $4.00  (40%)
--       credits_hoard  Dragon's Hoard        1,000 coins  $19.99   AI cost $10.00  (50%)
--       credits_vault  Dwarf's Vault        10,000 coins  $189.99  AI cost $100.00 (53%)
--     The chest, hoard and vault break the owner's earlier rule (AI cost at most ~30% of the price) when fully used,
--     before Paddle's fee. Prices are set in Paddle; coins per pack in private.credit_pack_credits below.
--
-- Supporters: public.supporters, filled by hand by the owner in the SQL editor (like app_admins) for Patreon
-- supporters. They get the badge, run as many campaigns as they like, and can claim the Mimic Hunt reward:
-- +100 Gold Coins at most once per calendar month (UTC), counted on the server (claim_mimic_reward).
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Balance and ledger
-- ---------------------------------------------------------------------------------------------------------------------
create table if not exists public.foggie_credit_balance (
  account_id  uuid primary key references auth.users (id) on delete cascade,
  credits     integer not null default 0 check (credits >= 0),
  updated_at  timestamptz not null default now()
);
revoke all on public.foggie_credit_balance from anon, authenticated;
grant select on public.foggie_credit_balance to authenticated;
alter table public.foggie_credit_balance enable row level security;
drop policy if exists "Credit balance: own" on public.foggie_credit_balance;
create policy "Credit balance: own" on public.foggie_credit_balance for select to authenticated using (account_id = (select auth.uid()));

-- Every change to a balance. ref: the Paddle transaction (purchase, revoke) or the usage key (spend, settle).
create table if not exists public.foggie_credit_ledger (
  id          bigint generated always as identity primary key,
  account_id  uuid not null references auth.users (id) on delete cascade,
  delta       integer not null,
  reason      text not null check (reason in ('purchase', 'spend', 'settle', 'revoke', 'adjust', 'grant', 'reward')),
  ref         text not null check (char_length(ref) between 1 and 200),
  product     text,
  created_at  timestamptz not null default now()
);
create index if not exists foggie_credit_ledger_account on public.foggie_credit_ledger (account_id, created_at desc);
-- A transaction adds its coins once and is taken back at most once; the welcome coins and each month's Mimic reward
-- are given once (their ref names the account, and the month).
create unique index if not exists foggie_credit_ledger_once on public.foggie_credit_ledger (reason, ref) where reason in ('purchase', 'revoke', 'grant', 'reward');
revoke all on public.foggie_credit_ledger from anon, authenticated;
grant select on public.foggie_credit_ledger to authenticated;
alter table public.foggie_credit_ledger enable row level security;
drop policy if exists "Credit ledger: own" on public.foggie_credit_ledger;
create policy "Credit ledger: own" on public.foggie_credit_ledger for select to authenticated using (account_id = (select auth.uid()));

-- How much of a reservation came from pack credits (in the pool's own units: credits, or pictures).
alter table public.usage_events add column if not exists pack_units integer not null default 0 check (pack_units >= 0);

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Products and rates
-- ---------------------------------------------------------------------------------------------------------------------
-- Meter units in one Gold Coin.
create or replace function private.coin_units()
returns integer language sql immutable set search_path = ''
as $$ select 20 $$;

-- Units in each pack (coins × 20).
create or replace function private.credit_pack_credits(p_product text)
returns integer language sql immutable set search_path = ''
as $$
  select case p_product
    when 'credits_pouch' then 150 * 20      -- Pouch of Coins
    when 'credits_chest' then 400 * 20      -- Adventurer's Chest
    when 'credits_hoard' then 1000 * 20     -- Dragon's Hoard
    when 'credits_vault' then 10000 * 20    -- Dwarf's Vault
  end;
$$;

-- Pack credits per unit of a pool, or null when the pool can't be paid with packs.
create or replace function private.credit_pack_rate(p_pool text)
returns integer language sql immutable set search_path = ''
as $$
  select case p_pool when 'text' then 1 when 'image' then 70 end;
$$;
revoke all on function private.credit_pack_credits(text), private.credit_pack_rate(text), private.coin_units() from public, anon, authenticated;

create or replace function private.credit_balance(p_account uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select coalesce((select b.credits from public.foggie_credit_balance b where b.account_id = p_account), 0);
$$;
revoke all on function private.credit_balance(uuid) from public, anon, authenticated;

-- Checkouts may now be for a credit pack (no campaign).
alter table public.payment_checkouts drop constraint if exists payment_checkouts_product_check;
alter table public.payment_checkouts add constraint payment_checkouts_product_check
  check (product ~ '^(plan_(adventurer|dm|guild)_(monthly|yearly)|book_(free|adventurer|dm)_owner|credits_(pouch|chest|hoard|vault))$');

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Reserve: the monthly allowance first, then pack credits
--    Same arguments and answers as before (20261212120000_entitlements.sql), plus 'fromPack' and 'credits' (the pack
--    balance after this request). A refusal keeps its reason ('plan' | 'monthly' | 'daily') and adds 'credits'.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.usage_reserve(p_account uuid, p_pool text, p_amount integer, p_min integer, p_key text, p_source text, p_campaign uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim record;
  mon date := private.usage_month();
  dy date := private.usage_day();
  m_used integer;
  d_used integer;
  take integer;
  why text;
  rate integer := private.credit_pack_rate(p_pool);
  bal integer;
  prior public.usage_events%rowtype;
  reset_on date := (private.usage_month() + interval '1 month')::date;
begin
  if p_account is null or p_amount is null or p_amount < 1 or p_min is null or p_min < 1 or p_min > p_amount then
    raise exception 'Bad reservation.' using errcode = '22023';
  end if;
  select * into prior from public.usage_events where idempotency_key = p_key;
  if found then
    return jsonb_build_object('ok', true, 'reserved', prior.reserved, 'repeat', true, 'fromPack', prior.pack_units > 0, 'resetsOn', reset_on);
  end if;
  select * into lim from private.usage_pool_limits(p_account, p_pool);

  -- 1) The monthly allowance (with its daily cap), exactly as before.
  if coalesce(lim.monthly, 0) > 0 then
    insert into public.usage_counters (account_id, pool, window_kind, window_start) values (p_account, p_pool, 'month', mon) on conflict do nothing;
    if lim.daily is not null then
      insert into public.usage_counters (account_id, pool, window_kind, window_start) values (p_account, p_pool, 'day', dy) on conflict do nothing;
    end if;
    -- Lock the counters in a fixed order (month, then day; the pack balance after them) so requests can't deadlock.
    select c.used into m_used from public.usage_counters c where c.account_id = p_account and c.pool = p_pool and c.window_kind = 'month' and c.window_start = mon for update;
    if lim.daily is not null then
      select c.used into d_used from public.usage_counters c where c.account_id = p_account and c.pool = p_pool and c.window_kind = 'day' and c.window_start = dy for update;
    end if;
    take := least(p_amount, lim.monthly - m_used);
    if take < p_min then
      why := 'monthly';
    elsif lim.daily is not null and least(take, lim.daily - d_used) < p_min then
      why := 'daily';
    else
      if lim.daily is not null then
        take := least(take, lim.daily - d_used);
        update public.usage_counters set used = used + take, updated_at = now()
         where account_id = p_account and pool = p_pool and window_kind = 'day' and window_start = dy;
      end if;
      update public.usage_counters set used = used + take, updated_at = now()
       where account_id = p_account and pool = p_pool and window_kind = 'month' and window_start = mon;
      insert into public.usage_events (idempotency_key, account_id, campaign_id, pool, source, reserved, amount, month_start, day_start)
      values (p_key, p_account, p_campaign, p_pool, left(coalesce(nullif(p_source, ''), 'unknown'), 40), take, take, mon, dy);
      return jsonb_build_object('ok', true, 'reserved', take, 'fromPack', false, 'credits', private.credit_balance(p_account),
        'monthly', lim.monthly, 'monthlyUsed', m_used + take,
        'daily', lim.daily, 'dailyUsed', case when lim.daily is null then null else d_used + take end, 'resetsOn', reset_on);
    end if;
  else
    why := 'plan';
  end if;

  -- 2) Pack credits (no daily cap).
  if rate is not null then
    select b.credits into bal from public.foggie_credit_balance b where b.account_id = p_account for update;
    bal := coalesce(bal, 0);
    take := least(p_amount, bal / rate);
    if take >= p_min then
      update public.foggie_credit_balance set credits = credits - take * rate, updated_at = now() where account_id = p_account;
      insert into public.foggie_credit_ledger (account_id, delta, reason, ref) values (p_account, -(take * rate), 'spend', p_key);
      insert into public.usage_events (idempotency_key, account_id, campaign_id, pool, source, reserved, amount, month_start, day_start, pack_units)
      values (p_key, p_account, p_campaign, p_pool, left(coalesce(nullif(p_source, ''), 'unknown'), 40), take, take, mon, dy, take);
      return jsonb_build_object('ok', true, 'reserved', take, 'fromPack', true, 'credits', bal - take * rate,
        'monthly', coalesce(lim.monthly, 0), 'monthlyUsed', coalesce(m_used, 0), 'daily', lim.daily, 'dailyUsed', d_used, 'resetsOn', reset_on);
    end if;
  end if;

  return jsonb_build_object('ok', false, 'reason', why, 'credits', coalesce(bal, private.credit_balance(p_account)),
    'monthly', coalesce(lim.monthly, 0), 'monthlyUsed', m_used, 'daily', lim.daily, 'dailyUsed', d_used, 'resetsOn', reset_on);
end;
$$;
revoke all on function public.usage_reserve(uuid, text, integer, integer, text, text, uuid) from public, anon, authenticated;
grant execute on function public.usage_reserve(uuid, text, integer, integer, text, text, uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Settle: the real cost goes back to where the reservation came from
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.usage_settle(p_key text, p_actual integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.usage_events%rowtype;
  lim record;
  delta integer;
  rate integer;
begin
  if p_actual is null or p_actual < 0 then raise exception 'Bad amount.' using errcode = '22023'; end if;
  select * into e from public.usage_events where idempotency_key = p_key for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if not e.settled then
    delta := p_actual - e.reserved;
    if delta <> 0 and e.pack_units > 0 then
      -- Paid from pack credits: give back what wasn't used, or take the overrun (never below zero, as with the allowance).
      rate := coalesce(private.credit_pack_rate(e.pool), 1);
      insert into public.foggie_credit_balance (account_id) values (e.account_id) on conflict do nothing;
      update public.foggie_credit_balance set credits = greatest(0, credits - delta * rate), updated_at = now() where account_id = e.account_id;
      insert into public.foggie_credit_ledger (account_id, delta, reason, ref) values (e.account_id, -(delta * rate), 'settle', p_key);
    elsif delta <> 0 then
      perform private.usage_bump(e.account_id, e.pool, 'month', e.month_start, delta);
      if exists (select 1 from public.usage_counters c where c.account_id = e.account_id and c.pool = e.pool and c.window_kind = 'day' and c.window_start = e.day_start) then
        perform private.usage_bump(e.account_id, e.pool, 'day', e.day_start, delta);
      end if;
    end if;
    update public.usage_events set amount = p_actual, settled = true, settled_at = now(),
      pack_units = case when e.pack_units > 0 then p_actual else 0 end where id = e.id;
    e.amount := p_actual;
  end if;
  select * into lim from private.usage_pool_limits(e.account_id, e.pool);
  return jsonb_build_object('ok', true, 'amount', e.amount, 'fromPack', e.pack_units > 0, 'credits', private.credit_balance(e.account_id),
    'monthly', lim.monthly,
    'monthlyUsed', coalesce((select c.used from public.usage_counters c where c.account_id = e.account_id and c.pool = e.pool and c.window_kind = 'month' and c.window_start = private.usage_month()), 0),
    'daily', lim.daily,
    'dailyUsed', case when lim.daily is null then null else coalesce((select c.used from public.usage_counters c where c.account_id = e.account_id and c.pool = e.pool and c.window_kind = 'day' and c.window_start = private.usage_day()), 0) end,
    'resetsOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.usage_settle(text, integer) from public, anon, authenticated;
grant execute on function public.usage_settle(text, integer) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Paddle: a completed pack purchase adds its credits (once); a refund or chargeback takes back what is left
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.apply_paddle_credits(p_transaction text, p_ref uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  k public.payment_checkouts%rowtype;
  n integer;
  added integer;
begin
  if coalesce(p_transaction, '') !~ '^txn_[a-z0-9]{10,60}$' then
    raise exception 'Missing transaction.' using errcode = '22023';
  end if;
  select * into k from public.payment_checkouts where transaction_id = p_transaction and product like 'credits_%';
  if not found and p_ref is not null then
    select * into k from public.payment_checkouts where ref = p_ref and product like 'credits_%';
  end if;
  if not found then return 'unknown_checkout'; end if;
  n := private.credit_pack_credits(k.product);
  if n is null then return 'unknown_product'; end if;
  insert into public.foggie_credit_ledger (account_id, delta, reason, ref, product)
  values (k.user_id, n, 'purchase', p_transaction, k.product)
  on conflict do nothing;
  get diagnostics added = row_count;
  if added = 0 then return 'duplicate'; end if;
  insert into public.foggie_credit_balance (account_id, credits) values (k.user_id, n)
  on conflict (account_id) do update set credits = public.foggie_credit_balance.credits + excluded.credits, updated_at = now();
  perform private.notify_account(k.user_id, 'account', 'Gold Coins added',
    to_char(n / private.coin_units(), 'FM999,999') || ' Gold Coins were added to your account. They never expire.', 'dashboard.html#upgrade');
  return 'credits_added';
end;
$$;

-- Same rules as 20261212150000_paddle_payments.sql, with credit packs added before the subscription check.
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

revoke all on function public.apply_paddle_credits(text, uuid), public.apply_paddle_adjustment(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.apply_paddle_credits(text, uuid), public.apply_paddle_adjustment(text, text, text, text, text) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6. Supporters (filled by hand by the owner)
--    insert into public.supporters (user_id, note) values ('<user id>', 'Patreon, since 2027-01');
-- ---------------------------------------------------------------------------------------------------------------------
create table if not exists public.supporters (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  note       text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now()
);
revoke all on public.supporters from anon, authenticated;
alter table public.supporters enable row level security;   -- no policy: only my_entitlements() (below) reads it

create or replace function private.is_supporter(uid uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.supporters s where s.user_id = uid) $$;
revoke all on function private.is_supporter(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6b. Welcome coins: 150 Gold Coins once per account (new accounts when their profile is made; existing ones now)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function private.grant_welcome_coins(uid uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer := 150 * private.coin_units();
  added integer;
begin
  if uid is null then return false; end if;
  insert into public.foggie_credit_ledger (account_id, delta, reason, ref) values (uid, n, 'grant', 'welcome:' || uid::text)
  on conflict do nothing;
  get diagnostics added = row_count;
  if added = 0 then return false; end if;
  insert into public.foggie_credit_balance (account_id, credits) values (uid, n)
  on conflict (account_id) do update set credits = public.foggie_credit_balance.credits + excluded.credits, updated_at = now();
  return true;
end;
$$;
revoke all on function private.grant_welcome_coins(uuid) from public, anon, authenticated;

create or replace function private.profiles_welcome_coins()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin perform private.grant_welcome_coins(new.id); return new; end; $$;
revoke all on function private.profiles_welcome_coins() from public, anon, authenticated;
drop trigger if exists profiles_welcome_coins on public.profiles;
create trigger profiles_welcome_coins after insert on public.profiles for each row execute function private.profiles_welcome_coins();

-- Existing accounts: once (running this file again gives nothing twice).
select private.grant_welcome_coins(p.id) from public.profiles p;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6c. Campaigns you run: a free account runs 1 active campaign as DM; Supporters and older subscriptions are not limited.
--     Same trigger as 20261212130000_server_limits.sql, with the Supporter exception and a message without plans.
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
      raise exception 'A free account runs % active campaign% as Dungeon Master. Archive one, or become a Supporter to run more. Joining campaigns as a player is unlimited.',
        max_run, case when max_run = 1 then '' else 's' end
        using errcode = 'P0001', hint = 'campaign_limit';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_campaign_plan_limits() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6d. Mimic Hunt (a Supporter perk): +100 Gold Coins for a sitting finished without clicking the Mimic, at most once
--     per calendar month (UTC). The website decides when a sitting is finished; the server only allows one claim a
--     month per Supporter, so it can't be farmed.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.claim_mimic_reward()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  n integer := 100 * private.coin_units();
  ref text;
  added integer;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not private.is_supporter(me) then
    return jsonb_build_object('ok', false, 'reason', 'not_supporter');
  end if;
  ref := 'mimic:' || me::text || ':' || to_char(private.usage_month(), 'YYYY-MM');
  insert into public.foggie_credit_ledger (account_id, delta, reason, ref) values (me, n, 'reward', ref) on conflict do nothing;
  get diagnostics added = row_count;
  if added = 0 then
    return jsonb_build_object('ok', false, 'reason', 'already_claimed', 'credits', private.credit_balance(me),
      'nextOn', (private.usage_month() + interval '1 month')::date);
  end if;
  insert into public.foggie_credit_balance (account_id, credits) values (me, n)
  on conflict (account_id) do update set credits = public.foggie_credit_balance.credits + excluded.credits, updated_at = now();
  return jsonb_build_object('ok', true, 'added', n, 'credits', private.credit_balance(me),
    'nextOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.claim_mimic_reward() from public, anon;
grant execute on function public.claim_mimic_reward() to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 7. Foggie access and what the signed-in person sees
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function private.foggy_access(uid uuid, p_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  plan text := private.user_plan(uid);
  tier text := case private.plan_rank(plan) when 0 then 'foggie_free' when 1 then 'foggie' else 'foggie_plus' end;
  on_flag boolean := coalesce((select f.enabled from public.app_flags f where f.key = 'foggy'), false);
  campaign_ok boolean := false;
  is_demo boolean := coalesce((select a.provider = 'demo' from public.account_plans a where a.user_id = uid), false);
  lim jsonb := private.plan_limits(plan);
  credits integer := private.credit_balance(uid);
begin
  if p_campaign is not null then
    campaign_ok := exists (select 1 from public.campaigns c where c.id = p_campaign and c.owner_id = uid and c.status = 'active');
  end if;
  return jsonb_build_object(
    'plan', plan,
    'tier', tier,
    'demo', is_demo,
    'enabled', on_flag,
    'dashboard', true,
    'campaign', campaign_ok,
    -- Pictures: from the plan's allowance, or from pack credits (70 a picture).
    'images', (lim ->> 'images')::integer > 0 or credits >= private.credit_pack_rate('image'),
    'listen', (lim ->> 'listenCredits')::integer > 0,
    'credits', credits,
    'canGenerate', on_flag and (p_campaign is null or campaign_ok)
  );
end;
$$;
revoke all on function private.foggy_access(uuid, uuid) from public, anon, authenticated;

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
    'coinUnits', private.coin_units(),
    'campaignsRun', case when private.is_supporter(me) then 1000 else (private.plan_limits(plan) ->> 'campaignsRun')::integer end,
    'mimicClaimed', exists (select 1 from public.foggie_credit_ledger l where l.account_id = me and l.reason = 'reward'
                              and l.ref = 'mimic:' || me::text || ':' || to_char(private.usage_month(), 'YYYY-MM')),
    'resetsOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.my_entitlements() from public, anon;
grant execute on function public.my_entitlements() to authenticated;
