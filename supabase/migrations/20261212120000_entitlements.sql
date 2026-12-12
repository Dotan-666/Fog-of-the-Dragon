-- =============================================================================
-- Entitlements: one server-side source of truth for every plan allowance, and atomic usage counters.
-- Approved pricing (docs/planning/pricing-economics.md revision 2) and launch plan (docs/planning/launch-readiness-plan.md),
-- owner decisions of 2026-12-11: monthly pools reset on the 1st (UTC); past-due payments keep access 7 days after the
-- paid period; Guildmaster is the fourth plan.
--
-- What this adds (additive: no table, column or row is removed; existing rows keep their meaning):
--   1. Plans      'guildmaster' is a valid plan id. private.plan_rank() orders the plans (Free 0 … Guildmaster 3).
--                 Product keys plan_guild_monthly / _yearly. Approved prices for the demo checkout ($6.99 / $14.99 /
--                 $29.99 a month, $69.99 / $149.99 / $299.99 a year). private.user_plan() keeps a past-due plan for
--                 7 days after the paid period while the payment provider retries.
--   2. Limits     private.plan_limits(plan) — every allowance of the approved pricing in one place.
--   3. Counters   public.usage_counters (per account, pool and window) and public.usage_events (one row per charged
--                 request, unique idempotency key). private.usage_reserve() takes allowance in ONE conditional UPDATE,
--                 so two requests at the same moment can never both spend the last credits; private.usage_settle()
--                 replaces the reservation with the real cost afterwards. Service role only (the Edge Functions).
--   4. Foggie     private.foggy_access(): every plan has Foggie (Free: 100 text credits a month); campaign Foggie for the
--                 Dungeon Master of an active campaign on any plan; the allowances, not the plan name, decide.
--   5. Reading    public.my_entitlements() — the signed-in person's plan, limits, usage and reset date (for the UI).
--   6. Admins     public.app_admins (filled by hand by the owner, never from the website) and private.is_admin().
--
-- Not changed here: Meeting metering (its own ledger), payments webhooks, storage (a later migration).
-- Safe to run again.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Plans
-- -----------------------------------------------------------------------------
alter table public.account_plans drop constraint if exists account_plans_plan_id_check;
alter table public.account_plans add constraint account_plans_plan_id_check
  check (plan_id in ('warlord', 'dungeon-master', 'fogger-of-the-dragons', 'guildmaster'));

-- Free 0 · Adventurer 1 · Dungeon Master 2 · Guildmaster 3. (The database ids are historical: 'dungeon-master' is the
-- Adventurer plan and 'fogger-of-the-dragons' the Dungeon Master plan.)
create or replace function private.plan_rank(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$ select case p_plan when 'dungeon-master' then 1 when 'fogger-of-the-dragons' then 2 when 'guildmaster' then 3 else 0 end; $$;
grant execute on function private.plan_rank(text) to authenticated;
revoke all on function private.plan_rank(text) from public;

create or replace function private.plan_for_product(p_product text)
returns text language sql immutable set search_path = ''
as $$
  select case
    when p_product in ('plan_adventurer_monthly', 'plan_adventurer_yearly') then 'dungeon-master'
    when p_product in ('plan_dm_monthly', 'plan_dm_yearly', 'plan_fogger_monthly', 'plan_fogger_yearly') then 'fogger-of-the-dragons'
    when p_product in ('plan_guild_monthly', 'plan_guild_yearly') then 'guildmaster'
    else null end;
$$;
create or replace function private.plan_title(p_product text)
returns text language sql immutable set search_path = ''
as $$
  select case private.plan_for_product(p_product) when 'dungeon-master' then 'Adventurer' when 'fogger-of-the-dragons' then 'Dungeon Master'
           when 'guildmaster' then 'Guildmaster' else 'Plan' end
    || case when p_product like '%yearly' then ' (yearly)' else ' (monthly)' end;
$$;
-- Approved prices (cents). The server never trusts browser prices.
create or replace function private.plan_price(p_product text)
returns integer language sql immutable set search_path = ''
as $$
  select case p_product
    when 'plan_adventurer_monthly' then 699 when 'plan_adventurer_yearly' then 6999
    when 'plan_dm_monthly' then 1499 when 'plan_dm_yearly' then 14999
    when 'plan_fogger_monthly' then 1499 when 'plan_fogger_yearly' then 14999
    when 'plan_guild_monthly' then 2999 when 'plan_guild_yearly' then 29999
    else null end;
$$;
revoke all on function private.plan_for_product(text), private.plan_title(text), private.plan_price(text) from public, anon, authenticated;

-- Active: until the period ends. Cancelled: until the paid period ends. Past due (the provider is retrying the
-- payment): until 7 days after the paid period.
create or replace function private.user_plan(uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select a.plan_id from public.account_plans a
     where a.user_id = uid
       and ((a.status = 'active' and (a.current_period_end is null or a.current_period_end > now()))
         or (a.status = 'canceled' and a.current_period_end > now())
         or (a.status = 'past_due' and a.current_period_end + interval '7 days' > now()))
  ), 'warlord');
