-- =============================================================================
-- Meeting in the Fog: monthly allowances, metering from the provider, idle rooms, and a free-plan guard.
-- Approved pricing (docs/planning/pricing-economics.md, revision 2) and implementation plan, 2026-12-11.
--
-- What this adds (additive only: no table, column or row is removed, no existing data changes meaning):
--   * Allowances per plan, in participant-seconds per calendar month (UTC), paid from the CAMPAIGN OWNER's plan:
--       Free (warlord) 5 h voice · Adventurer (dungeon-master) 30 h voice · Dungeon Master (fogger-of-the-dragons)
--       50 h voice + 15 h video · Guildmaster (guildmaster, not sold yet) 100 h voice + 30 h video.
--     A participant-hour is one person connected for one hour; time counts as video while that person receives at
--     least one camera, otherwise as voice. Each person's time is counted once (their identity is their user id).
--   * public.meeting_usage: the ledger. It deliberately has no foreign key to campaigns or players, so deleting a
--     campaign or an account never erases what was used this month (no quota reset by deleting and re-creating).
--   * Metering is done by the meeting-fog Edge Function from what the provider (LiveKit) reports as connected — not
--     from the browser — through public.meeting_meter_apply (service role only). It runs every minute while a room
--     is open (pg_cron + pg_net, below) and also whenever a participant's client asks (deduplicated: at most once per
--     20 s per room).
--   * public.meeting_join_grant now refuses a join when the owner's voice time is used up or the provider's monthly
--     free quota is nearly reached, and says whether cameras are allowed (the token only allows the camera then).
--   * Idle rooms: a room with nobody connected for 30 minutes is closed (also from heartbeats alone, so it works even
--     before the Edge Function is redeployed); someone alone for 15 minutes is removed by the meter.
--   * Provider guard: LiveKit Cloud's free Build plan has 5,000 participant-minutes and 50 GB a month for the whole
--     account, as a hard cap. New joins stop at 90% (4,500 minutes or an estimated 45 GB); running calls end at 98%.
--
-- Run once in Supabase → SQL Editor (or `supabase db push`). Safe to run again.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Allowances and the billing period
-- -----------------------------------------------------------------------------
create or replace function private.meeting_plan_seconds(p_plan text)
returns table (voice_seconds integer, video_seconds integer)
language sql
immutable
set search_path = ''
as $$
  select (case p_plan when 'dungeon-master' then 30 when 'fogger-of-the-dragons' then 50 when 'guildmaster' then 100 else 5 end) * 3600,
         (case p_plan when 'fogger-of-the-dragons' then 15 when 'guildmaster' then 30 else 0 end) * 3600;
$$;

