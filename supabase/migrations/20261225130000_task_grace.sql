-- =====================================================================================================================
-- Task grace for Gold Coins, and an exact ledger for clamped overruns (2026-12-25)
--
-- NOT APPLIED. Written for review; apply with `supabase db push` once the owner agrees. Safe to run twice. Nothing is
-- dropped except one CHECK constraint, which is re-created as a superset of itself (no row can fail it). No table,
-- column or row is removed. Until this file is applied, the Edge Functions fall back to public.usage_reserve (they
-- detect the missing function), which is the behaviour before this file: a clean stop BETWEEN calls.
--
-- The rule (owner, 2026-12-24): when the balance reaches 0 in the middle of a task, the single task in flight finishes;
-- calls after it are refused.
--
--   * One call is already covered by the existing functions: usage_reserve takes what is left (at least 1 unit) and
--     usage_settle never takes the balance below 0, so a call that starts with 1 unit left finishes, and the next call
--     is refused ("You have no Gold Coins left").
--   * A TASK is several calls the website sends with the same task id (Foggie writing an adventure: the cast, then
--     its chapters). This file lets the rest of such a task finish when the coins run out part-way through, within
--     hard bounds, and records every forgiven unit:
--       - the task must already have had at least one PAID call (it started while the account could pay);
--       - it must be younger than 6 hours;
--       - at most 10 grace calls and 300 units (15 Gold Coins, US$0.15 of AI time) per task;
--       - at most 3 tasks per calendar month (UTC) may use grace per account (US$0.45 a month at most);
--       - only the text pool, and only when the refusal is "no coins / no allowance left" (reason 'plan' or 'monthly');
--         a daily cap is never overridden;
--       - a call without a task id behaves exactly as before.
--   * Every grace call is a normal usage_events row (grace = true, task_id set) and its real cost is written to the
--     ledger at settle time as reason 'grace', delta 0, forgiven = units. The balance never goes below 0.
--
-- The ledger fix: usage_settle used to write the FULL overrun to the ledger even when the balance was clamped at 0, so
-- the ledger and the balance disagreed. It now writes what was really taken (delta) and what was forgiven (forgiven).
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Tasks, and the columns that record grace
-- ---------------------------------------------------------------------------------------------------------------------
create table if not exists public.usage_tasks (
  account_id   uuid not null references auth.users (id) on delete cascade,
  task_id      text not null check (task_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  pool         text not null check (pool in ('text', 'image', 'listen')),
  source       text not null default 'unknown' check (char_length(source) between 1 and 40),
  started_at   timestamptz not null default now(),
  last_at      timestamptz not null default now(),
  paid_calls   integer not null default 0 check (paid_calls >= 0),
  grace_calls  integer not null default 0 check (grace_calls >= 0),
  grace_units  integer not null default 0 check (grace_units >= 0),
  primary key (account_id, task_id)
);
create index if not exists usage_tasks_grace_month on public.usage_tasks (account_id, started_at) where grace_calls > 0;
revoke all on public.usage_tasks from anon, authenticated;
grant select on public.usage_tasks to authenticated;
alter table public.usage_tasks enable row level security;
drop policy if exists "Usage tasks: own" on public.usage_tasks;
create policy "Usage tasks: own" on public.usage_tasks for select to authenticated using (account_id = (select auth.uid()));

alter table public.usage_events add column if not exists task_id text;
alter table public.usage_events add column if not exists grace boolean not null default false;
alter table public.foggie_credit_ledger add column if not exists forgiven integer not null default 0 check (forgiven >= 0);

-- 'grace' joins the ledger reasons (a superset of the old list: every existing row still passes).
alter table public.foggie_credit_ledger drop constraint if exists foggie_credit_ledger_reason_check;
alter table public.foggie_credit_ledger add constraint foggie_credit_ledger_reason_check
  check (reason in ('purchase', 'spend', 'settle', 'revoke', 'adjust', 'grant', 'reward', 'grace'));

-- The bounds, in one place (the Edge Functions and tests/coin-grace.test.mjs use the same numbers).
create or replace function private.task_grace_limits()
returns table (max_calls integer, max_units integer, tasks_per_month integer, max_age interval)
language sql immutable set search_path = ''
as $$ select 10, 300, 3, interval '6 hours' $$;
revoke all on function private.task_grace_limits() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Reserve with a task id
--    Same arguments as usage_reserve plus p_task; same answers, plus 'task', 'grace' (true when this call is forgiven)
--    and, on a grace call, 'graceCallsLeft' / 'graceUnitsLeft'. A refusal is usage_reserve's own refusal, unchanged.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.usage_reserve_task(p_account uuid, p_pool text, p_amount integer, p_min integer, p_key text, p_source text, p_campaign uuid default null, p_task text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  t public.usage_tasks%rowtype;
  prior public.usage_events%rowtype;
  lim record;
  used_tasks integer;
  mon date := private.usage_month();
begin
  -- No task (or a malformed one): exactly the old behaviour.
  if p_task is null or p_task !~ '^[A-Za-z0-9_-]{8,64}$' then
    return public.usage_reserve(p_account, p_pool, p_amount, p_min, p_key, p_source, p_campaign);
  end if;
  if p_account is null or p_amount is null or p_amount < 1 or p_min is null or p_min < 1 or p_min > p_amount then
    raise exception 'Bad reservation.' using errcode = '22023';
  end if;
  -- A retried request answers as the first time (charged once, forgiven once).
  select * into prior from public.usage_events where idempotency_key = p_key;
  if found then
    return jsonb_build_object('ok', true, 'reserved', prior.reserved, 'repeat', true, 'fromPack', prior.pack_units > 0, 'grace', prior.grace, 'task', prior.task_id,
      'resetsOn', (private.usage_month() + interval '1 month')::date);
  end if;

  -- The task row is locked FIRST, always (then usage_reserve locks the counters and the balance), so two calls of the
  -- same task are serialized and can't deadlock.
  insert into public.usage_tasks (account_id, task_id, pool, source) values (p_account, p_task, p_pool, left(coalesce(nullif(p_source, ''), 'unknown'), 40))
  on conflict (account_id, task_id) do nothing;
  select * into t from public.usage_tasks where account_id = p_account and task_id = p_task for update;
  if t.pool <> p_pool then
    -- A task id belongs to one pool; reused for another pool it is treated as no task.
    return public.usage_reserve(p_account, p_pool, p_amount, p_min, p_key, p_source, p_campaign);
  end if;

  r := public.usage_reserve(p_account, p_pool, p_amount, p_min, p_key, p_source, p_campaign);
  if coalesce((r->>'ok')::boolean, false) then
    update public.usage_tasks set paid_calls = paid_calls + 1, last_at = now() where account_id = p_account and task_id = p_task;
    update public.usage_events set task_id = p_task where idempotency_key = p_key;
    return r || jsonb_build_object('task', p_task, 'grace', false);
  end if;

  -- Refused. Grace only within the bounds (see the header).
  select * into lim from private.task_grace_limits();
  if p_pool <> 'text'
     or coalesce(r->>'reason', '') not in ('plan', 'monthly')
     or t.paid_calls < 1
     or t.started_at < now() - lim.max_age
     or t.grace_calls >= lim.max_calls
     or t.grace_units + p_amount > lim.max_units then
    return r || jsonb_build_object('task', p_task, 'grace', false);
  end if;
  if t.grace_calls = 0 then
    -- One account's first grace calls run one at a time, so two tasks started together can't both pass the monthly count.
    perform pg_advisory_xact_lock(hashtext('task_grace:' || p_account::text));
    select count(*) into used_tasks from public.usage_tasks
     where account_id = p_account and grace_calls > 0 and started_at >= mon and task_id <> p_task;
    if used_tasks >= lim.tasks_per_month then
      return r || jsonb_build_object('task', p_task, 'grace', false);
    end if;
  end if;

  insert into public.usage_events (idempotency_key, account_id, campaign_id, pool, source, reserved, amount, month_start, day_start, pack_units, task_id, grace)
  values (p_key, p_account, p_campaign, p_pool, left(coalesce(nullif(p_source, ''), 'unknown'), 40), p_amount, p_amount, mon, private.usage_day(), 0, p_task, true);
  update public.usage_tasks set grace_calls = grace_calls + 1, grace_units = grace_units + p_amount, last_at = now()
   where account_id = p_account and task_id = p_task;
  return (r - 'reason') || jsonb_build_object('ok', true, 'reserved', p_amount, 'fromPack', false, 'grace', true, 'task', p_task,
    'graceCallsLeft', lim.max_calls - t.grace_calls - 1, 'graceUnitsLeft', lim.max_units - t.grace_units - p_amount);
end;
$$;
revoke all on function public.usage_reserve_task(uuid, text, integer, integer, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.usage_reserve_task(uuid, text, integer, integer, text, text, uuid, text) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Settle (same arguments and answers as 20261223130000_foggie_credit_packs.sql, plus 'grace' and 'forgiven')
--    * a grace call: nothing is taken; the real cost is recorded as forgiven (ledger reason 'grace', delta 0) and the
--      task's grace_units become the real total;
--    * a pack call: the ledger now records what was really taken from the balance and what was forgiven when an
--      overrun met an empty balance (it used to record the whole overrun);
--    * an allowance call: unchanged.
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
  bal integer;
  taken integer := 0;
  forgiven integer := 0;
begin
  if p_actual is null or p_actual < 0 then raise exception 'Bad amount.' using errcode = '22023'; end if;
  select * into e from public.usage_events where idempotency_key = p_key for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if not e.settled then
    delta := p_actual - e.reserved;
    if e.grace then
      forgiven := p_actual;
      update public.usage_tasks set grace_units = greatest(0, grace_units + delta), last_at = now()
       where account_id = e.account_id and task_id = e.task_id;
      if p_actual > 0 then
        insert into public.foggie_credit_ledger (account_id, delta, reason, ref, forgiven) values (e.account_id, 0, 'grace', p_key, p_actual);
      end if;
    elsif delta <> 0 and e.pack_units > 0 then
      -- Paid from Gold Coins: give back what wasn't used, or take the overrun (never below zero; the rest is forgiven).
      rate := coalesce(private.credit_pack_rate(e.pool), 1);
      insert into public.foggie_credit_balance (account_id) values (e.account_id) on conflict do nothing;
      select b.credits into bal from public.foggie_credit_balance b where b.account_id = e.account_id for update;
      if delta > 0 then
        taken := least(delta * rate, bal);
        forgiven := delta * rate - taken;
      else
        taken := delta * rate; -- negative: a refund
      end if;
      update public.foggie_credit_balance set credits = credits - taken, updated_at = now() where account_id = e.account_id;
      insert into public.foggie_credit_ledger (account_id, delta, reason, ref, forgiven) values (e.account_id, -taken, 'settle', p_key, forgiven);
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
  return jsonb_build_object('ok', true, 'amount', e.amount, 'fromPack', e.pack_units > 0, 'grace', e.grace, 'forgiven', forgiven,
    'credits', private.credit_balance(e.account_id),
    'monthly', lim.monthly,
    'monthlyUsed', coalesce((select c.used from public.usage_counters c where c.account_id = e.account_id and c.pool = e.pool and c.window_kind = 'month' and c.window_start = private.usage_month()), 0),
    'daily', lim.daily,
    'dailyUsed', case when lim.daily is null then null else coalesce((select c.used from public.usage_counters c where c.account_id = e.account_id and c.pool = e.pool and c.window_kind = 'day' and c.window_start = private.usage_day()), 0) end,
    'resetsOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.usage_settle(text, integer) from public, anon, authenticated;
grant execute on function public.usage_settle(text, integer) to service_role;
