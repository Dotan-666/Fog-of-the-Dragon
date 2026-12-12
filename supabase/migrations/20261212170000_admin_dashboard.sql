-- =============================================================================
-- Admin dashboard (launch-readiness stage 8). PROPOSED: NOT APPLIED. Run only after the owner has reviewed it.
--
-- One read-only function, public.admin_overview(), for the admin page in the Dashboard (#admin). It answers only
-- for users listed in public.app_admins (filled by hand in the SQL editor; nothing on the website can add one):
-- everyone else, and visitors, get "Not available". It changes no data and adds no table.
--
-- It returns, for the current month (UTC):
--   capacity  the level and why, the forecast per plan (when the provider quota would run out), the transitions log
--   live      open meeting rooms and the people in them
--   tiers     per plan: people, Foggie credits / pictures / listening used with an ESTIMATED Gemini cost,
--             Logbook storage, Meeting time billed to the plan
--   payments  Paddle events by status, recent events, failed and stuck ones, subscriptions by plan and status
--
-- Estimated cost = (text credits + listening credits) x US$0.0005 + pictures x US$0.0336 (the figures of
-- supabase/functions/_shared/ai-cost.ts and docs/planning/pricing-economics.md). It is an estimate, not an invoice.
-- Email alerts are not included (a new service); the page shows its alerts on screen.
-- =============================================================================

create or replace function private.capacity_level_name(p_level integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['normal', 'watch', 'Free paused for new calls', 'Free and Adventurer paused for new calls',
                'Free, Adventurer and Dungeon Master paused for new calls',
                'no new calls (the monthly quota is nearly used)'])[greatest(0, least(5, coalesce(p_level, 0))) + 1];
$$;
revoke all on function private.capacity_level_name(integer) from public, anon, authenticated;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := now();
  per date := (date_trunc('month', now_ts at time zone 'utc'))::date;
  st public.capacity_state%rowtype;
  fc jsonb;
  plans text[] := private.capacity_tiers();
  out jsonb;
begin
  if not private.is_admin(auth.uid()) then
    raise exception 'Not available' using errcode = '42501';
  end if;

  select * into st from public.capacity_state;
  -- The stored forecast belongs to the month it was made in; a new month starts from a fresh look.
  fc := case when st.forecast is not null and st.period = per then st.forecast else private.capacity_forecast(now_ts) end;

  out := jsonb_build_object(
    'asOf', now_ts,
    'period', per,
    'capacity', jsonb_build_object(
      'level', coalesce(st.level, 0),
      'name', private.capacity_level_name(st.level),
      'pendingLevel', st.pending_level,
      'evaluatedAt', st.evaluated_at,
      'since', (select max(t.at) from public.capacity_transitions t),
      'why', (select t.reason from public.capacity_transitions t order by t.id desc limit 1),
      'forecast', fc,
      'snapshotsThisMonth', (select count(*) from public.capacity_snapshots s where s.period = per),
      'transitions', coalesce((
        select jsonb_agg(to_jsonb(x) order by x.at desc)
          from (select t.at, t.from_level as "from", t.to_level as "to", t.reason from public.capacity_transitions t order by t.id desc limit 30) x), '[]'::jsonb)),
    'live', jsonb_build_object(
      'rooms', (select count(*) from public.meeting_rooms r where r.status = 'open'),
      'people', (select count(*) from public.meeting_room_participants p join public.meeting_rooms r on r.id = p.room_id
                  where r.status = 'open' and p.status = 'joined'),
      'list', coalesce((
        select jsonb_agg(to_jsonb(x) order by x."openedAt")
          from (select r.id, c.name as campaign, r.opened_at as "openedAt",
                       private.plan_limits(private.billing_plan(c.owner_id)) ->> 'title' as plan,
                       (select count(*) from public.meeting_room_participants p where p.room_id = r.id and p.status = 'joined') as people
                  from public.meeting_rooms r join public.campaigns c on c.id = r.campaign_id
                 where r.status = 'open' order by r.opened_at limit 50) x), '[]'::jsonb)),
    'tiers', (
      with people as (
        select private.plan_rank(private.user_plan(u.id)) as rank, count(*) as n from auth.users u group by 1
      ), ai as (
        select private.plan_rank(private.user_plan(c.account_id)) as rank,
               count(distinct c.account_id) as accounts,
               coalesce(sum(c.used) filter (where c.pool = 'text'), 0) as txt,
               coalesce(sum(c.used) filter (where c.pool = 'image'), 0) as img,
               coalesce(sum(c.used) filter (where c.pool = 'listen'), 0) as lis
          from public.usage_counters c
         where c.window_kind = 'month' and c.window_start = per
         group by 1
      ), stor as (
        select private.plan_rank(private.user_plan(o.owner_id)) as rank, count(*) as owners,
               coalesce(sum(private.storage_used(o.owner_id)), 0)::bigint as bytes
          from (select distinct c.owner_id from public.campaigns c) o group by 1
      ), mt as (
        select private.plan_rank(private.billing_plan(m.owner_id)) as rank, count(distinct m.owner_id) as owners,
               coalesce(sum(m.voice_seconds), 0) as v, coalesce(sum(m.video_seconds), 0) as w
          from public.meeting_usage m where m.period = per group by 1
      )
      select jsonb_agg(jsonb_build_object(
               'plan', lim ->> 'title', 'rank', g.rank,
               'people', coalesce(p.n, 0),
               'aiPeople', coalesce(ai.accounts, 0),
               'textCredits', coalesce(ai.txt, 0), 'pictures', coalesce(ai.img, 0), 'listenCredits', coalesce(ai.lis, 0),
               'estimatedUsd', round(((coalesce(ai.txt, 0) + coalesce(ai.lis, 0)) * 0.0005 + coalesce(ai.img, 0) * 0.0336)::numeric, 2),
               'storageOwners', coalesce(stor.owners, 0), 'storageBytes', coalesce(stor.bytes, 0),
               'meetingOwners', coalesce(mt.owners, 0), 'voiceSeconds', coalesce(mt.v, 0), 'videoSeconds', coalesce(mt.w, 0))
             order by g.rank)
        from (select i - 1 as rank, private.plan_limits(plans[i]) as lim from generate_series(1, array_length(plans, 1)) i) g
        left join people p on p.rank = g.rank
        left join ai on ai.rank = g.rank
        left join stor on stor.rank = g.rank
        left join mt on mt.rank = g.rank),
    'payments', jsonb_build_object(
      'last30Days', coalesce((select jsonb_object_agg(s.status, s.n)
                                from (select e.status, count(*) as n from public.payment_events e
                                       where e.received_at > now_ts - interval '30 days' group by e.status) s), '{}'::jsonb),
      'failedLast7Days', (select count(*) from public.payment_events e where e.status = 'failed' and e.received_at > now_ts - interval '7 days'),
      'stuck', (select count(*) from public.payment_events e where e.status = 'received' and e.received_at < now_ts - interval '15 minutes'),
      'demoPayments', private.flag('demo_payments'),
      'recent', coalesce((
        select jsonb_agg(to_jsonb(x) order by x."receivedAt" desc)
          from (select e.event_id as id, e.event_type as type, e.status, e.result, e.attempts, e.received_at as "receivedAt"
                  from public.payment_events e order by e.received_at desc limit 25) x), '[]'::jsonb),
      'subscriptions', coalesce((
        select jsonb_agg(to_jsonb(x))
          from (select coalesce(a.provider, 'none') as provider, private.plan_limits(a.plan_id) ->> 'title' as plan, a.status, count(*) as n
                  from public.account_plans a group by 1, 2, 3 order by 1, 2, 3) x), '[]'::jsonb)));
  return out;
end;
$$;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;
