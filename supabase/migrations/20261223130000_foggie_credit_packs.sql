-- =====================================================================================================================
-- Foggie credit packs and the Supporter badge (owner's "Go", 2026-12-22)
--
-- NOT APPLIED. Run it in the Supabase SQL editor (or `supabase db push`) when the owner decides. Safe to run twice.
-- Nothing here takes money: packs are sold only once the owner creates them in Paddle and adds their price ids to the
-- PADDLE_PRICES secret (credits_small, credits_medium, credits_large). Until then the website says "Not on sale yet".
--
-- How credits work after this file
--   * Every account keeps its free monthly allowance (private.plan_limits; Free: 100 credits a month, 10 a day).
--     Foggie spends the allowance FIRST.
--   * When the allowance can't cover a request, Foggie spends pack credits: one-time credits bought with a pack, kept
--     until used (they never expire and have no daily cap).
--   * Pictures, which the free allowance doesn't include, can be paid with pack credits: 70 credits a picture
--     (a picture costs about 67 text credits of AI time). Listening is not sold in packs.
--   * A pack's credits are added only by Paddle's signed webhook (payments-webhook → apply_paddle_credits), once per
--     transaction. A full refund or a chargeback takes back what is left of that pack's credits.
--
-- Credits per pack (owner can change them below in private.credit_pack_credits; prices are set in Paddle):
--   credits_small 1,000 · credits_medium 3,000 · credits_large 8,000
--   At the admin page's estimate of $0.0005 per credit, the AI cost of a pack is $0.50 / $1.50 / $4.00. The owner's
--   rule (AI cost at most ~30% of the price) means prices of at least $1.67 / $5.00 / $13.34.
--
-- Supporter badge: public.supporters, filled by hand by the owner in the SQL editor (like app_admins) for people who
-- support the project on the external contribution page (Patreon or another). Nothing on the website can add one.
-- my_entitlements() reports it; the profile shows the badge.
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
  reason      text not null check (reason in ('purchase', 'spend', 'settle', 'revoke', 'adjust')),
  ref         text not null check (char_length(ref) between 1 and 200),
  product     text,
  created_at  timestamptz not null default now()
);
create index if not exists foggie_credit_ledger_account on public.foggie_credit_ledger (account_id, created_at desc);
-- A transaction adds its credits once and is taken back at most once.
create unique index if not exists foggie_credit_ledger_once on public.foggie_credit_ledger (reason, ref) where reason in ('purchase', 'revoke');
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
create or replace function private.credit_pack_credits(p_product text)
returns integer language sql immutable set search_path = ''
as $$
  select case p_product when 'credits_small' then 1000 when 'credits_medium' then 3000 when 'credits_large' then 8000 end;
$$;

-- Pack credits per unit of a pool, or null when the pool can't be paid with packs.
create or replace function private.credit_pack_rate(p_pool text)
returns integer language sql immutable set search_path = ''
as $$
  select case p_pool when 'text' then 1 when 'image' then 70 end;
$$;
revoke all on function private.credit_pack_credits(text), private.credit_pack_rate(text) from public, anon, authenticated;

create or replace function private.credit_balance(p_account uuid)
returns integer language sql stable security definer set search_path = ''
as $$
  select coalesce((select b.credits from public.foggie_credit_balance b where b.account_id = p_account), 0);
$$;
revoke all on function private.credit_balance(uuid) from public, anon, authenticated;

-- Checkouts may now be for a credit pack (no campaign).
alter table public.payment_checkouts drop constraint if exists payment_checkouts_product_check;
alter table public.payment_checkouts add constraint payment_checkouts_product_check
  check (product ~ '^(plan_(adventurer|dm|guild)_(monthly|yearly)|book_(free|adventurer|dm)_owner|credits_(small|medium|large))$');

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
  perform private.notify_account(k.user_id, 'account', 'Foggie credits added',
    to_char(n, 'FM999,999') || ' Foggie credits were added to your account. They never expire.', 'dashboard.html#upgrade');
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
    'supporter', exists (select 1 from public.supporters s where s.user_id = me),
    'resetsOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.my_entitlements() from public, anon;
grant execute on function public.my_entitlements() to authenticated;
