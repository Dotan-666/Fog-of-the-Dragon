-- =============================================================================
-- Fog of the Dragon — the scheduler asks about one time at a time (owner, 2026-12-06)
--
-- "Make the scheduler messages more comfortable — each time it should ask about one option, an hour later it can ask
-- about another." A member whose usual times block some of a plan's offered times used to get one message listing
-- them all ("Could you make one of these?"). Now:
--   * the first message asks about ONE time, the best one they block: "Could you make it? <title>";
--   * "Yes" is final: their answer is recorded (that time plus the offered times their usual times already fit), and
--     they are not asked about the others;
--   * "No" while times are still left records nothing yet; an hour later (the 10-minute background job) the next best
--     time is asked, again alone. "No" to the last one is final (only their fitting times are recorded);
--   * a request that closed, ran past its deadline, or whose campaign was archived asks nothing more.
-- The ask (campaign_member_times.ask) gains: slots = the ONE time asked now ([] while waiting), queue = times still to
-- ask (best first), declined, alone = times only this person blocks, next_at = when the next question comes. Asks
-- made before this migration have no "queue" and behave exactly as before (several times, answered at once).
--
-- Changed (each copied verbatim from its latest definition; only the marked lines differ):
--   private.schedule_rhythm_plan          (from 20261205150000_schedule_plan_early.sql)  one-time ask + message
--   public.answer_schedule_ask            (from 20261204120000_schedule_usual_times.sql)  "no" with times left waits
--   private.process_all_schedule_requests (from 20261205120000_schedule_rhythm_default_on.sql)  calls the new step
-- New: private.schedule_ask_next() — asks the next time once next_at has passed.
--
-- Additive: no data rewrite, no policy change. Privileges as before (private functions: owner only). Safe to run again.
-- =============================================================================

-- One planning step for one campaign (as in 20261205150000; only the one-time-ask lines changed).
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
  v_early boolean;
  v_alone text[];
