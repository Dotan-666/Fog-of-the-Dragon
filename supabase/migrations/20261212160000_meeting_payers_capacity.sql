-- =============================================================================
-- Fog of the Dragon — Meeting in the Fog: who pays, and capacity priority (launch readiness, stage 6; owner 2026-12-11)
--
-- No LiveKit change of any kind: no provider, plan, configuration, credential or webhook change. Everything here reads
-- what the existing meter already measures (public.meeting_usage, filled from LiveKit's participant list every minute).
--
-- 1. Who pays (owner decision D1: "audio is the campaign, video is for each person's tier")
--    * Voice: the campaign owner's pool. EVERY connected second counts against it, video included ("video is a subset
--      of voice"): voice used = voice_seconds + video_seconds of the owner's campaigns.
--    * Video: each person's own plan (Free 0 h, Adventurer 0 h, Dungeon Master 15 h, Guildmaster 30 h a month). A second
--      is billed as video only while that person receives a camera AND their own plan has video time left; otherwise it
--      is voice. Someone without video time gets no camera in their token and their browser stops receiving cameras.
--    * Existing rows this month keep their meaning (voice_seconds / video_seconds per person); only the sums change.
-- 2. Capacity (LiveKit Build: 5,000 participant-minutes and 50 GB a month for the whole account, a hard cap)
--    * Every 15 minutes (pg_cron) a snapshot: minutes used, estimated GB, open rooms, connected people, minutes per tier
--      of the plan that pays (the campaign owner's).
--    * Forecast: each tier's rate over the last 7 days × the time left in the month × 1.15, against a budget of 90% of
--      the quota (4,500 minutes, 45 GB). The level is the smallest that keeps the forecast inside the budget:
--        0 normal · 1 watch (forecast above 80%: no effect) · 2 Free paused for new calls · 3 + Adventurer
--        · 4 + Dungeon Master · 5 measured use ≥ 95%: no new calls for anyone.
--      Measured use ≥ 90% (the budget itself) is at least level 4 at once, ≥ 95% level 5, whatever the forecast says.
--    * Stability: up only after 2 evaluations in a row agree (30 min; level 5 at once); down only after 6 hours of a safe
--      forecast, one level at a time; back to 0 on the 1st. Every change is logged in capacity_transitions.
--    * Only NEW joins are refused. A call already running is never ended by this, and someone who was in the room in
--      the last 10 minutes is let back in (reconnect). With a safe forecast (levels 0 and 1) nothing changes for anyone.
--    * The old "end every call at 98%" is gone: at 95% the call shows a warning instead (owner decision D6).
--
-- Additive: one column added, three tables added, functions replaced in place. Safe to run twice.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Pools
-- -----------------------------------------------------------------------------
alter table public.meeting_room_participants add column if not exists video_blocked boolean not null default false;

-- A person's own video time this month (their plan), across every campaign they are in.
create or replace function private.meeting_video(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with lim as (select s.video_seconds from private.meeting_plan_seconds(private.user_plan(p_user)) s),
       used as (select coalesce(sum(u.video_seconds), 0)::bigint as video from public.meeting_usage u
                 where u.user_id = p_user and u.period = private.meeting_period())
  select jsonb_build_object('videoAllowed', lim.video_seconds, 'videoUsed', used.video, 'videoLeft', greatest(0, lim.video_seconds - used.video))
    from lim, used;
$$;
revoke all on function private.meeting_video(uuid) from public, anon, authenticated;

-- The campaign owner's pool: voice counts every second (voice + video). The video fields are the owner's own video.
create or replace function private.meeting_pool(p_owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with plan as (select private.user_plan(p_owner) as id),
       lim as (select s.voice_seconds from plan, private.meeting_plan_seconds(plan.id) s),
       used as (select coalesce(sum(u.voice_seconds + u.video_seconds), 0)::bigint as voice
                  from public.meeting_usage u where u.owner_id = p_owner and u.period = private.meeting_period())
  select jsonb_build_object(
    'plan', plan.id,
    'voiceAllowed', lim.voice_seconds, 'voiceUsed', used.voice, 'voiceLeft', greatest(0, lim.voice_seconds - used.voice),
    'partyCap', private.meeting_party_cap(plan.id),
    'resetsOn', (private.meeting_period() + interval '1 month')::date) || private.meeting_video(p_owner)
  from plan, lim, used;
$$;
revoke all on function private.meeting_pool(uuid) from public, anon, authenticated;

-- Whole-account use against the provider's quota (GB is an estimate: the free plan reports no usage we can read).
create or replace function private.meeting_provider_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with t as (select coalesce(sum(voice_seconds), 0)::numeric as v, coalesce(sum(video_seconds), 0)::numeric as w
               from public.meeting_usage where period = private.meeting_period())
  select jsonb_build_object(
    'minutes', round((t.v + t.w) / 60),
    'gbEstimate', round((t.v / 3600 * 0.135 + t.w / 3600 * 0.72)::numeric, 2),
    'minuteCap', 5000, 'gbCap', 50,
    'atBudget', (t.v + t.w) / 60 >= 4500 or (t.v / 3600 * 0.135 + t.w / 3600 * 0.72) >= 45,
    'warning', (t.v + t.w) / 60 >= 4750 or (t.v / 3600 * 0.135 + t.w / 3600 * 0.72) >= 47.5)
  from t;
$$;
revoke all on function private.meeting_provider_state() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Capacity: snapshots, state, transitions
-- -----------------------------------------------------------------------------
create table if not exists public.capacity_snapshots (
  id           bigint generated always as identity primary key,
  at           timestamptz not null,
  period       date not null,
  minutes_used numeric not null,                    -- measured (participant-minutes this month)
  gb_estimate  numeric not null,                    -- an estimate, labelled as such
  open_rooms   integer not null default 0,
  connected    integer not null default 0,          -- people seen in a call in the last 3 minutes
  tiers        jsonb not null default '{}'::jsonb,  -- this month so far, per paying tier: { plan: { voice, video } } seconds
  deltas       jsonb not null default '{}'::jsonb   -- since the previous snapshot, same shape
);
create index if not exists capacity_snapshots_at on public.capacity_snapshots (at desc);

create table if not exists public.capacity_state (
  id            boolean primary key default true check (id),
  period        date not null,
  level         integer not null default 0 check (level between 0 and 5),
  pending_level integer check (pending_level between 0 and 5),   -- a higher level seen once, waiting for a second look
  safe_since    timestamptz,                                    -- the forecast has allowed a lower level since then
  evaluated_at  timestamptz,
  forecast      jsonb
);

create table if not exists public.capacity_transitions (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  from_level integer not null,
  to_level   integer not null,
  reason     text not null,
  numbers    jsonb not null default '{}'::jsonb
);
create index if not exists capacity_transitions_at on public.capacity_transitions (at desc);

revoke all on public.capacity_snapshots, public.capacity_state, public.capacity_transitions from anon, authenticated;
alter table public.capacity_snapshots enable row level security;     -- no policies: the admin dashboard (stage 8) reads
alter table public.capacity_state enable row level security;         -- them through admin-only functions
alter table public.capacity_transitions enable row level security;

-- Tiers in priority order (the plan that pays: the campaign owner's; a demo-checkout plan counts only while demo
-- payments are on).
create or replace function private.capacity_tiers()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['warlord', 'dungeon-master', 'fogger-of-the-dragons', 'guildmaster']; $$;

-- Is a paying tier (rank 0 Free … 3 Guildmaster) paused for new calls at this level?
create or replace function private.capacity_blocks(p_rank integer, p_level integer)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_level >= 5 or (p_level between 2 and 4 and p_rank <= p_level - 2); $$;

create or replace function private.capacity_snapshot(p_now timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  per date := (date_trunc('month', p_now at time zone 'utc'))::date;
  cum jsonb := '{}'::jsonb;
  del jsonb := '{}'::jsonb;
  prev public.capacity_snapshots%rowtype;
  t text;
  v numeric;
  w numeric;
  pv numeric;
  pw numeric;
  tv numeric := 0;
  tw numeric := 0;
begin
  select * into prev from public.capacity_snapshots where at < p_now order by at desc limit 1;
  foreach t in array private.capacity_tiers() loop
    select coalesce(sum(u.voice_seconds), 0), coalesce(sum(u.video_seconds), 0) into v, w
      from public.meeting_usage u
     where u.period = per and coalesce(private.billing_plan(u.owner_id), 'warlord') = t;
    tv := tv + v; tw := tw + w;
    cum := cum || jsonb_build_object(t, jsonb_build_object('voice', v, 'video', w));
    if prev.id is not null and prev.period = per then
      pv := coalesce((prev.tiers -> t ->> 'voice')::numeric, 0);
      pw := coalesce((prev.tiers -> t ->> 'video')::numeric, 0);
      del := del || jsonb_build_object(t, jsonb_build_object('voice', greatest(0, v - pv), 'video', greatest(0, w - pw)));
    elsif prev.id is not null then
      del := del || jsonb_build_object(t, jsonb_build_object('voice', v, 'video', w));   -- a new month: use since the 1st
    else
      -- The very first snapshot (e.g. deployed mid-month) is only a baseline: the month so far is not a 15-minute rate.
      del := del || jsonb_build_object(t, jsonb_build_object('voice', 0, 'video', 0));
    end if;
  end loop;
  insert into public.capacity_snapshots (at, period, minutes_used, gb_estimate, open_rooms, connected, tiers, deltas)
  values (p_now, per, round((tv + tw) / 60, 1), round(tv / 3600 * 0.135 + tw / 3600 * 0.72, 2),
          (select count(*) from public.meeting_rooms r where r.status = 'open'),
          (select count(*) from public.meeting_room_participants p where p.status = 'joined' and p.last_seen_at > p_now - interval '3 minutes'),
          cum, del);
  delete from public.capacity_snapshots where at < p_now - interval '120 days';
end;
$$;

-- The forecast at p_now: rates per tier over the last 7 days, projections per level, and the level that fits.
create or replace function private.capacity_forecast(p_now timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  per date := (date_trunc('month', p_now at time zone 'utc'))::date;
  first_at timestamptz;
  win numeric;
  left_s numeric := greatest(0, extract(epoch from ((per + interval '1 month') at time zone 'utc') - p_now));
  used_v numeric;
  used_w numeric;
  used_min numeric;
  used_gb numeric;
  rates jsonb := '{}'::jsonb;
  proj jsonb := '{}'::jsonb;
  t text;
  i integer;
  rv numeric;
  rw numeric;
  lvl integer;
  pm numeric;
  pg numeric;
  target integer := null;
  all_min numeric;
  all_gb numeric;
  rate_total numeric := 0;
  out_at timestamptz := null;
begin
  select coalesce(sum(voice_seconds), 0), coalesce(sum(video_seconds), 0) into used_v, used_w from public.meeting_usage where period = per;
  used_min := (used_v + used_w) / 60;
  used_gb := used_v / 3600 * 0.135 + used_w / 3600 * 0.72;
  select min(at) into first_at from public.capacity_snapshots where at <= p_now;
  win := greatest(900, extract(epoch from p_now - greatest(p_now - interval '7 days', coalesce(first_at, p_now))));
  i := 0;
  foreach t in array private.capacity_tiers() loop
    select coalesce(sum((s.deltas -> t ->> 'voice')::numeric), 0), coalesce(sum((s.deltas -> t ->> 'video')::numeric), 0) into rv, rw
      from public.capacity_snapshots s where s.at > p_now - interval '7 days' and s.at <= p_now;
    rates := rates || jsonb_build_object(t, jsonb_build_object('rank', i, 'voicePerSec', rv / win, 'videoPerSec', rw / win,
      'minutesPerDay', round((rv + rw) / win * 86400 / 60, 1)));
    rate_total := rate_total + (rv + rw) / win;
    i := i + 1;
  end loop;
  foreach lvl in array array[0, 2, 3, 4] loop
    pm := used_min; pg := used_gb;
    foreach t in array private.capacity_tiers() loop
      if not private.capacity_blocks((rates -> t ->> 'rank')::integer, lvl) then
        pm := pm + ((rates -> t ->> 'voicePerSec')::numeric + (rates -> t ->> 'videoPerSec')::numeric) * left_s / 60 * 1.15;
        pg := pg + ((rates -> t ->> 'voicePerSec')::numeric * 0.135 + (rates -> t ->> 'videoPerSec')::numeric * 0.72) / 3600 * left_s * 1.15;
      end if;
    end loop;
    proj := proj || jsonb_build_object(lvl::text, jsonb_build_object('minutes', round(pm), 'gb', round(pg, 1)));
    if lvl = 0 then all_min := pm; all_gb := pg; end if;
    if target is null and pm <= 4500 and pg <= 45 then target := lvl; end if;
  end loop;
  target := coalesce(target, 4);
  if target = 0 and (all_min > 4000 or all_gb > 40) then target := 1; end if;
  if used_min >= 4500 or used_gb >= 45 then target := greatest(target, 4); end if;
  if used_min >= 4750 or used_gb >= 47.5 then target := 5; end if;
  if rate_total > 0 and used_min < 5000 then
    out_at := p_now + make_interval(secs => ((5000 - used_min) * 60 / rate_total)::double precision);
  end if;
  return jsonb_build_object(
    'at', p_now, 'period', per, 'usedMinutes', round(used_min), 'usedGbEstimate', round(used_gb, 2),
    'budgetMinutes', 4500, 'budgetGb', 45, 'quotaMinutes', 5000, 'quotaGb', 50, 'margin', 1.15,
    'windowHours', round(win / 3600, 1), 'hoursLeft', round(left_s / 3600, 1),
    'rates', rates, 'projected', proj, 'target', target,
    'runsOutAt', case when out_at is not null and out_at < (per + interval '1 month') at time zone 'utc' then out_at end);
end;
$$;

-- The level a join is checked against: the stored level, but never below what measured use already requires.
create or replace function private.capacity_level_now()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    coalesce((select s.level from public.capacity_state s where s.period = private.meeting_period()), 0),
    case when (private.meeting_provider_state() ->> 'warning')::boolean then 5
         when (private.meeting_provider_state() ->> 'atBudget')::boolean then 4 else 0 end);
$$;

create or replace function private.capacity_log(p_from integer, p_to integer, p_reason text, p_numbers jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.capacity_transitions (from_level, to_level, reason, numbers)
  values (p_from, p_to, left(p_reason, 500), jsonb_build_object('usedMinutes', p_numbers -> 'usedMinutes', 'usedGbEstimate', p_numbers -> 'usedGbEstimate',
          'projected', p_numbers -> 'projected', 'rates', p_numbers -> 'rates', 'hoursLeft', p_numbers -> 'hoursLeft'));
$$;

-- Every 15 minutes: snapshot → forecast → level, with hysteresis. Returns { level, target, changed }.
create or replace function private.capacity_evaluate(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  per date := (date_trunc('month', p_now at time zone 'utc'))::date;
  s public.capacity_state%rowtype;
  f jsonb;
  target integer;
  nl integer;
  why text := null;
  names text[] := array['normal', 'watch', 'Free paused for new calls', 'Free and Adventurer paused for new calls',
                        'Free, Adventurer and Dungeon Master paused for new calls', 'no new calls (the monthly quota is nearly used)'];
begin
  perform pg_advisory_xact_lock(hashtext('capacity_evaluate'));
  insert into public.capacity_state (id, period) values (true, per) on conflict (id) do nothing;
  select * into s from public.capacity_state where id for update;
  if s.period <> per then
    if s.level <> 0 then perform private.capacity_log(s.level, 0, 'A new month: every pool and the provider quota start again.', '{}'::jsonb); end if;
    s.level := 0; s.pending_level := null; s.safe_since := null; s.period := per;
  end if;
  perform private.capacity_snapshot(p_now);
  f := private.capacity_forecast(p_now);
  target := (f ->> 'target')::integer;
  nl := s.level;
  if target = 5 and s.level < 5 then
    nl := 5;
    why := 'Measured use reached 95% of the monthly quota (' || (f ->> 'usedMinutes') || ' min, about ' || (f ->> 'usedGbEstimate') || ' GB).';
    s.pending_level := null; s.safe_since := null;
  elsif target > s.level then
    s.safe_since := null;
    if s.pending_level is not null and s.pending_level > s.level then
      nl := least(s.pending_level, target);
      why := 'Two forecasts in a row exceed the safe budget (90% of the quota, with a 15% margin) unless ' || names[nl + 1] || ': '
             || coalesce(f -> 'projected' -> '0' ->> 'minutes', '?') || ' min forecast with everyone allowed.';
      s.pending_level := null;
    else
      s.pending_level := target;
    end if;
  elsif target < s.level then
    s.pending_level := null;
    if s.safe_since is null then
      s.safe_since := p_now;
    elsif p_now - s.safe_since >= interval '6 hours' then
      nl := s.level - 1;
      why := 'The forecast has stayed safe at a lower level for 6 hours: one step down.';
      s.safe_since := p_now;
    end if;
  else
    s.pending_level := null; s.safe_since := null;
  end if;
  if nl <> s.level then
    perform private.capacity_log(s.level, nl, why, f);
  end if;
  update public.capacity_state set period = s.period, level = nl, pending_level = s.pending_level, safe_since = s.safe_since,
    evaluated_at = p_now, forecast = f where id;
  return jsonb_build_object('level', nl, 'target', target, 'changed', nl <> s.level);
end;
$$;

revoke all on function private.capacity_tiers(), private.capacity_blocks(integer, integer), private.capacity_snapshot(timestamptz),
  private.capacity_forecast(timestamptz), private.capacity_level_now(), private.capacity_log(integer, integer, text, jsonb),
  private.capacity_evaluate(timestamptz) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. What the call shows, and joining
-- -----------------------------------------------------------------------------
-- The campaign's voice time (paid by its owner), my own video time, and whether new calls are paused for this campaign.
create or replace function public.meeting_allowance(p_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner uuid;
  lvl integer;
begin
  if not (private.is_campaign_owner(p_campaign) or private.is_active_campaign_member(p_campaign)) then
    raise exception 'Campaign not found.' using errcode = '42501';
  end if;
  select c.owner_id into owner from public.campaigns c where c.id = p_campaign;
  lvl := private.capacity_level_now();
  return private.meeting_pool(owner) || private.meeting_video(auth.uid())
    || jsonb_build_object('providerBusy', private.capacity_blocks(private.plan_rank(private.billing_plan(owner)), lvl),
                          'providerWarning', (private.meeting_provider_state() ->> 'warning')::boolean);
end;
$$;
revoke all on function public.meeting_allowance(uuid) from public, anon;
grant execute on function public.meeting_allowance(uuid) to authenticated;

create or replace function public.meeting_join_grant(p_room uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.meeting_rooms%rowtype;
  me uuid := auth.uid();
  is_dm boolean;
  who text;
  owner uuid;
  pool jsonb;
  mine jsonb;
  video boolean;
  lvl integer;
  paying text;
  back boolean;
begin
  select * into r from public.meeting_rooms where id = p_room for update;
  -- Same answer for "doesn't exist" and "not your campaign": room ids can't be probed.
  if not found or me is null or not (private.is_campaign_owner(r.campaign_id) or private.is_active_campaign_member(r.campaign_id)) then
    raise exception 'Room not found.' using errcode = '42501';
  end if;
  if not private.campaign_is_active(r.campaign_id) then
    raise exception 'This campaign is archived.' using errcode = 'P0001';
  end if;
  if r.status <> 'open' then
    raise exception 'The room isn''t open.' using errcode = 'P0001';
  end if;
  select c.owner_id into owner from public.campaigns c where c.id = r.campaign_id;
  -- Capacity priority: only new joins. Someone who was in this room in the last 10 minutes is reconnecting.
  lvl := private.capacity_level_now();
  paying := private.billing_plan(owner);
  if private.capacity_blocks(private.plan_rank(paying), lvl) then
    select exists (select 1 from public.meeting_room_participants p where p.room_id = p_room and p.user_id = me
                    and (p.status = 'joined' or p.left_at > now() - interval '10 minutes')) into back;
    if not back then
      if lvl >= 5 then
        raise exception 'Meeting in the Fog has nearly reached this month''s limit, so no new calls can start. Calls already running continue. It opens again on the 1st.' using errcode = 'P0001';
      end if;
      raise exception 'Meeting in the Fog is in high demand right now. During busy periods, calls are opened by plan priority, and this campaign''s plan (%) is paused for new calls. It opens again when demand drops or on the 1st. Higher plans get higher priority, but they aren''t guaranteed.',
        private.plan_limits(paying) ->> 'title' using errcode = 'P0001';
    end if;
  end if;
  pool := private.meeting_pool(owner);
  if (pool ->> 'voiceLeft')::bigint <= 0 then
    raise exception 'This campaign''s Meeting time for the month is used up. It resets on %.', pool ->> 'resetsOn' using errcode = 'P0001';
  end if;
  -- Video: my own plan's video time (and the campaign still has voice, which video also uses).
  mine := private.meeting_video(me);
  video := (mine ->> 'videoLeft')::bigint > 0;
  if r.grace_until is not null then
    update public.meeting_rooms set grace_until = null where id = p_room;   -- a refilled pool lifts an earlier grace period
  end if;
  is_dm := private.is_campaign_owner(r.campaign_id);
  insert into public.meeting_room_participants (room_id, campaign_id, user_id, role, video_blocked)
  values (p_room, r.campaign_id, me, case when is_dm then 'dm' else 'player' end, not video)
  on conflict (room_id, user_id) do update
    set status = 'joined', left_at = null, last_seen_at = now(), video_blocked = not video,
        joins = public.meeting_room_participants.joins + case when public.meeting_room_participants.status = 'left' then 1 else 0 end;
  select left(coalesce(nullif(btrim(p.display_name), ''), p.username, 'Adventurer'), 60) into who from public.profiles p where p.id = me;
  return jsonb_build_object('roomId', r.id, 'campaignId', r.campaign_id, 'providerRoom', r.provider_room, 'provider', r.provider,
    'title', r.title, 'role', case when is_dm then 'dm' else 'player' end, 'name', coalesce(who, 'Adventurer'), 'userId', me,
    'video', video, 'partyCap', (pool ->> 'partyCap')::integer,
    'allowance', pool || mine || jsonb_build_object('providerWarning', (private.meeting_provider_state() ->> 'warning')::boolean));
end;
$$;
revoke all on function public.meeting_join_grant(uuid) from public, anon;
grant execute on function public.meeting_join_grant(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Metering: voice to the campaign owner, video to each person's own plan; no provider hard stop
-- -----------------------------------------------------------------------------
-- p_present: [{ "userId": uuid, "video": boolean }] — who LiveKit says is connected and whether they receive a camera.
-- Returns { actions, removeUser, pool, people: [{ userId, video, videoLeft }], blockVideo: [userId], graceUntil,
--           providerWarning, videoBlocked }.
-- Actions: 'skip' · 'block_video' (blockVideo lost their video time: take their camera away) · 'grace' · 'end' (the
-- campaign's own voice time: grace over) · 'remove_alone' · 'closed_empty'. Capacity never ends a running call.
create or replace function public.meeting_meter_apply(p_room uuid, p_present jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.meeting_rooms%rowtype;
  owner uuid;
  delta integer;
  n integer;
  item jsonb;
  uid uuid;
  pool jsonb;
  mine jsonb;
  allowed boolean;
  had boolean;
  acts text[] := '{}';
  lone uuid := null;
  people jsonb := '[]'::jsonb;
  blocked jsonb := '[]'::jsonb;
  warn boolean;
begin
  if jsonb_typeof(coalesce(p_present, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_present, '[]'::jsonb)) > 60 then
    raise exception 'Bad participant list.' using errcode = '22023';
  end if;
  select * into r from public.meeting_rooms where id = p_room for update;
  if not found or r.status <> 'open' then
    return jsonb_build_object('actions', jsonb_build_array('not_open'));
  end if;
  select c.owner_id into owner from public.campaigns c where c.id = r.campaign_id;
  warn := (private.meeting_provider_state() ->> 'warning')::boolean;
  if r.metered_at is not null and r.metered_at > now() - interval '20 seconds' then
    for item in select * from jsonb_array_elements(coalesce(p_present, '[]'::jsonb)) loop
      continue when coalesce(item ->> 'userId', '') !~ '^[0-9a-f-]{36}$';
      uid := (item ->> 'userId')::uuid;
      mine := private.meeting_video(uid);
      people := people || jsonb_build_array(jsonb_build_object('userId', uid, 'videoLeft', mine -> 'videoLeft',
        'video', (mine ->> 'videoLeft')::bigint > 0 and not coalesce((select p.video_blocked from public.meeting_room_participants p where p.room_id = p_room and p.user_id = uid), false)));
    end loop;
    return jsonb_build_object('actions', jsonb_build_array('skip'), 'pool', private.meeting_pool(owner), 'people', people,
      'graceUntil', r.grace_until, 'providerWarning', warn);
  end if;
  -- Time since the last meter, at most 3 minutes (a gap in metering is not billed beyond that).
  delta := case when r.metered_at is null then 0 else least(180, greatest(0, extract(epoch from now() - r.metered_at)::integer)) end;
  n := jsonb_array_length(coalesce(p_present, '[]'::jsonb));
  for item in select * from jsonb_array_elements(coalesce(p_present, '[]'::jsonb)) loop
    continue when coalesce(item ->> 'userId', '') !~ '^[0-9a-f-]{36}$';
    uid := (item ->> 'userId')::uuid;
    mine := private.meeting_video(uid);
    -- had: the camera permission is still theirs (no grant row means no token, so nothing to take away)
    had := coalesce((select not p.video_blocked from public.meeting_room_participants p where p.room_id = p_room and p.user_id = uid), false);
    allowed := had and (mine ->> 'videoLeft')::bigint > 0;
    if delta > 0 then
      insert into public.meeting_usage (owner_id, period, campaign_id, user_id, voice_seconds, video_seconds)
      values (owner, private.meeting_period(), r.campaign_id, uid,
              case when allowed and coalesce((item ->> 'video')::boolean, false) then 0 else delta end,
              case when allowed and coalesce((item ->> 'video')::boolean, false) then delta else 0 end)
      on conflict (owner_id, period, campaign_id, user_id) do update
        set voice_seconds = public.meeting_usage.voice_seconds + excluded.voice_seconds,
            video_seconds = public.meeting_usage.video_seconds + excluded.video_seconds,
            updated_at = now();
    end if;
    -- After billing: someone whose own video time has run out (here or in another campaign) loses the camera, once.
    mine := private.meeting_video(uid);
    if had and (mine ->> 'videoLeft')::bigint <= 0 then
      update public.meeting_room_participants set video_blocked = true where room_id = p_room and user_id = uid;
      blocked := blocked || jsonb_build_array(uid);
      allowed := false;
    end if;
    people := people || jsonb_build_array(jsonb_build_object('userId', uid, 'videoLeft', mine -> 'videoLeft', 'video', allowed));
  end loop;
  if jsonb_array_length(blocked) > 0 then acts := array_append(acts, 'block_video'); end if;
  r.metered_at := now();
  -- Empty and alone timers
  r.empty_since := case when n = 0 then coalesce(r.empty_since, now()) end;
  r.alone_since := case when n = 1 then coalesce(r.alone_since, now()) end;
  if n = 0 and r.empty_since < now() - interval '30 minutes' then
    update public.meeting_rooms set status = 'closed', closed_at = now(), metered_at = r.metered_at, empty_since = null, alone_since = null where id = p_room;
    update public.meeting_room_participants set status = 'left', left_at = now() where room_id = p_room and status = 'joined';
    return jsonb_build_object('actions', jsonb_build_array('closed_empty'), 'pool', private.meeting_pool(owner));
  end if;
  if n = 1 and r.alone_since < now() - interval '15 minutes' and coalesce(p_present -> 0 ->> 'userId', '') ~ '^[0-9a-f-]{36}$' then
    lone := (p_present -> 0 ->> 'userId')::uuid;
    acts := array_append(acts, 'remove_alone');
    r.alone_since := null;
    update public.meeting_room_participants set status = 'left', left_at = now() where room_id = p_room and user_id = lone and status = 'joined';
  end if;
  pool := private.meeting_pool(owner);
  -- The campaign's own voice time (video included): 10 minutes of grace, then the call ends.
  if (pool ->> 'voiceLeft')::bigint <= 0 then
    if r.grace_until is null then
      r.grace_until := now() + interval '10 minutes';
      acts := array_append(acts, 'grace');
    elsif now() >= r.grace_until then
      acts := array_append(acts, 'end');
    end if;
  end if;
  if 'end' = any(acts) then
    update public.meeting_rooms set status = 'closed', closed_at = now(), metered_at = r.metered_at, grace_until = null where id = p_room;
    update public.meeting_room_participants set status = 'left', left_at = now() where room_id = p_room and status = 'joined';
  else
    update public.meeting_rooms set metered_at = r.metered_at, empty_since = r.empty_since, alone_since = r.alone_since,
      grace_until = r.grace_until where id = p_room;
  end if;
  return jsonb_build_object('actions', to_jsonb(acts), 'removeUser', lone, 'pool', pool, 'people', people, 'blockVideo', blocked,
    'graceUntil', r.grace_until, 'providerWarning', warn);
end;
$$;
revoke all on function public.meeting_meter_apply(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.meeting_meter_apply(uuid, jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- 4b. Your Meeting time (Billing → Your allowances): the voice of the campaigns you run, and your own video.
-- -----------------------------------------------------------------------------
create or replace function public.my_meeting_time()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return private.meeting_pool(auth.uid());
end;
$$;
revoke all on function public.my_meeting_time() from public, anon;
grant execute on function public.my_meeting_time() to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Every 15 minutes
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('fod-capacity', '*/15 * * * *', 'select private.capacity_evaluate(now())');
      raise notice 'Capacity: pg_cron job "fod-capacity" evaluates every 15 minutes.';
    exception when others then
      raise notice 'The capacity job could not be scheduled (%).', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not enabled: the capacity level stays at what measured use requires (90%% → level 4, 95%% → level 5).';
  end if;
end;
$$;