-- People per campaign (incl. the DM) from the owner's plan: the provider room is created with this as its maximum.
create or replace function private.meeting_party_cap(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_plan when 'dungeon-master' then 7 when 'fogger-of-the-dragons' then 8 when 'guildmaster' then 10 else 6 end;
$$;

-- Allowances reset on the first day of each calendar month (UTC), like the provider's own quota.
create or replace function private.meeting_period()
returns date
language sql
stable
set search_path = ''
as $$ select (date_trunc('month', now() at time zone 'utc'))::date; $$;

-- -----------------------------------------------------------------------------
-- 2. The ledger
-- -----------------------------------------------------------------------------
create table if not exists public.meeting_usage (
  id            bigint generated always as identity primary key,
  owner_id      uuid not null references auth.users (id) on delete cascade, -- who pays: the campaign owner at the time
  period        date not null,
  campaign_id   uuid not null,  -- no foreign key on purpose (see the header)
  user_id       uuid not null,  -- no foreign key on purpose
  voice_seconds integer not null default 0 check (voice_seconds >= 0),
  video_seconds integer not null default 0 check (video_seconds >= 0),
  updated_at    timestamptz not null default now(),
  unique (owner_id, period, campaign_id, user_id)
);
create index if not exists meeting_usage_period on public.meeting_usage (period);
revoke all on public.meeting_usage from anon, authenticated;
grant select on public.meeting_usage to authenticated;
alter table public.meeting_usage enable row level security;
drop policy if exists "Meeting usage: the payer reads" on public.meeting_usage;
create policy "Meeting usage: the payer reads" on public.meeting_usage for select to authenticated
  using (owner_id = (select auth.uid()));

-- Meter state on each room (written only by the security-definer functions below).
alter table public.meeting_rooms add column if not exists metered_at   timestamptz;
alter table public.meeting_rooms add column if not exists empty_since  timestamptz;
alter table public.meeting_rooms add column if not exists alone_since  timestamptz;
alter table public.meeting_rooms add column if not exists grace_until  timestamptz;
alter table public.meeting_rooms add column if not exists video_blocked boolean not null default false;

-- -----------------------------------------------------------------------------
-- 3. Pools and the provider guard
-- -----------------------------------------------------------------------------
create or replace function private.meeting_pool(p_owner uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with plan as (select private.user_plan(p_owner) as id),
       lim as (select s.voice_seconds, s.video_seconds from plan, private.meeting_plan_seconds(plan.id) s),
       used as (select coalesce(sum(u.voice_seconds), 0)::bigint as voice, coalesce(sum(u.video_seconds), 0)::bigint as video
                  from public.meeting_usage u where u.owner_id = p_owner and u.period = private.meeting_period())
  select jsonb_build_object(
    'plan', plan.id,
    'voiceAllowed', lim.voice_seconds, 'videoAllowed', lim.video_seconds,
    'voiceUsed', used.voice, 'videoUsed', used.video,
    'voiceLeft', greatest(0, lim.voice_seconds - used.voice), 'videoLeft', greatest(0, lim.video_seconds - used.video),
    'partyCap', private.meeting_party_cap(plan.id),
    'resetsOn', (private.meeting_period() + interval '1 month')::date)
  from plan, lim, used;
$$;
revoke all on function private.meeting_pool(uuid) from public, anon, authenticated;

-- Whole-account use this month against the provider's free quota. Data is an ESTIMATE (2x the planned bitrates:
-- 0.135 GB per voice participant-hour, 0.72 GB per capped-video participant-hour), because the free plan reports
-- no usage we can read.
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
    'joinsBlocked', (t.v + t.w) / 60 >= 4500 or (t.v / 3600 * 0.135 + t.w / 3600 * 0.72) >= 45,
    'hardStop', (t.v + t.w) / 60 >= 4900 or (t.v / 3600 * 0.135 + t.w / 3600 * 0.72) >= 49)
  from t;
$$;
revoke all on function private.meeting_provider_state() from public, anon, authenticated;

