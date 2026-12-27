-- =====================================================================================================================
-- Retire the last Mimic Hunt fields (2026-12-27)
--
-- WRITTEN, NOT APPLIED: the owner applies it (supabase db push) after saying yes. It runs after
-- 20261225120000_tiers_supporter_cosmetics.sql and keeps that file's my_entitlements() answer, minus one field.
--
-- The Mimic Hunt game was removed from the site (no page, script or Edge Function reads these; checked 2026-12-27 with a
-- search of JS/, Pages/, supabase/functions/ and tests/). What is left in the database:
--   1. 'mimicClaimed' in public.my_entitlements(): dropped from the answer. Every other field is unchanged.
--   2. public.claim_mimic_reward(): dropped (it already answered 'retired' since 20261225120000; nothing calls it).
-- Past ledger rows with reason 'reward' and ref 'mimic:...' stay: they are the history of coins people received.
-- Safe to run twice.
-- =====================================================================================================================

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
    'resetsOn', (private.usage_month() + interval '1 month')::date);
end;
$$;
revoke all on function public.my_entitlements() from public, anon;
grant execute on function public.my_entitlements() to authenticated;

drop function if exists public.claim_mimic_reward();
