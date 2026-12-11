-- =============================================================================
-- Fog of the Dragon — the automatic scheduler: usual times, a rhythm, and plans made without group polls
--
-- Extends the availability scheduler (20261113120000, 20261115120100, 20261117120100, 20261118120300); no second
-- scheduler. Additive only: one new table, new columns, new functions, and four existing functions recreated with
-- the same behaviour for every request that isn't a rhythm plan.
--
--   campaign_member_times      each person's usual week (7 days x 4 blocks: Usually free / Sometimes / No), their busy
--                              dates and their time zone. PRIVATE: a person reads only their own row (RLS); writes go
--                              through save_schedule_times / add_schedule_busy, which only write the caller's own row.
--                              Only the functions below (security definer) read everyone's rows, to rank times.
--   campaigns.schedule_rhythm  the DM's rhythm: how often (every 1 / 2 / 4 weeks, or 0 = off), session length, how far
--                              ahead to plan, how much notice, and where (Meeting in the Fog, a link, or in person).
--                              NULL (the default for every existing campaign) = off: nothing automatic happens.
--   campaign_schedule_requests.rhythm / rhythm_info
--                              marks a request the scheduler made itself, and keeps the ranking order (slot ids only,
--                              never names) and how many people were asked (a count only).
--
-- The automatic step (private.schedule_rhythm_tick, run by the existing background job every 10 minutes and whenever
-- a member opens the Schedule page) — idempotent, the campaign row is locked, guarded by timestamps:
--   * rhythm on, no upcoming meeting, no request running → compute candidate times in the window from everyone's
--     usual times minus busy dates (the DM included) and rank them: everyone "usually free" first, then the fewest
--     "sometimes", then closest to the group's usual day and time, then earliest.
--   * a time fits everyone → a request is created through the existing tables with everyone's answers filled in from
--     their usual times, and proposed straight away, so the existing confirm / "I can't make it" flow applies. Each
--     person gets their OWN notification with the time in their own time zone.
--     "I can't make it" adds that day to the person's busy dates (and declines the other offered times that day);
--     the next best time is proposed by itself; when none is left, a new plan is made at once.
--   * nothing fits everyone → only the people blocking the best 2–3 times are asked, each individually, with one-tap
--     answers (answer_schedule_ask). Not a group poll. Someone with no usual times gets one nudge to set them.
--   The DM keeps control: the manual request, propose, leave-someone-out and cancel work exactly as before, and the
--   rhythm can be switched off at any time. A cancelled plan isn't replaced until the next period.
--
-- Privacy: results are shown only as outcomes. Notifications never say who can't make a time. Answers filled in from
-- usual times are only ever "available" for times that fit; nothing negative is written on anyone's behalf.
--
-- Safe to run again.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Usual times (one row per person per campaign; only campaign members can have one)
-- -----------------------------------------------------------------------------
create table if not exists public.campaign_member_times (
  campaign_id uuid not null,
  user_id     uuid not null,
  weekly      jsonb not null default '{}'::jsonb check (jsonb_typeof(weekly) = 'object'),
  busy        jsonb not null default '[]'::jsonb check (jsonb_typeof(busy) = 'array' and jsonb_array_length(busy) <= 60),
  time_zone   text check (time_zone is null or char_length(time_zone) between 1 and 64),
  set_at      timestamptz,          -- when the person last saved their weekly grid (NULL: never set)
  nudged_at   timestamptz,          -- the one reminder to set usual times was sent
  ask         jsonb,                -- the scheduler's current personal question to this person (their own row only)
  updated_at  timestamptz not null default now(),
  primary key (campaign_id, user_id),
  foreign key (campaign_id, user_id) references public.campaign_members (campaign_id, user_id) on delete cascade
);

revoke all on public.campaign_member_times from anon, authenticated;
grant select, delete on public.campaign_member_times to authenticated;
alter table public.campaign_member_times enable row level security;
drop policy if exists "Usual times: only your own row" on public.campaign_member_times;
create policy "Usual times: only your own row" on public.campaign_member_times for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "Usual times: delete your own row" on public.campaign_member_times;
create policy "Usual times: delete your own row" on public.campaign_member_times for delete to authenticated
  using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. The rhythm (on the campaign) and the scheduler's own requests
-- -----------------------------------------------------------------------------
alter table public.campaigns
  add column if not exists schedule_rhythm jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'campaigns_schedule_rhythm_object') then
    alter table public.campaigns
      add constraint campaigns_schedule_rhythm_object check (schedule_rhythm is null or jsonb_typeof(schedule_rhythm) = 'object');
  end if;
end;
$$;
comment on column public.campaigns.schedule_rhythm is 'The DM''s automatic scheduling rhythm (every 0/1/2/4 weeks, length, ahead, notice, where). NULL or every = 0: off. Written only by set_schedule_rhythm().';

alter table public.campaign_schedule_requests
  add column if not exists rhythm      boolean not null default false,
  add column if not exists rhythm_info jsonb;

-- -----------------------------------------------------------------------------
-- 3. Small helpers
-- -----------------------------------------------------------------------------
create or replace function private.schedule_json_int(v jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^[0-9]{1,4}$' then (v #>> '{}')::integer end;
$$;
revoke all on function private.schedule_json_int(jsonb) from public, anon, authenticated;

-- Which cell of the weekly grid a local time falls in: {day, block}. Blocks: morning 09–13, afternoon 13–18,
-- evening 18–23, night 23–03 (the hours after midnight belong to the night of the day before). 03–09: none.
create or replace function private.schedule_cell(p_local timestamp)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when x.h between 9 and 12 then array[x.d, 'morning']
    when x.h between 13 and 17 then array[x.d, 'afternoon']
    when x.h between 18 and 22 then array[x.d, 'evening']
    when x.h = 23 then array[x.d, 'night']
    when x.h < 3 then array[(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])[extract(isodow from p_local - interval '1 day')::int], 'night']
  end
  from (select extract(hour from p_local)::int as h, (array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])[extract(isodow from p_local)::int] as d) x;
