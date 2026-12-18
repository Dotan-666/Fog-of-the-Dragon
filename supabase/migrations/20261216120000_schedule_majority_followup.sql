-- =============================================================================
-- Fog of the Dragon — the scheduler keeps asking instead of giving up (owner, 2026-12-16)
--
-- "When it can't find an hour by the regular hours it asks people about times. It shouldn't just say there is no time:
--  it should ask, one at a time, about times that the majority can."
--
-- Until now an automatic plan offered the best three times (fewest people blocked) and asked each blocked person about
-- ONE time at a time. When those people said "no", the plan ended with "No time works for everyone" and left the next
-- step to the DM.
--
-- Now, when every offered time of an automatic plan has been answered (or the answers closed) and none works for
-- everyone, the scheduler plans a FOLLOW-UP before telling the DM anything:
--   * it looks again at the party's usual times and picks the next best times that a MAJORITY can make (at most
--     greatest(1, (party - 1) / 2) people blocked: 1 of 2-4, 2 of 5-6, 3 of 7-8, ...), best first, one per day;
--   * times that overlap anything already offered in this chain are skipped (a "no" to Friday 19:00 is not asked again
--     as Friday 20:00), and the window grows by a week each time (never beyond 28 days from the start);
--   * the people who block the new times are asked as before, one person and one time at a time ("Could you make
--     it?", the next time an hour after a "no"); people who fit are filled in from their usual times;
--   * the follow-up is a new automatic request (rhythm_info: attempt, tried, prev); the one it follows is marked
--     expired. At most 2 follow-ups. The DM hears once "Still looking" and only after the last one "No time works for
--     everyone", with the closest option, as before.
--
-- Changed: private.schedule_finish_collection (from 20261117120100_scheduler_background.sql): an automatic plan with
-- no common time starts a follow-up first. New: private.schedule_followup(uuid).
-- Additive: no data rewrite, no policy change; private functions stay owner-only. Safe to run again.
-- =============================================================================

create or replace function private.schedule_followup(rid uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.campaign_schedule_requests%rowtype;
  c public.campaigns%rowtype;
  rh jsonb;
  v_attempt int;
  v_notice int;
  v_members uuid[];
  v_n int;
  v_max int;
  v_tz text;
  v_udow int;
  v_uhour int;
  v_from timestamptz;
  v_to timestamptz;
  v_tried jsonb;
  cand record;
  v_chosen jsonb := '[]'::jsonb;
  v_days date[] := '{}';
  v_slots jsonb := '[]'::jsonb;
  v_ord jsonb := '[]'::jsonb;
  v_i int := 0;
  v_ch jsonb;
  v_new uuid;
  v_u uuid;
  v_block text[];
  v_fit text[];
  v_alone text[];
  v_only boolean;
  v_asked int := 0;
  v_first timestamptz;
  v_due timestamptz;
  v_row record;
  v_list text;
  v_in_person boolean;
begin
  select * into r from public.campaign_schedule_requests where id = rid for update;
  if not found or not r.rhythm or r.status not in ('waiting', 'consensus') then
    return null;
  end if;
  v_attempt := coalesce(private.schedule_json_int(r.rhythm_info -> 'attempt'), 0) + 1;
  if v_attempt > 2 then
    return null;
  end if;
  select * into c from public.campaigns where id = r.campaign_id;
  if not found or c.status <> 'active' then
    return null;
  end if;
  rh := private.schedule_rhythm_effective(c.schedule_rhythm);
  v_notice := coalesce(private.schedule_json_int(rh -> 'notice'), 3);

  select array_agg(m.user_id order by m.joined_at) into v_members
    from public.campaign_members m where m.campaign_id = r.campaign_id and m.status = 'active';
  v_n := coalesce(cardinality(v_members), 0);
  if v_n < 2 then
    return null;
  end if;
  v_max := greatest(1, (v_n - 1) / 2);   -- a time is "for the majority" when at most this many people block it

  v_tz := coalesce(
    (select mt.time_zone from public.campaign_member_times mt where mt.campaign_id = r.campaign_id and mt.user_id = c.owner_id and mt.time_zone is not null),
    (select mt.time_zone from public.campaign_member_times mt where mt.campaign_id = r.campaign_id and mt.time_zone is not null order by mt.updated_at desc limit 1),
    'UTC');
  select x.dow, x.hr into v_udow, v_uhour
    from (select extract(isodow from (m.starts_at at time zone v_tz))::int as dow, extract(hour from (m.starts_at at time zone v_tz))::int as hr, m.starts_at
            from public.campaign_meetings m
           where m.campaign_id = r.campaign_id and m.status in ('scheduled', 'completed') and m.starts_at <= now()
           order by m.starts_at desc limit 6) x
   group by x.dow, x.hr
   order by count(*) desc, max(x.starts_at) desc
   limit 1;

  v_from := greatest(coalesce((r.rhythm_info ->> 'from')::timestamptz, now()), now() + make_interval(days => v_notice));
  v_to := least(coalesce((r.rhythm_info ->> 'to')::timestamptz, v_from + interval '14 days') + make_interval(days => 7 * v_attempt), v_from + interval '28 days');
  -- Every time offered so far in this chain (earlier rounds and this one): never offered again, nor anything overlapping it.
  v_tried := coalesce(r.rhythm_info -> 'tried', '[]'::jsonb)
             || coalesce((select jsonb_agg(jsonb_build_object('start', e.value -> 'start', 'end', e.value -> 'end')) from jsonb_array_elements(r.slots) e), '[]'::jsonb);

  for cand in
    select * from private.schedule_rhythm_candidates(r.campaign_id, v_from, v_to, coalesce(r.duration_minutes, 240), v_tz, v_udow, v_uhour) x
     order by cardinality(x.blockers), x.sometimes, x.dist, x.starts
  loop
    exit when cardinality(cand.blockers) > v_max;    -- no majority can make this one, nor any later one (ordered by blockers)
    continue when exists (select 1 from jsonb_array_elements(v_tried) t
                           where cand.starts < (t.value ->> 'end')::timestamptz and cand.ends > (t.value ->> 'start')::timestamptz);
    continue when cand.local_day = any (v_days);
    v_days := v_days || cand.local_day;
    v_chosen := v_chosen || jsonb_build_array(jsonb_build_object('start', cand.starts, 'end', cand.ends, 'blockers', to_jsonb(cand.blockers), 'fits', cand.fits));
    exit when jsonb_array_length(v_chosen) >= 3;
  end loop;
  if jsonb_array_length(v_chosen) = 0 then
    return null;     -- no more times a majority can make: the DM decides
  end if;

  for v_ch in select x.value from jsonb_array_elements(v_chosen) x loop
    v_i := v_i + 1;
    v_slots := v_slots || jsonb_build_array(jsonb_build_object('id', 's' || v_i, 'start', v_ch -> 'start', 'end', v_ch -> 'end'));
    v_ord := v_ord || to_jsonb('s' || v_i);
  end loop;
  select min((e.value ->> 'start')::timestamptz) into v_first from jsonb_array_elements(v_slots) e;
  v_due := greatest(now() + interval '6 hours', least(now() + interval '2 days', v_first - interval '12 hours'));
  v_in_person := r.format = 'in_person';

  insert into public.campaign_schedule_requests
    (campaign_id, created_by, title, notes, format, duration_minutes, slots, responses_due, status, required_users,
     auto_propose, default_link, rhythm, rhythm_info)
  values
    (r.campaign_id, r.created_by, r.title, 'Planned automatically: the next best times, asked one at a time.', r.format, r.duration_minutes,
     private.schedule_clean_slots(v_slots), v_due, 'waiting', v_members, true, r.default_link, true,
     jsonb_build_object('kind', 'ask', 'order', v_ord, 'asked', 0, 'from', v_from, 'to', v_to, 'attempt', v_attempt, 'tried', v_tried, 'prev', rid))
  returning id into v_new;

  if v_in_person then
    insert into public.campaign_schedule_hosts (request_id, round, user_id, location, share_with_party)
    select v_new, 1, h.user_id, h.location, h.share_with_party
      from public.campaign_schedule_hosts h where h.request_id = rid and h.round = r.round
    on conflict (request_id, round, user_id) do nothing;
  end if;

  foreach v_u in array v_members loop
    v_block := array(select 's' || x.n from jsonb_array_elements(v_chosen) with ordinality x(value, n) where (x.value -> 'blockers') ? v_u::text order by x.n);
    v_fit := array(select 's' || x.n from jsonb_array_elements(v_chosen) with ordinality x(value, n) where not ((x.value -> 'blockers') ? v_u::text) order by x.n);
    if cardinality(v_block) = 0 then
      insert into public.campaign_schedule_responses (request_id, round, user_id, availability, can_host)
      values (v_new, 1, v_u, (select jsonb_object_agg(s.v, 'available'::text) from unnest(v_fit) s(v)), v_in_person and v_u = r.created_by);
    else
      v_alone := array(select 's' || x.n from jsonb_array_elements(v_chosen) with ordinality x(value, n)
                        where ('s' || x.n) = any (v_block) and jsonb_array_length(x.value -> 'blockers') = 1 order by x.n);
      v_only := v_block[1] = any (v_alone);
      insert into public.campaign_member_times (campaign_id, user_id) values (r.campaign_id, v_u) on conflict do nothing;
      update public.campaign_member_times
         set ask = jsonb_build_object('request_id', v_new, 'round', 1, 'slots', jsonb_build_array(v_block[1]), 'queue', to_jsonb(coalesce(v_block[2:], '{}'::text[])),
                                      'declined', '[]'::jsonb, 'alone', to_jsonb(v_alone), 'fits', to_jsonb(v_fit), 'only_me', v_only, 'asked_at', now())
       where campaign_id = r.campaign_id and user_id = v_u
      returning time_zone into v_row;
      v_asked := v_asked + 1;
      select private.schedule_when_text((e.value ->> 'start')::timestamptz, (e.value ->> 'end')::timestamptz, coalesce(v_row.time_zone, v_tz))
        into v_list
        from jsonb_array_elements(v_slots) e where e.value ->> 'id' = v_block[1];
      perform private.notify_user(r.campaign_id, v_u, 'schedule', 'Could you make it? ' || r.title,
        v_list || case when v_only then ' works for everyone else.' else ' works for most of the party.' end || ' Could you make it?',
        'meetings/' || v_new::text);
    end if;
  end loop;
  update public.campaign_schedule_requests set rhythm_info = rhythm_info || jsonb_build_object('asked', v_asked) where id = v_new;

  -- The plan this one follows is over; the DM hears once that the scheduler is still looking.
  update public.campaign_schedule_requests set status = 'expired', updated_at = now() where id = rid;
  if v_attempt = 1 then
    perform private.notify_user(r.campaign_id, r.created_by, 'schedule', 'Still looking: ' || r.title,
      'No offered time suited everyone, so the scheduler is asking about the next best times that most of the party can make, one person and one time at a time. You will be told the moment one works for everyone.',
      'meetings/' || v_new::text);
  end if;

  if v_asked = 0 then
    update public.campaign_schedule_requests
       set status = 'consensus', suggestions = private.schedule_suggestions(v_new), suggested_at = now()
     where id = v_new;
    perform private.schedule_try_auto_propose(v_new);
  end if;
  return v_new;
end;
$$;
revoke all on function private.schedule_followup(uuid) from public, anon, authenticated;

-- Answering is over (everyone answered, or the deadline passed). Same as 20261117120100, except that an automatic plan
-- with no time for everyone first plans a follow-up (above); only when there is none does the DM hear "no time".
create or replace function private.schedule_finish_collection(rid uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.campaign_schedule_requests%rowtype;
  sug jsonb;
  best jsonb;
  body text;
  v_follow uuid;
  v_tries int;
begin
  select * into r from public.campaign_schedule_requests where id = rid for update;
  if not found or r.status not in ('waiting', 'consensus') then return; end if;
  sug := private.schedule_suggestions(rid);
  best := sug -> 0;
  update public.campaign_schedule_requests
     set status = 'consensus', suggestions = sug, suggested_at = now(), answers_closed = answers_closed or p_reason = 'deadline'
   where id = rid;
  if r.rhythm and (best is null or not (best ->> 'everyone')::boolean) then
    v_follow := private.schedule_followup(rid);
    if v_follow is not null then
      return;
    end if;
  end if;
  v_tries := coalesce(private.schedule_json_int(r.rhythm_info -> 'attempt'), 0);
  if r.dm_notified_at is null then
    body := case
      when best is null then 'No offered time is still possible. Start another round with new times.'
      when (best ->> 'everyone')::boolean then 'Best time: ' || to_char((best ->> 'start')::timestamptz, 'Dy DD Mon, HH24:MI') || ' UTC. Everyone can come' || case when best ->> 'format' = 'in_person' then ' (in person possible).' else '.' end
      else 'Closest option: ' || to_char((best ->> 'start')::timestamptz, 'Dy DD Mon, HH24:MI') || ' UTC, ' || (best ->> 'yes') || ' of ' || (best ->> 'total') || ' can come. No time works for everyone.'
           || case when v_tries > 0 then ' The scheduler already asked about ' || v_tries || ' more round' || case when v_tries = 1 then '' else 's' end || ' of the next best times.' else '' end end;
    perform private.notify_user(r.campaign_id, r.created_by, 'schedule',
      case when p_reason = 'deadline' then 'Answers closed: ' else 'Everyone answered: ' end || r.title, body, 'meetings/' || rid::text);
    update public.campaign_schedule_requests set dm_notified_at = now() where id = rid;
  end if;
  perform private.schedule_try_auto_propose(rid);
end;
$$;
revoke all on function private.schedule_finish_collection(uuid, text) from public, anon, authenticated;