-- What the call shows: the campaign owner's Meeting time left (owner and active members of that campaign only).
create or replace function public.meeting_allowance(p_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  owner uuid;
begin
  if not (private.is_campaign_owner(p_campaign) or private.is_active_campaign_member(p_campaign)) then
    raise exception 'Campaign not found.' using errcode = '42501';
  end if;
  select c.owner_id into owner from public.campaigns c where c.id = p_campaign;
  return private.meeting_pool(owner) || jsonb_build_object('providerBusy', (private.meeting_provider_state() ->> 'joinsBlocked')::boolean);
end;
$$;
revoke all on function public.meeting_allowance(uuid) from public, anon;
grant execute on function public.meeting_allowance(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Joining: the same checks as before, plus the owner's allowance and the provider guard
-- -----------------------------------------------------------------------------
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
  video boolean;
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
  if (private.meeting_provider_state() ->> 'joinsBlocked')::boolean then
    raise exception 'Meeting in the Fog is at capacity for this month. It opens again on the 1st.' using errcode = 'P0001';
  end if;
  select c.owner_id into owner from public.campaigns c where c.id = r.campaign_id;
  pool := private.meeting_pool(owner);
  if (pool ->> 'voiceLeft')::bigint <= 0 then
    raise exception 'This campaign''s Meeting time for the month is used up. It resets on %.', pool ->> 'resetsOn' using errcode = 'P0001';
  end if;
  video := (pool ->> 'videoLeft')::bigint > 0;
  -- A new month (or a new plan) refills the pools: lift an earlier block or grace period.
  if (video and r.video_blocked) or r.grace_until is not null then
    update public.meeting_rooms set video_blocked = not video and video_blocked, grace_until = null where id = p_room;
  end if;
  is_dm := private.is_campaign_owner(r.campaign_id);
  insert into public.meeting_room_participants (room_id, campaign_id, user_id, role)
  values (p_room, r.campaign_id, me, case when is_dm then 'dm' else 'player' end)
  on conflict (room_id, user_id) do update
    set status = 'joined', left_at = null, last_seen_at = now(),
        joins = public.meeting_room_participants.joins + case when public.meeting_room_participants.status = 'left' then 1 else 0 end;
  select left(coalesce(nullif(btrim(p.display_name), ''), p.username, 'Adventurer'), 60) into who from public.profiles p where p.id = me;
  return jsonb_build_object('roomId', r.id, 'campaignId', r.campaign_id, 'providerRoom', r.provider_room, 'provider', r.provider,
    'title', r.title, 'role', case when is_dm then 'dm' else 'player' end, 'name', coalesce(who, 'Adventurer'), 'userId', me,
    'video', video, 'partyCap', (pool ->> 'partyCap')::integer, 'allowance', pool);
end;
$$;
revoke all on function public.meeting_join_grant(uuid) from public, anon;
grant execute on function public.meeting_join_grant(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Metering (service role only: the meeting-fog Edge Function calls these with what LiveKit reports)
-- -----------------------------------------------------------------------------
-- Open rooms to meter, oldest meter first.
create or replace function public.meeting_meter_rooms()
returns table (room_id uuid, provider_room text, campaign_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.provider_room, r.campaign_id from public.meeting_rooms r where r.status = 'open' order by r.metered_at nulls first limit 200;
$$;
revoke all on function public.meeting_meter_rooms() from public, anon, authenticated;
grant execute on function public.meeting_meter_rooms() to service_role;

-- p_present: [{ "userId": uuid, "video": boolean }] — who LiveKit says is connected and whether they receive a camera.
-- Returns { actions: [...], removeUser, pool, graceUntil, videoBlocked }. Actions for the Edge Function:
--   'skip' (metered < 20 s ago) · 'block_video' (video time used up: take camera permission away) · 'grace' (voice time
--   used up: the call ends at graceUntil) · 'end' (grace over, or the provider guard's hard stop: end the call)
--   · 'remove_alone' (removeUser has been alone for 15 minutes) · 'closed_empty' (nobody for 30 minutes: room closed).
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
  pool jsonb;
  acts text[] := '{}';
  lone uuid := null;
begin
  if jsonb_typeof(coalesce(p_present, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_present, '[]'::jsonb)) > 60 then
    raise exception 'Bad participant list.' using errcode = '22023';
  end if;
  select * into r from public.meeting_rooms where id = p_room for update;
  if not found or r.status <> 'open' then
    return jsonb_build_object('actions', jsonb_build_array('not_open'));
  end if;
  select c.owner_id into owner from public.campaigns c where c.id = r.campaign_id;
  if r.metered_at is not null and r.metered_at > now() - interval '20 seconds' then
    return jsonb_build_object('actions', jsonb_build_array('skip'), 'pool', private.meeting_pool(owner), 'graceUntil', r.grace_until, 'videoBlocked', r.video_blocked);
  end if;
  -- Time since the last meter, at most 3 minutes (a gap in metering is not billed beyond that).
  delta := case when r.metered_at is null then 0 else least(180, greatest(0, extract(epoch from now() - r.metered_at)::integer)) end;
  n := jsonb_array_length(coalesce(p_present, '[]'::jsonb));
  if delta > 0 then
    for item in select * from jsonb_array_elements(coalesce(p_present, '[]'::jsonb)) loop
      continue when coalesce(item ->> 'userId', '') !~ '^[0-9a-f-]{36}$';
      insert into public.meeting_usage (owner_id, period, campaign_id, user_id, voice_seconds, video_seconds)
      values (owner, private.meeting_period(), r.campaign_id, (item ->> 'userId')::uuid,
              case when coalesce((item ->> 'video')::boolean, false) then 0 else delta end,
              case when coalesce((item ->> 'video')::boolean, false) then delta else 0 end)
      on conflict (owner_id, period, campaign_id, user_id) do update
        set voice_seconds = public.meeting_usage.voice_seconds + excluded.voice_seconds,
            video_seconds = public.meeting_usage.video_seconds + excluded.video_seconds,
            updated_at = now();
    end loop;
  end if;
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
  if (pool ->> 'videoLeft')::bigint <= 0 and not r.video_blocked then
    r.video_blocked := true;
    acts := array_append(acts, 'block_video');
  end if;
  if (private.meeting_provider_state() ->> 'hardStop')::boolean then
    acts := array_append(acts, 'end');
  elsif (pool ->> 'voiceLeft')::bigint <= 0 then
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
      grace_until = r.grace_until, video_blocked = r.video_blocked where id = p_room;
  end if;
  return jsonb_build_object('actions', to_jsonb(acts), 'removeUser', lone, 'pool', pool, 'graceUntil', r.grace_until, 'videoBlocked', r.video_blocked);
end;
$$;
revoke all on function public.meeting_meter_apply(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.meeting_meter_apply(uuid, jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- 6. The every-minute tick
-- -----------------------------------------------------------------------------
-- Database-only part (needs nothing else): close rooms nobody has been seen in for 30 minutes. Browsers in a call
-- send a heartbeat every minute, so this closes rooms left open by a closed tab (the room open for 145 h).
create or replace function private.meeting_close_idle_rooms()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  k integer;
begin
  with idle as (
    select r.id from public.meeting_rooms r
     where r.status = 'open' and r.opened_at < now() - interval '30 minutes'
       and not exists (select 1 from public.meeting_room_participants p
                        where p.room_id = r.id and p.status = 'joined' and p.last_seen_at > now() - interval '30 minutes'))
  update public.meeting_rooms r set status = 'closed', closed_at = now() from idle where r.id = idle.id;
  get diagnostics k = row_count;
  update public.meeting_room_participants p set status = 'left', left_at = now()
    from public.meeting_rooms r where p.room_id = r.id and r.status = 'closed' and p.status = 'joined';
  return k;
end;
$$;
revoke all on function private.meeting_close_idle_rooms() from public, anon, authenticated;

-- Calls the meeting-fog Edge Function's meter (which asks LiveKit who is connected) when a room is open. Needs the
-- pg_net extension and two Vault secrets: 'project_url' (https://<ref>.supabase.co) and 'meeting_meter_secret' (the
-- same value as the Edge Function secret MEETING_METER_SECRET). Without them only the database-only part runs.
create or replace function private.meeting_meter_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  url text;
  secret text;
begin
  perform private.meeting_close_idle_rooms();
  if not exists (select 1 from public.meeting_rooms where status = 'open') then return; end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') or to_regclass('vault.decrypted_secrets') is null then return; end if;
  execute $q$select (select decrypted_secret from vault.decrypted_secrets where name = 'project_url' limit 1),
                    (select decrypted_secret from vault.decrypted_secrets where name = 'meeting_meter_secret' limit 1)$q$ into url, secret;
  if coalesce(url, '') = '' or coalesce(length(secret), 0) < 24 then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 20000)'
    using rtrim(url, '/') || '/functions/v1/meeting-fog',
          jsonb_build_object('Content-Type', 'application/json', 'x-meter-secret', secret),
          jsonb_build_object('action', 'meter');
exception when others then
  raise warning 'meeting meter tick: %', sqlerrm; -- never break the cron job
end;
$$;
revoke all on function private.meeting_meter_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('fod-meeting-meter', '* * * * *', 'select private.meeting_meter_tick()');
      raise notice 'Meeting meter: pg_cron job "fod-meeting-meter" runs every minute (idle rooms close from the database alone).';
    exception when others then
      raise notice 'pg_cron is available but the meeting meter job could not be scheduled (%).', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available: idle rooms close only when a meter runs from a client in the call.';
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    raise notice 'pg_net is not enabled: enable it (Database → Extensions) and add the Vault secrets project_url and meeting_meter_secret so the meter asks LiveKit every minute. Until then clients in a call trigger it.';
  end if;
end;
$$;