$$;
revoke all on function private.schedule_cell(timestamp) from public, anon, authenticated;

-- How one person's usual times fit [p_start, p_end): 'free' | 'sometimes' | 'no' | 'unknown' (never set).
create or replace function private.schedule_person_fit(p_weekly jsonb, p_busy jsonb, p_tz text, p_set boolean, p_start timestamptz, p_end timestamptz)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  cur timestamptz := p_start;
  loc timestamp;
  cell text[];
  val text;
  worst int := 0;
  b jsonb;
begin
  if not coalesce(p_set, false) then
    return 'unknown';
  end if;
  while cur < p_end loop
    loc := cur at time zone p_tz;
    cell := private.schedule_cell(loc);
    if cell is null then
      return 'no';
    end if;
    val := p_weekly -> cell[1] ->> cell[2];
    if val = 'sometimes' then
      worst := 1;
    elsif val is distinct from 'free' then
      return 'no';
    end if;
    for b in select value from jsonb_array_elements(coalesce(p_busy, '[]'::jsonb)) loop
      if loc::date between (b ->> 'from')::date and coalesce((b ->> 'to')::date, (b ->> 'from')::date) then
        return 'no';
      end if;
    end loop;
    cur := cur + interval '1 hour';
  end loop;
  return case when worst = 0 then 'free' else 'sometimes' end;
end;
$$;
revoke all on function private.schedule_person_fit(jsonb, jsonb, text, boolean, timestamptz, timestamptz) from public, anon, authenticated;

-- "Fri 12 Dec, 19:00–23:00" in a person's own time zone.
create or replace function private.schedule_when_text(p_start timestamptz, p_end timestamptz, p_tz text)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p_start at time zone p_tz, 'Dy FMDD Mon, HH24:MI') || '–' || to_char(p_end at time zone p_tz, 'HH24:MI')
         || case when p_tz = 'UTC' then ' UTC' else '' end;
$$;
revoke all on function private.schedule_when_text(timestamptz, timestamptz, text) from public, anon, authenticated;

-- Adds a busy day or period to one person's row (past periods are dropped; at most 60 are kept). True when added.
create or replace function private.schedule_add_busy(target uuid, who uuid, p_from date, p_to date, p_note text, p_source text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur jsonb;
  kept jsonb;
begin
  if p_from is null then
    return false;
  end if;
  p_to := greatest(coalesce(p_to, p_from), p_from);
  insert into public.campaign_member_times (campaign_id, user_id) values (target, who) on conflict do nothing;
  select mt.busy into cur from public.campaign_member_times mt where mt.campaign_id = target and mt.user_id = who for update;
  if exists (select 1 from jsonb_array_elements(cur) x
              where (x.value ->> 'from')::date <= p_from and coalesce((x.value ->> 'to')::date, (x.value ->> 'from')::date) >= p_to) then
    return false;
  end if;
  select coalesce(jsonb_agg(x.value order by (x.value ->> 'from')::date), '[]'::jsonb) into kept
    from jsonb_array_elements(cur) x
   where coalesce((x.value ->> 'to')::date, (x.value ->> 'from')::date) >= current_date - 1;
  kept := kept || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('from', p_from, 'to', p_to,
            'note', nullif(left(btrim(coalesce(p_note, '')), 80), ''), 'source', p_source)));
  if jsonb_array_length(kept) > 60 then
    select jsonb_agg(y.value order by y.n) into kept
      from (select x.value, x.n from jsonb_array_elements(kept) with ordinality x(value, n) order by x.n desc limit 60) y;
  end if;
  update public.campaign_member_times set busy = kept, updated_at = now() where campaign_id = target and user_id = who;
  return true;
