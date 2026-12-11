-- =============================================================================
-- Fog of the Dragon — plan the next session early (owner, 2026-12-05)
--
-- "Add a setting to the scheduler to start next plan before the current one happens." Campaign Settings → Scheduling
-- gets a DM switch, "Plan the next session as soon as one is booked", stored in the rhythm as "early": true.
--
-- Off (the default, and every rhythm already stored or never chosen: "early" absent = off): exactly as before. A booked
-- session that is still ahead stops all planning ('upcoming') until it has been played.
--
-- On: one booked session that is still ahead no longer blocks planning. The plan is for the session after it:
--   earliest = greatest(now + notice, start of the latest scheduled or completed session + every x 7 - 2 days)
--   (the booked session now counts, so the earliest time is always past it), and planning starts only once that
--   earliest time is inside the "plan ahead" window; until then the outcome is 'later' with plan_from, as before.
--   Unchanged: never two requests at once ('running'), at most one plan a day, a cancelled plan pauses until the next
--   period. It cannot loop: once that plan's session is booked, the earliest time moves past it, and with two booked
--   sessions ahead the outcome is 'upcoming' again (it plans at most one session beyond the next).
--
-- Changed (each copied verbatim from its latest definition; only the marked lines differ):
--   private.schedule_rhythm_plan   (from 20261205120000_schedule_rhythm_default_on.sql)  reads "early"; the
--                                  'upcoming' guard and the v_last query
--   public.set_schedule_rhythm     (from 20261204120000_schedule_usual_times.sql)  accepts "early" (true / false /
--                                  null / left out; anything else is refused) and stores it as a boolean
-- private.schedule_rhythm_effective is unchanged: a stored rhythm is used as it is, so "early" is kept; the default
-- rhythm has no "early", which means off.
--
-- Additive: no data rewrite, no policy change. Privileges as before. Safe to run again.
-- =============================================================================

-- One planning step for one campaign (as in 20261205120000; only the "early" lines changed).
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

-- The DM's rhythm. every = 0 switches it off (nothing automatic happens; a running plan stays until cancelled).
-- As in 20261204120000; "early" (plan the next session as soon as one is booked) is accepted and stored.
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
  v_early boolean;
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
  if jsonb_typeof(p_rhythm -> 'early') not in ('boolean', 'null') then
    raise exception 'Planning the next session early is either on or off.' using errcode = '22023';
  end if;
  v_early := coalesce((p_rhythm ->> 'early')::boolean, false);   -- left out = off, as before (20261205150000)
  update public.campaigns
     set schedule_rhythm = jsonb_build_object('every', v_every, 'length', v_len, 'ahead', v_ahead, 'notice', v_notice, 'where', v_where,
                                              'link', case when v_where = 'link' then v_link end,
                                              'place', case when v_where = 'in_person' then v_place end,
                                              'title', v_title, 'early', v_early,
                                              'changed_at', now(), 'status', case when v_every = 0 then 'off' end)
   where id = target_campaign;
  if v_every = 0 then
    return jsonb_build_object('status', 'off');
  end if;
  return private.schedule_rhythm_tick(target_campaign, true);
end;
$$;

revoke all on function public.set_schedule_rhythm(uuid, jsonb) from public, anon;
grant execute on function public.set_schedule_rhythm(uuid, jsonb) to authenticated;