begin
  select * into c from public.campaigns where id = target for update skip locked;
  if not found then
    return jsonb_build_object('status', 'busy');
  end if;
  rh := private.schedule_rhythm_effective(c.schedule_rhythm);   -- never set = the default rhythm (20261205120000)
  v_every := coalesce(private.schedule_json_int(rh -> 'every'), 0);
  if c.status <> 'active' or rh is null or v_every <= 0 then
    return jsonb_build_object('status', 'off');
  end if;
  v_len := coalesce(private.schedule_json_int(rh -> 'length'), 240);
  v_ahead := coalesce(private.schedule_json_int(rh -> 'ahead'), 14);
  v_notice := coalesce(private.schedule_json_int(rh -> 'notice'), 3);
  v_where := coalesce(rh ->> 'where', 'fog');
  v_title := left(coalesce(nullif(btrim(rh ->> 'title'), ''), 'Next session'), 120);
  v_early := coalesce(rh -> 'early' = 'true'::jsonb, false);   -- plan the next session early (20261205150000)

  -- A plan whose offered times have all passed is over.
  update public.campaign_schedule_requests q set status = 'expired'
   where q.campaign_id = target and q.rhythm and q.status in ('waiting', 'consensus')
     and not exists (select 1 from jsonb_array_elements(q.slots) e where (e.value ->> 'start')::timestamptz > now());

  if exists (select 1 from public.campaign_meetings m where m.campaign_id = target and m.status = 'scheduled'
               and coalesce(m.ends_at, m.starts_at + interval '3 hours') > now()) then
    -- Planning early (20261205150000): one booked session doesn't block planning the one after it; a second does.
    if not v_early or (select count(*) from public.campaign_meetings m where m.campaign_id = target and m.status = 'scheduled'
                         and coalesce(m.ends_at, m.starts_at + interval '3 hours') > now()) > 1 then
      return jsonb_build_object('status', 'upcoming');
    end if;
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
  -- Planning early, the booked session counts too, so the next earliest time is always after it (no second plan for it).
  select max(m.starts_at) into v_last from public.campaign_meetings m
   where m.campaign_id = target and m.status in ('scheduled', 'completed') and (m.starts_at <= now() or v_early);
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
      -- Blocks at least one of the best times: asked individually, about ONE of those times (the best); after a "no",
      -- the next one an hour later (20261206120000). queue = the times still to ask about, best first; alone = the
      -- times only this person blocks ("works for everyone else").
      v_alone := array(select 's' || x.n from jsonb_array_elements(v_chosen) with ordinality x(value, n)
                        where ('s' || x.n) = any (v_block) and jsonb_array_length(x.value -> 'blockers') = 1 order by x.n);
      v_only := v_block[1] = any (v_alone);
      insert into public.campaign_member_times (campaign_id, user_id) values (target, v_u) on conflict do nothing;
      update public.campaign_member_times
         set ask = jsonb_build_object('request_id', v_rid, 'round', 1, 'slots', jsonb_build_array(v_block[1]), 'queue', to_jsonb(coalesce(v_block[2:], '{}'::text[])),
                                      'declined', '[]'::jsonb, 'alone', to_jsonb(v_alone), 'fits', to_jsonb(v_fit), 'only_me', v_only, 'asked_at', now())
       where campaign_id = target and user_id = v_u
      returning time_zone, set_at, nudged_at into v_row;
      v_asked := v_asked + 1;
      select private.schedule_when_text((e.value ->> 'start')::timestamptz, (e.value ->> 'end')::timestamptz, coalesce(v_row.time_zone, v_tz))
        into v_list
        from jsonb_array_elements(v_slots) e where e.value ->> 'id' = v_block[1];
      if v_row.set_at is null and v_row.nudged_at is null then
        perform private.notify_user(target, v_u, 'schedule', 'Set your usual times',
          'Tell the scheduler once when you can usually play. Nobody else sees them; they only help find times that suit everyone.', 'meetings');
        update public.campaign_member_times set nudged_at = now() where campaign_id = target and user_id = v_u;
      end if;
      perform private.notify_user(target, v_u, 'schedule', 'Could you make it? ' || v_title,
        v_list || case when v_only then ' works for everyone else.' else ' works for most of the party.' end || ' Could you make it?',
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

-- The member's answer (as in 20261204120000; only the one-time-ask lines changed).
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
  v_mine boolean;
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
  v_mine := v_ask is not null and v_ask ->> 'request_id' = rid::text;
  -- One time at a time (20261206120000): "no" while times are still to ask about records nothing yet; the next
  -- question comes an hour later (private.schedule_ask_next). Asked again before then: nothing changes.
  if v_mine and v_ask ? 'queue' and v_ask ->> 'answered_at' is null and cardinality(coalesce(p_slots, '{}'::text[])) = 0
     and jsonb_array_length(coalesce(v_ask -> 'queue', '[]'::jsonb)) > 0 then
    if jsonb_array_length(coalesce(v_ask -> 'slots', '[]'::jsonb)) > 0 then
      update public.campaign_member_times
         set ask = ask || jsonb_build_object('slots', '[]'::jsonb, 'declined', coalesce(ask -> 'declined', '[]'::jsonb) || coalesce(ask -> 'slots', '[]'::jsonb),
                                            'next_at', now() + interval '1 hour')
       where campaign_id = r.campaign_id and user_id = me;
    end if;
    return r.status;
  end if;
  if v_mine then
    select v_av || coalesce(jsonb_object_agg(f.v, 'available'::text), '{}'::jsonb) into v_av
      from jsonb_array_elements_text(coalesce(v_ask -> 'fits', '[]'::jsonb)) f(v)
     where f.v = any (v_ids);
  end if;
  insert into public.campaign_schedule_responses (request_id, round, user_id, availability, can_host)
  values (rid, r.round, me, v_av, r.format = 'in_person' and me = r.created_by)
  on conflict (request_id, round, user_id) do update
    set availability = excluded.availability, can_host = public.campaign_schedule_responses.can_host or excluded.can_host, updated_at = now();
  update public.campaign_member_times
     set ask = (ask - 'next_at') || jsonb_build_object('answered_at', now(), 'answer', to_jsonb(coalesce(p_slots, '{}'::text[])))
               || case when ask ? 'queue' then jsonb_build_object('queue', '[]'::jsonb) else '{}'::jsonb end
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
revoke all on function public.answer_schedule_ask(uuid, text[]) from public, anon;
grant execute on function public.answer_schedule_ask(uuid, text[]) to authenticated;

-- The next question for everyone who said "no" at least an hour ago and still has times left (new, 20261206120000).
-- Times already past are skipped; with none left the "no" becomes final, as if answered now.
create or replace function private.schedule_ask_next()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_q text[];
  v_next text;
  v_slot jsonb;
  v_tz text;
  v_only boolean;
  v_ids text[];
  v_av jsonb;
  v_answered int;
  n integer := 0;
begin
  for m in
    select mt.campaign_id, mt.user_id, mt.ask, mt.time_zone, q.id as rid, q.title, q.slots, q.round, q.format, q.created_by, q.required_users
      from public.campaign_member_times mt
      join public.campaign_schedule_requests q on q.id::text = mt.ask ->> 'request_id'
     where mt.ask ? 'queue' and mt.ask ? 'next_at' and mt.ask ->> 'answered_at' is null
       and (mt.ask ->> 'next_at')::timestamptz <= now()
       and q.rhythm and q.status = 'waiting' and not coalesce(q.answers_closed, false)
       and (q.responses_due is null or q.responses_due > now())
       and mt.user_id = any (q.required_users)
       and private.campaign_is_active(q.campaign_id)
     for update of mt skip locked
  loop
    v_next := null;
    v_slot := null;
    v_q := array(select jsonb_array_elements_text(m.ask -> 'queue'));
    while cardinality(v_q) > 0 loop
      select x.value into v_slot from jsonb_array_elements(m.slots) x where x.value ->> 'id' = v_q[1];
      v_q := v_q[2:];
      if v_slot is not null and (v_slot ->> 'start')::timestamptz > now() then
        v_next := v_slot ->> 'id';
        exit;
      end if;
      v_slot := null;
    end loop;
    if v_next is null then
      -- Nothing left to ask: the "no" is final (only the offered times their usual times fit).
      select array_agg(x.value ->> 'id') into v_ids from jsonb_array_elements(m.slots) x;
      select coalesce(jsonb_object_agg(f.v, 'available'::text), '{}'::jsonb) into v_av
        from jsonb_array_elements_text(coalesce(m.ask -> 'fits', '[]'::jsonb)) f(v) where f.v = any (v_ids);
      insert into public.campaign_schedule_responses (request_id, round, user_id, availability, can_host)
      values (m.rid, m.round, m.user_id, v_av, m.format = 'in_person' and m.user_id = m.created_by)
      on conflict (request_id, round, user_id) do nothing;
      update public.campaign_member_times
         set ask = (ask - 'next_at') || jsonb_build_object('queue', '[]'::jsonb, 'answered_at', now(), 'answer', '[]'::jsonb)
       where campaign_id = m.campaign_id and user_id = m.user_id;
      select count(*) into v_answered from public.campaign_schedule_responses x
       where x.request_id = m.rid and x.round = m.round and x.user_id = any (m.required_users);
      if v_answered >= cardinality(m.required_users) then
        perform private.schedule_finish_collection(m.rid, 'all_answered');
        update public.campaign_schedule_requests set suggestions = private.schedule_suggestions(m.rid), suggested_at = now() where id = m.rid and status = 'consensus';
      end if;
      continue;
    end if;
    v_only := coalesce(m.ask -> 'alone', '[]'::jsonb) ? v_next;
    update public.campaign_member_times
       set ask = (ask - 'next_at') || jsonb_build_object('slots', jsonb_build_array(v_next), 'queue', to_jsonb(coalesce(v_q, '{}'::text[])), 'only_me', v_only, 'asked_at', now())
     where campaign_id = m.campaign_id and user_id = m.user_id;
    v_tz := coalesce(m.time_zone,
      (select mt.time_zone from public.campaign_member_times mt where mt.campaign_id = m.campaign_id and mt.user_id = m.created_by), 'UTC');
    perform private.notify_user(m.campaign_id, m.user_id, 'schedule', 'Could you make it? ' || m.title,
      private.schedule_when_text((v_slot ->> 'start')::timestamptz, (v_slot ->> 'end')::timestamptz, v_tz)
        || case when v_only then ' works for everyone else.' else ' is the next best time for the party.' end || ' Could you make it?',
      'meetings/' || m.rid::text);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function private.schedule_ask_next() from public, anon, authenticated;

-- The background job (as in 20261205120000; it now also asks the next questions).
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
  asked_next integer := 0;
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
     where p.status = 'active' and coalesce(private.schedule_json_int(private.schedule_rhythm_effective(p.schedule_rhythm) -> 'every'), 0) > 0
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
  -- The next one-time question for people who said "no" an hour ago (20261206120000).
  begin
    asked_next := private.schedule_ask_next();
  exception when others then
    raise warning 'Scheduler next questions failed: %', sqlerrm;
  end;
  return tot || jsonb_build_object('planned', planned, 'askedNext', asked_next);
end;
$$;
revoke all on function private.process_all_schedule_requests() from public, anon, authenticated;