end;
$$;
revoke all on function private.schedule_add_busy(uuid, uuid, date, date, text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Candidates and the plan
-- -----------------------------------------------------------------------------
-- Every hour from 09:00 to 22:00 (in p_tz, the DM's time zone) on every day of the window, with how each active
-- member's usual times fit it. dist = how far it is from the group's usual weekday and hour (0 when unknown).
create or replace function private.schedule_rhythm_candidates(target uuid, p_from timestamptz, p_to timestamptz, p_minutes integer, p_tz text, p_usual_dow integer, p_usual_hour integer)
returns table (starts timestamptz, ends timestamptz, local_day date, blockers uuid[], sometimes integer, dist integer, fits jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  people jsonb;
  d0 date;
  hr int;
  s_at timestamptz;
  e_at timestamptz;
  m record;
  f text;
  wd int;
begin
  select coalesce(jsonb_agg(jsonb_build_object('user_id', cm.user_id, 'weekly', coalesce(mt.weekly, '{}'::jsonb), 'busy', coalesce(mt.busy, '[]'::jsonb),
                                               'tz', coalesce(mt.time_zone, p_tz), 'is_set', mt.set_at is not null)), '[]'::jsonb)
    into people
    from public.campaign_members cm
    left join public.campaign_member_times mt on mt.campaign_id = cm.campaign_id and mt.user_id = cm.user_id
   where cm.campaign_id = target and cm.status = 'active';
  d0 := (p_from at time zone p_tz)::date;
  while d0 <= (p_to at time zone p_tz)::date loop
    wd := extract(isodow from d0)::int;
    for hr in 9..22 loop
      s_at := (d0 + make_time(hr, 0, 0)) at time zone p_tz;
      e_at := s_at + make_interval(mins => p_minutes);
      continue when s_at < p_from or s_at > p_to;
      blockers := '{}';
      sometimes := 0;
      fits := '{}'::jsonb;
      for m in select * from jsonb_to_recordset(people) as p(user_id uuid, weekly jsonb, busy jsonb, tz text, is_set boolean) loop
        f := private.schedule_person_fit(m.weekly, m.busy, m.tz, m.is_set, s_at, e_at);
        fits := fits || jsonb_build_object(m.user_id::text, f);
        if f in ('no', 'unknown') then
          blockers := blockers || m.user_id;
        elsif f = 'sometimes' then
          sometimes := sometimes + 1;
        end if;
      end loop;
      starts := s_at;
      ends := e_at;
      local_day := d0;
      dist := case when p_usual_dow is null then 0
                   else least(abs(wd - p_usual_dow), 7 - abs(wd - p_usual_dow)) * 24 + abs(hr - coalesce(p_usual_hour, hr)) end;
      return next;
    end loop;
    d0 := d0 + 1;
  end loop;
end;
$$;
revoke all on function private.schedule_rhythm_candidates(uuid, timestamptz, timestamptz, integer, text, integer, integer) from public, anon, authenticated;

-- One planning step for one campaign. Returns what happened: {status: off | upcoming | running | paused | later |
-- alone | nothing | proposed | planned | asked | busy, …}. No permission check: callers check.
create or replace function private.schedule_rhythm_plan(target uuid, p_force boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.campaigns%rowtype;
  rh jsonb;
  v_every int;
  v_len int;
  v_ahead int;
  v_notice int;
  v_where text;
  v_title text;
  v_last timestamptz;
  v_earliest timestamptz;
  v_latest timestamptz;
  v_paused timestamptz;
  v_tz text;
  v_udow int;
  v_uhour int;
  cand record;
  v_mode text;
  v_best int;
  v_chosen jsonb := '[]'::jsonb;
  v_days date[] := '{}';
  v_members uuid[];
  v_slots jsonb := '[]'::jsonb;
  v_ord jsonb := '[]'::jsonb;
  v_rid uuid;
  v_u uuid;
  v_i int := 0;
  v_ch jsonb;
  v_block text[];
  v_fit text[];
  v_only boolean;
  v_asked int := 0;
  v_due timestamptz;
  v_first timestamptz;
  v_row record;
  v_list text;
begin
  select * into c from public.campaigns where id = target for update skip locked;
  if not found then
    return jsonb_build_object('status', 'busy');
  end if;
  rh := c.schedule_rhythm;
  v_every := coalesce(private.schedule_json_int(rh -> 'every'), 0);
  if c.status <> 'active' or rh is null or v_every <= 0 then
    return jsonb_build_object('status', 'off');
  end if;
  v_len := coalesce(private.schedule_json_int(rh -> 'length'), 240);
  v_ahead := coalesce(private.schedule_json_int(rh -> 'ahead'), 14);
  v_notice := coalesce(private.schedule_json_int(rh -> 'notice'), 3);
  v_where := coalesce(rh ->> 'where', 'fog');
  v_title := left(coalesce(nullif(btrim(rh ->> 'title'), ''), 'Next session'), 120);

  -- A plan whose offered times have all passed is over.
  update public.campaign_schedule_requests q set status = 'expired'
   where q.campaign_id = target and q.rhythm and q.status in ('waiting', 'consensus')
     and not exists (select 1 from jsonb_array_elements(q.slots) e where (e.value ->> 'start')::timestamptz > now());

  if exists (select 1 from public.campaign_meetings m where m.campaign_id = target and m.status = 'scheduled'
               and coalesce(m.ends_at, m.starts_at + interval '3 hours') > now()) then
    return jsonb_build_object('status', 'upcoming');
  end if;
  -- Any request still running (the DM's own poll or a plan) is left to finish.
  if exists (select 1 from public.campaign_schedule_requests q where q.campaign_id = target and q.status in ('waiting', 'consensus', 'awaiting_confirmation')) then
    return jsonb_build_object('status', 'running');
  end if;
  -- At most one plan a day, and a plan the DM cancelled isn't replaced until the next period (unless the DM acts).
  select max(greatest(q.created_at + interval '1 day', case when q.status = 'cancelled' then q.updated_at + make_interval(days => v_every * 7) end))
    into v_paused
    from public.campaign_schedule_requests q where q.campaign_id = target and q.rhythm;
  if not p_force and v_paused is not null and v_paused > now() then
    return jsonb_build_object('status', 'paused', 'plan_from', v_paused);
  end if;

  select array_agg(m.user_id order by m.joined_at) into v_members
    from public.campaign_members m where m.campaign_id = target and m.status = 'active';
  if coalesce(cardinality(v_members), 0) < 2 then
    return jsonb_build_object('status', 'alone');
  end if;

  v_tz := coalesce(
    (select mt.time_zone from public.campaign_member_times mt where mt.campaign_id = target and mt.user_id = c.owner_id and mt.time_zone is not null),
    (select mt.time_zone from public.campaign_member_times mt where mt.campaign_id = target and mt.time_zone is not null order by mt.updated_at desc limit 1),
    'UTC');
  select max(m.starts_at) into v_last from public.campaign_meetings m
   where m.campaign_id = target and m.status in ('scheduled', 'completed') and m.starts_at <= now();
  v_earliest := greatest(now() + make_interval(days => v_notice), coalesce(v_last + make_interval(days => v_every * 7 - 2), now()));
  if v_earliest > now() + make_interval(days => v_ahead) then
    return jsonb_build_object('status', 'later', 'plan_from', v_earliest - make_interval(days => v_ahead));
  end if;
  v_latest := v_earliest + make_interval(days => least(v_every * 7, 14));

  -- The group's usual weekday and hour: the most common among the last six sessions.
  select x.dow, x.hr into v_udow, v_uhour
    from (select extract(isodow from (m.starts_at at time zone v_tz))::int as dow, extract(hour from (m.starts_at at time zone v_tz))::int as hr, m.starts_at
            from public.campaign_meetings m
           where m.campaign_id = target and m.status in ('scheduled', 'completed') and m.starts_at <= now()
           order by m.starts_at desc limit 6) x
   group by x.dow, x.hr
   order by count(*) desc, max(x.starts_at) desc
   limit 1;

  for cand in
    select * from private.schedule_rhythm_candidates(target, v_earliest, v_latest, v_len, v_tz, v_udow, v_uhour) x
     order by cardinality(x.blockers), x.sometimes, x.dist, x.starts
  loop
    if v_mode is null then
      v_mode := case when cardinality(cand.blockers) = 0 then 'fits' else 'ask' end;
      v_best := cardinality(cand.blockers);
    end if;
    exit when v_mode = 'fits' and cardinality(cand.blockers) > 0;
    exit when v_mode = 'ask' and cardinality(cand.blockers) > v_best + 1;
    continue when cand.local_day = any (v_days);
    v_days := v_days || cand.local_day;
    v_chosen := v_chosen || jsonb_build_array(jsonb_build_object('start', cand.starts, 'end', cand.ends, 'blockers', to_jsonb(cand.blockers), 'fits', cand.fits));
    exit when jsonb_array_length(v_chosen) >= case when v_mode = 'fits' then 4 else 3 end;
  end loop;
  if jsonb_array_length(v_chosen) = 0 then
    return jsonb_build_object('status', 'nothing');
  end if;

  for v_ch in select x.value from jsonb_array_elements(v_chosen) x loop
    v_i := v_i + 1;
    v_slots := v_slots || jsonb_build_array(jsonb_build_object('id', 's' || v_i, 'start', v_ch -> 'start', 'end', v_ch -> 'end'));
    v_ord := v_ord || to_jsonb('s' || v_i);
  end loop;
  select min((e.value ->> 'start')::timestamptz) into v_first from jsonb_array_elements(v_slots) e;
  v_due := greatest(now() + interval '6 hours', least(now() + interval '2 days', v_first - interval '12 hours'));

  insert into public.campaign_schedule_requests
    (campaign_id, created_by, title, notes, format, duration_minutes, slots, responses_due, status, required_users,
     auto_propose, default_link, rhythm, rhythm_info, dm_notified_at)
  values
    (target, c.owner_id, v_title, 'Planned automatically from everyone''s usual times.',
     case when v_where = 'in_person' then 'in_person' else 'online' end, v_len, private.schedule_clean_slots(v_slots),
     case when v_mode = 'ask' then v_due end, 'waiting', v_members,
     true, case when v_where = 'link' then rh ->> 'link' end, true,
     jsonb_build_object('kind', v_mode, 'order', v_ord, 'asked', 0, 'from', v_earliest, 'to', v_latest),
     case when v_mode = 'fits' then now() end)
  returning id into v_rid;

  foreach v_u in array v_members loop
    v_block := array(select 's' || x.n from jsonb_array_elements(v_chosen) with ordinality x(value, n) where (x.value -> 'blockers') ? v_u::text order by x.n);
    v_fit := array(select 's' || x.n from jsonb_array_elements(v_chosen) with ordinality x(value, n) where not ((x.value -> 'blockers') ? v_u::text) order by x.n);
    if cardinality(v_block) = 0 then
      -- Fits all offered times: the answer is filled in from their usual times (only "available", never anything else).
      insert into public.campaign_schedule_responses (request_id, round, user_id, availability, can_host)
      values (v_rid, 1, v_u, (select jsonb_object_agg(s.v, 'available'::text) from unnest(v_fit) s(v)), v_where = 'in_person' and v_u = c.owner_id);
    else
      -- Blocks at least one of the best times: asked individually, about those times only.
      v_only := not exists (select 1 from jsonb_array_elements(v_chosen) with ordinality x(value, n)
                             where ('s' || x.n) = any (v_block) and jsonb_array_length(x.value -> 'blockers') > 1);
      insert into public.campaign_member_times (campaign_id, user_id) values (target, v_u) on conflict do nothing;
      update public.campaign_member_times
         set ask = jsonb_build_object('request_id', v_rid, 'round', 1, 'slots', to_jsonb(v_block), 'fits', to_jsonb(v_fit), 'only_me', v_only, 'asked_at', now())
       where campaign_id = target and user_id = v_u
      returning time_zone, set_at, nudged_at into v_row;
      v_asked := v_asked + 1;
      select string_agg(private.schedule_when_text((e.value ->> 'start')::timestamptz, (e.value ->> 'end')::timestamptz, coalesce(v_row.time_zone, v_tz)), ' or ' order by e.value ->> 'start')
        into v_list
        from jsonb_array_elements(v_slots) e where e.value ->> 'id' = any (v_block);
      if v_row.set_at is null and v_row.nudged_at is null then
        perform private.notify_user(target, v_u, 'schedule', 'Set your usual times',
          'Tell the scheduler once when you can usually play. Nobody else sees them; they only help find times that suit everyone.', 'meetings');
        update public.campaign_member_times set nudged_at = now() where campaign_id = target and user_id = v_u;
      end if;
      perform private.notify_user(target, v_u, 'schedule', 'Could you make one of these? ' || v_title,
        case when v_only then 'Everyone else can do ' || v_list || '. Could you make one of them?'
             else v_list || ' would work for most of the party. Could you make one of them?' end,
        'meetings/' || v_rid::text);
    end if;
  end loop;

  if v_where = 'in_person' then
    insert into public.campaign_schedule_hosts (request_id, round, user_id, location, share_with_party)
    values (v_rid, 1, c.owner_id, left(coalesce(nullif(btrim(rh ->> 'place'), ''), 'The usual place'), 200), true)
    on conflict (request_id, round, user_id) do nothing;
  end if;
  update public.campaign_schedule_requests set rhythm_info = rhythm_info || jsonb_build_object('asked', v_asked) where id = v_rid;

  if v_mode = 'fits' then
    update public.campaign_schedule_requests
       set status = 'consensus', suggestions = private.schedule_suggestions(v_rid), suggested_at = now()
     where id = v_rid;
    if private.schedule_try_auto_propose(v_rid) then
      return jsonb_build_object('status', 'proposed', 'request_id', v_rid);
    end if;
    return jsonb_build_object('status', 'planned', 'request_id', v_rid);
  end if;
  return jsonb_build_object('status', 'asked', 'request_id', v_rid, 'asked', v_asked);
end;
$$;
revoke all on function private.schedule_rhythm_plan(uuid, boolean) from public, anon, authenticated;

-- The step plus a short record of the outcome on the campaign (only written when it changes), for the Schedule page.
create or replace function private.schedule_rhythm_tick(target uuid, p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  res jsonb;
begin
  res := private.schedule_rhythm_plan(target, p_force);
  if res ->> 'status' <> 'busy' then
    update public.campaigns
       set schedule_rhythm = schedule_rhythm || jsonb_build_object('status', res ->> 'status', 'plan_from', coalesce(res -> 'plan_from', 'null'::jsonb), 'checked_at', now())
     where id = target and schedule_rhythm is not null
       and (schedule_rhythm ->> 'status' is distinct from res ->> 'status'
            or coalesce(schedule_rhythm -> 'plan_from', 'null'::jsonb) is distinct from coalesce(res -> 'plan_from', 'null'::jsonb));
  end if;
  return res;
end;
$$;
revoke all on function private.schedule_rhythm_tick(uuid, boolean) from public, anon, authenticated;

-- One personal notification per person for a plan's proposal, with the time in their own time zone.
create or replace function private.schedule_rhythm_notify(rid uuid, p_slot text, p_auto boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.campaign_schedule_requests%rowtype;
  v_slot jsonb;
  v_start timestamptz;
  v_end timestamptz;
  v_dm_tz text;
  v_tz text;
  v_asked boolean;
  v_when text;
  v_u uuid;
begin
  select * into r from public.campaign_schedule_requests where id = rid;
  select x.value into v_slot from jsonb_array_elements(r.slots) x where x.value ->> 'id' = p_slot;
  v_start := (v_slot ->> 'start')::timestamptz;
  v_end := case when r.duration_minutes is not null then v_start + make_interval(mins => r.duration_minutes) else (v_slot ->> 'end')::timestamptz end;
  v_dm_tz := coalesce((select mt.time_zone from public.campaign_member_times mt where mt.campaign_id = r.campaign_id and mt.user_id = r.created_by), 'UTC');
  foreach v_u in array r.required_users loop
    continue when not coalesce(p_auto, false) and v_u = auth.uid();
    v_tz := null;
    v_asked := false;
    select mt.time_zone, coalesce(mt.ask ->> 'request_id' = rid::text, false) into v_tz, v_asked
      from public.campaign_member_times mt where mt.campaign_id = r.campaign_id and mt.user_id = v_u;
    v_when := private.schedule_when_text(v_start, v_end, coalesce(v_tz, v_dm_tz));
    perform private.notify_user(r.campaign_id, v_u, 'schedule', 'Please confirm: ' || r.title,
      case when not coalesce(p_auto, false) then 'The DM proposed ' || v_when || '. Confirm or say you can''t.'
           when coalesce(v_asked, false) then v_when || ' works for the whole party. Confirm or say you can''t.'
           else v_when || ' fits your usual times. Confirm or say you can''t.' end,
      'meetings/' || rid::text);
  end loop;
end;
$$;
revoke all on function private.schedule_rhythm_notify(uuid, text, boolean) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Existing functions, recreated: unchanged for ordinary requests, the plan's own behaviour for rhythm requests
-- -----------------------------------------------------------------------------
-- The shared proposal writer (as in 20261118120300). Rhythm requests: one personal notification per person.
create or replace function private.schedule_write_proposal(rid uuid, p_slot text, p_format text, p_host uuid, p_link text, p_link_kind text, p_auto boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.campaign_schedule_requests%rowtype;
  version int;
  link text := btrim(coalesce(p_link, ''));
  kind text := p_link_kind;
begin
  select * into r from public.campaign_schedule_requests where id = rid for update;
  if not exists (select 1 from jsonb_array_elements(r.slots) e where e ->> 'id' = p_slot) then
    raise exception 'That time slot isn''t part of this request.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(r.slots) e where e ->> 'id' = p_slot and (e ->> 'start')::timestamptz <= now()) then
    raise exception 'That time has already passed.' using errcode = 'P0001';
  end if;
  if not private.schedule_unanimous(rid, p_slot) then
    raise exception 'Not everyone is available at that time. Choose a time that works for all % people, leave someone out of this meeting, or start another round.', cardinality(r.required_users) using errcode = 'P0001';
  end if;
  if p_format not in ('in_person', 'online') or (r.format <> 'either' and r.format <> p_format) then
    raise exception 'Choose a format that matches this request.' using errcode = '22023';
  end if;
  if p_format = 'in_person' then
    if p_host is null or not (p_host = any (private.schedule_eligible_hosts(rid))) then
      raise exception 'An in-person meeting needs a host who can host and agreed to share the location with the party.' using errcode = 'P0001';
    end if;
    link := '';
    kind := null;
  elsif link = '' then
    kind := 'fog'; -- Meeting in the Fog: the room lives in the campaign; nothing to link to
    p_host := null;
  else
    if link !~ '^https://[^\s]{4,180}$' then
      raise exception 'A meeting link must start with https:// (or leave it empty to meet in the Fog).' using errcode = '22023';
    end if;
    kind := 'manual';
    p_host := null;
  end if;
  version := coalesce((r.proposal ->> 'version')::int, 0) + 1;
  delete from public.campaign_schedule_confirmations c where c.request_id = rid and c.round = r.round;
  update public.campaign_schedule_requests
     set status = 'awaiting_confirmation', proposed_at = now(), confirm_reminded_at = null,
         proposal = jsonb_build_object('version', version, 'slot_id', p_slot, 'format', p_format, 'host_id', p_host, 'link', nullif(link, ''),
                                       'link_kind', kind, 'auto', coalesce(p_auto, false))
   where id = rid;
  if r.rhythm then
    perform private.schedule_rhythm_notify(rid, p_slot, p_auto);
  else
    perform private.notify_campaign(r.campaign_id, 'schedule',
      case when p_auto then 'Everyone agrees: please confirm ' || r.title else 'Please confirm: ' || r.title end,
      case when p_auto then 'A time that works for everyone was proposed automatically. Check it and confirm.' else 'The DM proposed a final time. Check it and confirm.' end,
      'meetings/' || rid::text, case when p_auto then null else auth.uid() end);
  end if;
  return version;
end;
$$;
revoke all on function private.schedule_write_proposal(uuid, text, text, uuid, text, text, boolean) from public, anon, authenticated;

-- Automatic proposal (as in 20261118120300). Rhythm requests take the next time in the plan's own ranking.
create or replace function private.schedule_try_auto_propose(rid uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.campaign_schedule_requests%rowtype;
  slot text;
  hosts uuid[];
begin
  select * into r from public.campaign_schedule_requests where id = rid;
  if not found or not r.auto_propose or r.status <> 'consensus' then
    return false;
  end if;
  if r.rhythm then
    select o.v into slot
      from jsonb_array_elements_text(coalesce(r.rhythm_info -> 'order', '[]'::jsonb)) with ordinality o(v, n)
     where not (o.v = any (r.declined_slots))
       and exists (select 1 from jsonb_array_elements(r.slots) e where e ->> 'id' = o.v and (e ->> 'start')::timestamptz > now())
       and private.schedule_unanimous(rid, o.v)
     order by o.n
     limit 1;
  else
    slot := private.schedule_best_slot(rid);
  end if;
  if slot is null then
    return false;
  end if;
  hosts := private.schedule_eligible_hosts(rid);
  begin
    if r.rhythm and r.format = 'in_person' and r.created_by = any (hosts) then
      perform private.schedule_write_proposal(rid, slot, 'in_person', r.created_by, null, null, true);
    elsif r.format in ('in_person', 'either') and cardinality(hosts) = 1 then
      perform private.schedule_write_proposal(rid, slot, 'in_person', hosts[1], null, null, true);
    elsif r.format in ('online', 'either') then
      -- a link the DM saved earlier is kept; otherwise the meeting is in the Fog
      perform private.schedule_write_proposal(rid, slot, 'online', null, r.default_link, case when r.default_link is not null then 'manual' end, true);
    else
      return false;
    end if;
  exception when others then
    return false;
  end;
  return true;
end;
$$;
revoke all on function private.schedule_try_auto_propose(uuid) from public, anon, authenticated;

-- "I can't make it" (as in 20261115120100). For a rhythm plan, also: that day goes into the person's busy dates, the
-- other offered times that day are declined (the time is recorded, never who), and when no offered time is left a new
-- plan is made at once from everyone's updated times.
create or replace function public.decline_schedule(rid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r public.campaign_schedule_requests%rowtype;
  v_slot jsonb;
  v_tz text;
  v_day date;
  v_more text[];
begin
  select * into r from public.campaign_schedule_requests where id = rid for update;
  if not found or me is null or not (me = any (r.required_users)) or r.status <> 'awaiting_confirmation' then
    raise exception 'There is nothing for you to decline.' using errcode = '42501';
  end if;
  delete from public.campaign_schedule_confirmations c where c.request_id = rid and c.round = r.round;
  update public.campaign_schedule_requests
     set status = 'consensus', proposal = null,
         declined_slots = case when r.proposal ->> 'slot_id' is null then declined_slots else array_append(declined_slots, r.proposal ->> 'slot_id') end
   where id = rid;
  if r.rhythm and r.proposal ->> 'slot_id' is not null
     and exists (select 1 from public.campaign_members m where m.campaign_id = r.campaign_id and m.user_id = me and m.status = 'active') then
    select x.value into v_slot from jsonb_array_elements(r.slots) x where x.value ->> 'id' = r.proposal ->> 'slot_id';
    v_tz := coalesce((select mt.time_zone from public.campaign_member_times mt where mt.campaign_id = r.campaign_id and mt.user_id = me), 'UTC');
    v_day := ((v_slot ->> 'start')::timestamptz at time zone v_tz)::date;
    perform private.schedule_add_busy(r.campaign_id, me, v_day, v_day, null, 'declined');
    v_more := array(select x.value ->> 'id' from jsonb_array_elements(r.slots) x
                     where ((x.value ->> 'start')::timestamptz at time zone v_tz)::date = v_day
                        or ((x.value ->> 'end')::timestamptz at time zone v_tz)::date = v_day);
    update public.campaign_schedule_requests
       set declined_slots = array(select distinct y from unnest(declined_slots || v_more) y)
     where id = rid;
  end if;
  perform private.notify_user(r.campaign_id, r.created_by, 'schedule', 'A time was declined: ' || r.title, 'Someone can''t make the proposed time.', 'meetings/' || rid::text);
  if not private.schedule_try_auto_propose(rid) and r.rhythm then
    update public.campaign_schedule_requests set status = 'expired' where id = rid and status = 'consensus';
    perform private.schedule_rhythm_tick(r.campaign_id, true);
  end if;
end;
$$;

-- Browsers may call this (idempotent); since this file it also runs the rhythm for that campaign.
create or replace function public.process_schedule_requests(target_campaign uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  res jsonb;
begin
  if not (private.is_campaign_owner(target_campaign) or private.is_active_campaign_member(target_campaign)) then
    return jsonb_build_object('closed', 0, 'expired', 0, 'reminded', 0, 'confirmReminded', 0);
  end if;
  res := private.process_schedule_campaign(target_campaign);
  begin
    res := res || jsonb_build_object('rhythm', private.schedule_rhythm_tick(target_campaign, false) ->> 'status');
  exception when others then
    raise warning 'Scheduler rhythm for campaign % failed: %', target_campaign, sqlerrm;
    res := res || jsonb_build_object('rhythm', 'error');
  end;
  return res;
end;
$$;

-- What the background job runs: as before, then the rhythm of every campaign that has one switched on.
create or replace function private.process_all_schedule_requests()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c uuid;
  res jsonb;
  planned integer := 0;
  tot jsonb := jsonb_build_object('campaigns', 0, 'closed', 0, 'expired', 0, 'reminded', 0, 'confirmReminded', 0);
begin
  for c in select distinct campaign_id from public.campaign_schedule_requests where status in ('waiting', 'consensus', 'awaiting_confirmation') loop
    res := private.process_schedule_campaign(c);
    tot := jsonb_build_object('campaigns', (tot ->> 'campaigns')::int + 1,
      'closed', (tot ->> 'closed')::int + (res ->> 'closed')::int, 'expired', (tot ->> 'expired')::int + (res ->> 'expired')::int,
      'reminded', (tot ->> 'reminded')::int + (res ->> 'reminded')::int, 'confirmReminded', (tot ->> 'confirmReminded')::int + (res ->> 'confirmReminded')::int);
  end loop;
  for c in
    select p.id from public.campaigns p
     where p.status = 'active' and p.schedule_rhythm is not null and coalesce(private.schedule_json_int(p.schedule_rhythm -> 'every'), 0) > 0
  loop
    begin
      res := private.schedule_rhythm_tick(c, false);
      if res ->> 'status' in ('proposed', 'planned', 'asked') then
        planned := planned + 1;
      end if;
    exception when others then
      raise warning 'Scheduler rhythm for campaign % failed: %', c, sqlerrm;
    end;
  end loop;
  return tot || jsonb_build_object('planned', planned);
end;
$$;
revoke all on function private.process_all_schedule_requests() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. What people call
-- -----------------------------------------------------------------------------
-- Saves the caller's own usual week, busy dates and time zone in this campaign.
create or replace function public.save_schedule_times(target_campaign uuid, p_weekly jsonb, p_busy jsonb, p_time_zone text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k text;
  v jsonb;
  k2 text;
  v2 text;
  b jsonb;
  d_from date;
  d_to date;
  clean jsonb := '[]'::jsonb;
  zone text := nullif(btrim(coalesce(p_time_zone, '')), '');
begin
  if me is null or not private.is_active_campaign_member(target_campaign) then
    raise exception 'Only people in this campaign can save usual times here.' using errcode = '42501';
  end if;
  if p_weekly is null or jsonb_typeof(p_weekly) <> 'object' then
    raise exception 'The weekly grid isn''t valid.' using errcode = '22023';
  end if;
  for k, v in select x.key, x.value from jsonb_each(p_weekly) x loop
    if k not in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun') or jsonb_typeof(v) <> 'object' then
      raise exception 'The weekly grid isn''t valid.' using errcode = '22023';
    end if;
    for k2, v2 in select y.key, y.value #>> '{}' from jsonb_each(v) y loop
      if k2 not in ('morning', 'afternoon', 'evening', 'night') or v2 is null or v2 not in ('free', 'sometimes', 'no') then
        raise exception 'The weekly grid isn''t valid.' using errcode = '22023';
      end if;
    end loop;
  end loop;
  p_busy := coalesce(p_busy, '[]'::jsonb);
  if jsonb_typeof(p_busy) <> 'array' or jsonb_array_length(p_busy) > 60 then
    raise exception 'Keep at most 60 busy dates.' using errcode = '22023';
  end if;
  for b in select x.value from jsonb_array_elements(p_busy) x loop
    if jsonb_typeof(b) <> 'object' or coalesce(b ->> 'from', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       or coalesce(b ->> 'to', b ->> 'from') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'A busy date isn''t a valid date.' using errcode = '22023';
    end if;
    d_from := (b ->> 'from')::date;
    d_to := coalesce(b ->> 'to', b ->> 'from')::date;
    if d_to < d_from or d_to > d_from + 366 then
      raise exception 'A busy period must end after it starts and last at most a year.' using errcode = '22023';
    end if;
    clean := clean || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('from', d_from, 'to', d_to,
               'note', nullif(left(btrim(coalesce(b ->> 'note', '')), 80), ''),
               'source', case when b ->> 'source' in ('feed', 'declined') then b ->> 'source' end)));
  end loop;
  if zone is not null and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = zone) then
    raise exception 'That time zone isn''t known.' using errcode = '22023';
  end if;
  insert into public.campaign_member_times (campaign_id, user_id, weekly, busy, time_zone, set_at, updated_at)
  values (target_campaign, me, p_weekly, clean, zone, now(), now())
  on conflict (campaign_id, user_id) do update
    set weekly = excluded.weekly, busy = excluded.busy, time_zone = coalesce(excluded.time_zone, public.campaign_member_times.time_zone),
        set_at = now(), updated_at = now();
  return now();
end;
$$;

-- Adds one busy day or period to the caller's own row (the Feed's one-tap suggestion). True when it was added.
create or replace function public.add_schedule_busy(target_campaign uuid, p_from date, p_to date, p_note text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not private.is_active_campaign_member(target_campaign) then
    raise exception 'Only people in this campaign can add busy dates here.' using errcode = '42501';
  end if;
  if p_from is null or (p_to is not null and (p_to < p_from or p_to > p_from + 366)) then
    raise exception 'A busy period must end after it starts and last at most a year.' using errcode = '22023';
  end if;
  return private.schedule_add_busy(target_campaign, auth.uid(), p_from, p_to, p_note, 'feed');
end;
$$;

-- The DM's rhythm. every = 0 switches it off (nothing automatic happens; a running plan stays until cancelled).
create or replace function public.set_schedule_rhythm(target_campaign uuid, p_rhythm jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_every int;
  v_len int;
  v_ahead int;
  v_notice int;
  v_where text;
  v_link text;
  v_place text;
  v_title text;
begin
  if not private.is_campaign_owner(target_campaign) then
    raise exception 'Only the Dungeon Master can set the rhythm.' using errcode = '42501';
  end if;
  if not private.campaign_is_active(target_campaign) then
    raise exception 'Restore the campaign before scheduling.' using errcode = 'P0001';
  end if;
  if p_rhythm is null or jsonb_typeof(p_rhythm) <> 'object' then
    raise exception 'Choose how often you play.' using errcode = '22023';
  end if;
  v_every := coalesce(private.schedule_json_int(p_rhythm -> 'every'), -1);
  v_len := coalesce(private.schedule_json_int(p_rhythm -> 'length'), 240);
  v_ahead := coalesce(private.schedule_json_int(p_rhythm -> 'ahead'), 14);
  v_notice := coalesce(private.schedule_json_int(p_rhythm -> 'notice'), 3);
  v_where := coalesce(p_rhythm ->> 'where', 'fog');
  v_link := nullif(btrim(coalesce(p_rhythm ->> 'link', '')), '');
  v_place := left(btrim(coalesce(p_rhythm ->> 'place', '')), 200);
  v_title := left(coalesce(nullif(btrim(p_rhythm ->> 'title'), ''), 'Next session'), 120);
  if v_every not in (0, 1, 2, 4) then
    raise exception 'Choose every week, every 2 weeks, every 4 weeks, or off.' using errcode = '22023';
  end if;
  if v_len not between 60 and 480 or v_len % 30 <> 0 then
    raise exception 'Choose a session length between 1 and 8 hours.' using errcode = '22023';
  end if;
  if v_ahead not in (7, 14, 21) then
    raise exception 'Plan 1, 2 or 3 weeks ahead.' using errcode = '22023';
  end if;
  if v_notice not in (1, 2, 3, 5, 7) then
    raise exception 'Choose 1, 2, 3, 5 or 7 days of notice.' using errcode = '22023';
  end if;
  if v_where not in ('fog', 'link', 'in_person') then
    raise exception 'Choose where you meet.' using errcode = '22023';
  end if;
  if v_where = 'link' and (v_link is null or v_link !~ '^https://[^\s]{4,180}$') then
    raise exception 'The meeting link must start with https://.' using errcode = '22023';
  end if;
  update public.campaigns
     set schedule_rhythm = jsonb_build_object('every', v_every, 'length', v_len, 'ahead', v_ahead, 'notice', v_notice, 'where', v_where,
                                              'link', case when v_where = 'link' then v_link end,
                                              'place', case when v_where = 'in_person' then v_place end,
                                              'title', v_title, 'changed_at', now(), 'status', case when v_every = 0 then 'off' end)
   where id = target_campaign;
  if v_every = 0 then
    return jsonb_build_object('status', 'off');
  end if;
  return private.schedule_rhythm_tick(target_campaign, true);
end;
$$;

-- One-tap answer to the scheduler's personal question: the times the person can make (empty = none of them).
-- Their usual-times fit for the other offered times is kept; nothing negative is written.
create or replace function public.answer_schedule_ask(rid uuid, p_slots text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r public.campaign_schedule_requests%rowtype;
  v_ask jsonb;
  v_ids text[];
  v_av jsonb := '{}'::jsonb;
  v_s text;
  v_answered int;
begin
  select * into r from public.campaign_schedule_requests where id = rid for update;
  if not found or me is null or not r.rhythm or not (me = any (r.required_users)) then
    raise exception 'This question isn''t waiting for your answer.' using errcode = '42501';
  end if;
  if r.status not in ('waiting', 'consensus') or r.answers_closed or (r.responses_due is not null and r.responses_due < now()) then
    raise exception 'This question has closed.' using errcode = 'P0001';
  end if;
  if not private.campaign_is_active(r.campaign_id) then
    raise exception 'This campaign is archived.' using errcode = 'P0001';
  end if;
  select array_agg(x.value ->> 'id') into v_ids from jsonb_array_elements(r.slots) x;
  foreach v_s in array coalesce(p_slots, '{}'::text[]) loop
    if not (v_s = any (v_ids)) then
      raise exception 'That time isn''t part of this question.' using errcode = '22023';
    end if;
    v_av := v_av || jsonb_build_object(v_s, 'available');
  end loop;
  select mt.ask into v_ask from public.campaign_member_times mt where mt.campaign_id = r.campaign_id and mt.user_id = me;
  if v_ask is not null and v_ask ->> 'request_id' = rid::text then
    select v_av || coalesce(jsonb_object_agg(f.v, 'available'::text), '{}'::jsonb) into v_av
      from jsonb_array_elements_text(coalesce(v_ask -> 'fits', '[]'::jsonb)) f(v)
     where f.v = any (v_ids);
  end if;
  insert into public.campaign_schedule_responses (request_id, round, user_id, availability, can_host)
  values (rid, r.round, me, v_av, r.format = 'in_person' and me = r.created_by)
  on conflict (request_id, round, user_id) do update
    set availability = excluded.availability, can_host = public.campaign_schedule_responses.can_host or excluded.can_host, updated_at = now();
  update public.campaign_member_times
     set ask = ask || jsonb_build_object('answered_at', now(), 'answer', to_jsonb(coalesce(p_slots, '{}'::text[])))
   where campaign_id = r.campaign_id and user_id = me and ask ->> 'request_id' = rid::text;
  select count(*) into v_answered from public.campaign_schedule_responses x
   where x.request_id = rid and x.round = r.round and x.user_id = any (r.required_users);
  if v_answered >= cardinality(r.required_users) then
    perform private.schedule_finish_collection(rid, 'all_answered');
    update public.campaign_schedule_requests set suggestions = private.schedule_suggestions(rid), suggested_at = now() where id = rid and status = 'consensus';
  end if;
  return (select status from public.campaign_schedule_requests where id = rid);
end;
$$;

revoke all on function public.save_schedule_times(uuid, jsonb, jsonb, text), public.add_schedule_busy(uuid, date, date, text),
  public.set_schedule_rhythm(uuid, jsonb), public.answer_schedule_ask(uuid, text[]) from public, anon;
grant execute on function public.save_schedule_times(uuid, jsonb, jsonb, text), public.add_schedule_busy(uuid, date, date, text),
  public.set_schedule_rhythm(uuid, jsonb), public.answer_schedule_ask(uuid, text[]) to authenticated;

-- Background job: the existing job (every 10 minutes) now also runs the rhythm. Registered again only if pg_cron is
-- available (same name, so there is still one job); otherwise the scheduler-tick Edge Function calls
-- public.run_schedule_processing(), which runs the same function.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('fod-schedule-processing', '*/10 * * * *', 'select private.process_all_schedule_requests()');
      raise notice 'Scheduler background job: pg_cron job "fod-schedule-processing" runs every 10 minutes (now including the rhythm).';
    exception when others then
      raise notice 'pg_cron is available but the job could not be scheduled (%). Enable pg_cron in Database → Extensions and run this file again, or deploy the scheduler-tick Edge Function.', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available here: deploy the scheduler-tick Edge Function and call it on a schedule (see README).';
  end if;
end;
$$;