$$;
revoke all on function private.user_plan(uuid) from public, anon, authenticated;

-- The tier simulator for configured test owners (unchanged apart from Guildmaster).
create or replace function public.demo_set_plan(p_plan text)
returns text language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.flag('demo_payments') and private.is_test_owner(auth.uid())) then
    raise exception 'The tier simulator is only for configured test owners while demo payments are on.' using errcode = '42501';
  end if;
  if p_plan not in ('warlord', 'dungeon-master', 'fogger-of-the-dragons', 'guildmaster') then raise exception 'Unknown plan.' using errcode = '22023'; end if;
  if exists (select 1 from public.account_plans a where a.user_id = auth.uid() and coalesce(a.provider, '') <> 'demo') then
    raise exception 'You have a real plan; the simulator won’t overwrite it.' using errcode = 'P0001';
  end if;
  perform private.set_account_plan(auth.uid(), p_plan, 'active', null, 'demo', 'tier-simulator');
  return private.user_plan(auth.uid());
end;
$$;

-- Pictures in the Logbook: Adventurer and above (Guildmaster included). A later migration replaces this with the
-- storage allowance.
create or replace function private.campaign_has_memories(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.plan_rank(private.user_plan(c.owner_id)) >= 1 from public.campaigns c where c.id = target;
$$;

-- -----------------------------------------------------------------------------
-- 2. Limits (approved pricing, revision 2). Storage in bytes; Meeting in participant-hours; null = no limit.
-- -----------------------------------------------------------------------------
create or replace function private.plan_limits(p_plan text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case private.plan_rank(p_plan)
    when 3 then jsonb_build_object('plan', 'guildmaster', 'rank', 3, 'title', 'Guildmaster',
      'textCredits', 6000, 'textDaily', 600, 'images', 40, 'imagesDaily', 4, 'listenCredits', 2400,
      'voiceHours', 100, 'videoHours', 30, 'storageBytes', 6::bigint * 1024 * 1024 * 1024,
      'campaignsRun', 20, 'partySize', 10, 'campaignsJoined', 20, 'characters', 300, 'homebrew', 2000)
    when 2 then jsonb_build_object('plan', 'fogger-of-the-dragons', 'rank', 2, 'title', 'Dungeon Master',
      'textCredits', 2500, 'textDaily', 250, 'images', 20, 'imagesDaily', 2, 'listenCredits', 1200,
      'voiceHours', 50, 'videoHours', 15, 'storageBytes', 3::bigint * 1024 * 1024 * 1024,
      'campaignsRun', 8, 'partySize', 8, 'campaignsJoined', 10, 'characters', 100, 'homebrew', 2000)
    when 1 then jsonb_build_object('plan', 'dungeon-master', 'rank', 1, 'title', 'Adventurer',
      'textCredits', 1500, 'textDaily', 150, 'images', 10, 'imagesDaily', 1, 'listenCredits', 0,
      'voiceHours', 30, 'videoHours', 0, 'storageBytes', 1::bigint * 1024 * 1024 * 1024,
      'campaignsRun', 4, 'partySize', 7, 'campaignsJoined', 6, 'characters', 30, 'homebrew', 2000)
    else jsonb_build_object('plan', 'warlord', 'rank', 0, 'title', 'Free',
      'textCredits', 100, 'textDaily', 10, 'images', 0, 'imagesDaily', 0, 'listenCredits', 0,
      'voiceHours', 5, 'videoHours', 0, 'storageBytes', 200::bigint * 1024 * 1024,
      'campaignsRun', 2, 'partySize', 6, 'campaignsJoined', 3, 'characters', 6, 'homebrew', 2000)
  end;
$$;
grant execute on function private.plan_limits(text) to authenticated;
revoke all on function private.plan_limits(text) from public;

-- Monthly pools reset on the 1st (UTC), like Meeting time and the video provider's own quota.
create or replace function private.usage_month()
returns date language sql stable set search_path = ''
as $$ select (date_trunc('month', now() at time zone 'utc'))::date; $$;
create or replace function private.usage_day()
returns date language sql stable set search_path = ''
as $$ select (now() at time zone 'utc')::date; $$;

-- The AI pools of one account: [monthly limit, daily limit or null]. Plans from the demo checkout (free, while demo
-- payments are on) get a quarter of the AI pools: they spend real AI credit.
create or replace function private.usage_pool_limits(p_account uuid, p_pool text)
returns table (monthly integer, daily integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  lim jsonb := private.plan_limits(private.user_plan(p_account));
  demo boolean := coalesce((select a.provider = 'demo' from public.account_plans a where a.user_id = p_account), false)
                  and private.plan_rank(private.user_plan(p_account)) > 0;
  m integer;
  d integer;
begin
  if p_pool = 'text' then m := (lim ->> 'textCredits')::integer; d := (lim ->> 'textDaily')::integer;
  elsif p_pool = 'image' then m := (lim ->> 'images')::integer; d := (lim ->> 'imagesDaily')::integer;
  elsif p_pool = 'listen' then m := (lim ->> 'listenCredits')::integer; d := null;
  else raise exception 'Unknown pool.' using errcode = '22023';
  end if;
  if demo then
    m := m / 4;
    d := case when d is null then null else greatest(case when m > 0 then 1 else 0 end, d / 4) end;
  end if;
  return query select m, d;
end;
$$;
revoke all on function private.usage_pool_limits(uuid, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Counters
-- -----------------------------------------------------------------------------
-- window_kind 'month' (window_start = the 1st) or 'day' (window_start = that day). No foreign key to accounts'
-- campaigns, and the account row cascades only with the account itself: deleting content never refunds usage.
create table if not exists public.usage_counters (
  account_id   uuid not null references auth.users (id) on delete cascade,
  pool         text not null check (pool in ('text', 'image', 'listen')),
  window_kind  text not null check (window_kind in ('month', 'day')),
  window_start date not null,
  used         integer not null default 0 check (used >= 0),
  updated_at   timestamptz not null default now(),
  primary key (account_id, pool, window_kind, window_start)
);
revoke all on public.usage_counters from anon, authenticated;
grant select on public.usage_counters to authenticated;
alter table public.usage_counters enable row level security;
drop policy if exists "Usage counters: own" on public.usage_counters;
create policy "Usage counters: own" on public.usage_counters for select to authenticated using (account_id = (select auth.uid()));

-- One row per charged request. idempotency_key: a retried request is charged once.
create table if not exists public.usage_events (
  id              bigint generated always as identity primary key,
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 200),
  account_id      uuid not null references auth.users (id) on delete cascade,
  campaign_id     uuid,                      -- no foreign key on purpose: usage outlives the campaign
  pool            text not null check (pool in ('text', 'image', 'listen')),
  source          text not null check (char_length(source) between 1 and 40), -- e.g. foggy-assistant:chat
  reserved        integer not null check (reserved >= 0),
  amount          integer not null check (amount >= 0),
  settled         boolean not null default false,
  month_start     date not null,
  day_start       date not null,
  created_at      timestamptz not null default now(),
  settled_at      timestamptz
);
create index if not exists usage_events_account_month on public.usage_events (account_id, month_start);
create index if not exists usage_events_month on public.usage_events (month_start, pool);
revoke all on public.usage_events from anon, authenticated;
grant select on public.usage_events to authenticated;
alter table public.usage_events enable row level security;
drop policy if exists "Usage events: own" on public.usage_events;
create policy "Usage events: own" on public.usage_events for select to authenticated using (account_id = (select auth.uid()));

-- Adds p_delta to one counter (creating it), without any limit. Internal.
create or replace function private.usage_bump(p_account uuid, p_pool text, p_kind text, p_start date, p_delta integer)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.usage_counters (account_id, pool, window_kind, window_start, used)
  values (p_account, p_pool, p_kind, p_start, greatest(0, p_delta))
  on conflict (account_id, pool, window_kind, window_start)
  do update set used = greatest(0, public.usage_counters.used + p_delta), updated_at = now();
$$;
revoke all on function private.usage_bump(uuid, text, text, date, integer) from public, anon, authenticated;

-- Takes up to p_amount from the account's pool, at least p_min. When less than p_amount but at least p_min is left,
-- what is left is reserved (the request may then cost a little more than the pool held: settle records the real
-- cost; the next request is refused). Concurrency: each counter is changed by one conditional UPDATE, which locks the
-- row, so two simultaneous requests are counted one after the other and the second sees the first's charge.
-- Returns { ok, reserved, monthly, monthlyUsed, daily, dailyUsed, resetsOn } or { ok:false, reason: 'plan' |
-- 'monthly' | 'daily', … }. A key seen before returns its first answer again (a retry is not charged twice).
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
  prior public.usage_events%rowtype;
  reset_on date := (private.usage_month() + interval '1 month')::date;
begin
  if p_account is null or p_amount is null or p_amount < 1 or p_min is null or p_min < 1 or p_min > p_amount then
    raise exception 'Bad reservation.' using errcode = '22023';
  end if;
  select * into prior from public.usage_events where idempotency_key = p_key;
  if found then
    return jsonb_build_object('ok', true, 'reserved', prior.reserved, 'repeat', true, 'resetsOn', reset_on);
  end if;
  select * into lim from private.usage_pool_limits(p_account, p_pool);
  if coalesce(lim.monthly, 0) <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'plan', 'monthly', 0, 'resetsOn', reset_on);
  end if;
  insert into public.usage_counters (account_id, pool, window_kind, window_start) values (p_account, p_pool, 'month', mon) on conflict do nothing;
  if lim.daily is not null then
    insert into public.usage_counters (account_id, pool, window_kind, window_start) values (p_account, p_pool, 'day', dy) on conflict do nothing;
  end if;
  -- Lock the counters in a fixed order (month, then day) so concurrent requests can't deadlock.
  select c.used into m_used from public.usage_counters c where c.account_id = p_account and c.pool = p_pool and c.window_kind = 'month' and c.window_start = mon for update;
  if lim.daily is not null then
    select c.used into d_used from public.usage_counters c where c.account_id = p_account and c.pool = p_pool and c.window_kind = 'day' and c.window_start = dy for update;
  end if;
  take := least(p_amount, lim.monthly - m_used);
  if take < p_min then
    return jsonb_build_object('ok', false, 'reason', 'monthly', 'monthly', lim.monthly, 'monthlyUsed', m_used, 'daily', lim.daily, 'dailyUsed', d_used, 'resetsOn', reset_on);
  end if;
  if lim.daily is not null then
    take := least(take, lim.daily - d_used);
    if take < p_min then
      return jsonb_build_object('ok', false, 'reason', 'daily', 'monthly', lim.monthly, 'monthlyUsed', m_used, 'daily', lim.daily, 'dailyUsed', d_used, 'resetsOn', reset_on);
    end if;
    update public.usage_counters set used = used + take, updated_at = now()
     where account_id = p_account and pool = p_pool and window_kind = 'day' and window_start = dy;
  end if;
  update public.usage_counters set used = used + take, updated_at = now()
   where account_id = p_account and pool = p_pool and window_kind = 'month' and window_start = mon;
  insert into public.usage_events (idempotency_key, account_id, campaign_id, pool, source, reserved, amount, month_start, day_start)
  values (p_key, p_account, p_campaign, p_pool, left(coalesce(nullif(p_source, ''), 'unknown'), 40), take, take, mon, dy);
  return jsonb_build_object('ok', true, 'reserved', take, 'monthly', lim.monthly, 'monthlyUsed', m_used + take,
    'daily', lim.daily, 'dailyUsed', case when lim.daily is null then null else d_used + take end, 'resetsOn', reset_on);
end;
$$;
revoke all on function public.usage_reserve(uuid, text, integer, integer, text, text, uuid) from public, anon, authenticated;
grant execute on function public.usage_reserve(uuid, text, integer, integer, text, text, uuid) to service_role;

-- Replaces a reservation with what the request really cost (0 for a request that was never made). The difference is
-- added to (or given back to) the same month and day the reservation was taken from. Settling twice changes nothing.
-- Returns { ok, amount, monthly, monthlyUsed, daily, dailyUsed, resetsOn }.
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
begin
  if p_actual is null or p_actual < 0 then raise exception 'Bad amount.' using errcode = '22023'; end if;
  select * into e from public.usage_events where idempotency_key = p_key for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if not e.settled then
    delta := p_actual - e.reserved;
    if delta <> 0 then
      perform private.usage_bump(e.account_id, e.pool, 'month', e.month_start, delta);
      if exists (select 1 from public.usage_counters c where c.account_id = e.account_id and c.pool = e.pool and c.window_kind = 'day' and c.window_start = e.day_start) then
        perform private.usage_bump(e.account_id, e.pool, 'day', e.day_start, delta);
      end if;
    end if;
    update public.usage_events set amount = p_actual, settled = true, settled_at = now() where id = e.id;
    e.amount := p_actual;
  end if;
  select * into lim from private.usage_pool_limits(e.account_id, e.pool);
  return jsonb_build_object('ok', true, 'amount', e.amount, 'monthly', lim.monthly,
    'monthlyUsed', coalesce((select c.used from public.usage_counters c where c.account_id = e.account_id and c.pool = e.pool and c.window_kind = 'month' and c.window_start = private.usage_month()), 0),
    'daily', lim.daily,
    'dailyUsed', case when lim.daily is null then null else coalesce((select c.used from public.usage_counters c where c.account_id = e.account_id and c.pool = e.pool and c.window_kind = 'day' and c.window_start = private.usage_day()), 0) end,
    'resetsOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.usage_settle(text, integer) from public, anon, authenticated;
grant execute on function public.usage_settle(text, integer) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Foggie access: every plan; the allowances decide how much.
--    tier (kept for the website): Free 'foggie_free' · Adventurer 'foggie' · Dungeon Master and Guildmaster 'foggie_plus'.
-- -----------------------------------------------------------------------------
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
    'images', (lim ->> 'images')::integer > 0,
    'listen', (lim ->> 'listenCredits')::integer > 0,
    -- What the Edge Function checks before it may generate anything (the allowance is checked separately).
    'canGenerate', on_flag and (p_campaign is null or campaign_ok)
  );
end;
$$;
revoke all on function private.foggy_access(uuid, uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. What the signed-in person sees: plan, limits, usage this month and today, reset date
-- -----------------------------------------------------------------------------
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
    'resetsOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.my_entitlements() from public, anon;
grant execute on function public.my_entitlements() to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Admins (filled by hand by the owner in the SQL editor; nothing on the website can add one)
-- -----------------------------------------------------------------------------
create table if not exists public.app_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  note       text,
  created_at timestamptz not null default now()
);
revoke all on public.app_admins from anon, authenticated;
alter table public.app_admins enable row level security;

create or replace function private.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select uid is not null and exists (select 1 from public.app_admins a where a.user_id = uid); $$;
revoke all on function private.is_admin(uuid) from public, anon, authenticated;

-- The website asks only "am I an admin?" (to show the admin page link); every admin function checks again.
create or replace function public.am_i_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.is_admin(auth.uid()); $$;
revoke all on function public.am_i_admin() from public, anon;
grant execute on function public.am_i_admin() to authenticated;
