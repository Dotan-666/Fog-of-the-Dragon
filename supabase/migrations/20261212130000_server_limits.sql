-- =============================================================================
-- Plan limits enforced in the database (approved pricing, revision 2; owner decisions of 2026-12-11: "the doc" for
-- characters, and yes to enforcing campaigns, party size and joined campaigns on the server).
--
--                         Free  Adventurer  Dungeon Master  Guildmaster
--   Active campaigns run    2       4             8              20
--   People per campaign     6       7             8              10      (including the DM; the campaign owner's plan)
--   Campaigns joined        3       6            10              20      (as a player; your own plan)
--   Characters              6      30           100             300
--   Homebrew             2000    2000          2000            2000      (unchanged; already enforced)
--
-- Until now the first two were checked only in the browser, every plan could join 3 campaigns, and characters were
-- Free 3 / paid unlimited. Numbers come from private.plan_limits (migration 20261212120000_entitlements.sql).
--
-- Nothing existing is removed or changed: campaigns, members and characters above a new limit keep working (after a
-- downgrade too). Only NEW campaigns, re-activated campaigns, larger parties, joins and characters are refused, with a
-- message that says the limit and the plan. Safe to run again.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Campaigns you run, and the party size of each
-- -----------------------------------------------------------------------------
create or replace function private.enforce_campaign_plan_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim jsonb := private.plan_limits(private.user_plan(new.owner_id));
  max_run integer := (lim ->> 'campaignsRun')::integer;
  max_party integer := (lim ->> 'partySize')::integer;
  running integer;
begin
  -- Party size: a new campaign up to the plan's size; an existing one may keep (or lower) what it already has.
  if new.required_players > max_party
     and (tg_op = 'INSERT' or new.required_players > old.required_players) then
    raise exception 'Your % plan allows up to % people per campaign, including you.', lim ->> 'title', max_party
      using errcode = 'P0001', hint = 'party_limit';
  end if;
  -- Active campaigns: creating one, or bringing an archived one back.
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    perform pg_advisory_xact_lock(hashtext('campaigns_run:' || new.owner_id::text)); -- two tabs can't both take the last slot
    select count(*) into running from public.campaigns c where c.owner_id = new.owner_id and c.status = 'active' and c.id <> new.id;
    if running >= max_run then
      raise exception 'Your % plan allows up to % active campaigns. Archive one, or choose a larger plan.', lim ->> 'title', max_run
        using errcode = 'P0001', hint = 'campaign_limit';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_campaign_plan_limits() from public, anon, authenticated;

drop trigger if exists campaigns_plan_limits on public.campaigns;
create trigger campaigns_plan_limits before insert or update of status, required_players on public.campaigns
  for each row execute function private.enforce_campaign_plan_limits();

-- -----------------------------------------------------------------------------
-- 2. Joining: your plan's number of campaigns; the campaign owner's party size
--    (same as 20261107120000_player_campaign_limit.sql apart from the two limits)
-- -----------------------------------------------------------------------------
create or replace function public.join_campaign(code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  c public.campaigns%rowtype;
  members int;
  playing int;
  my_lim jsonb;
  player_limit int;
  seats int;
begin
  if me is null then
    raise exception 'Sign in to join a campaign.' using errcode = '28000';
  end if;
  select * into c from public.campaigns where invite_code = upper(btrim(code));
  if not found then
    raise exception 'No campaign has that invite code.' using errcode = 'P0002';
  end if;
  if c.owner_id = me then
    raise exception 'You are the Dungeon Master of this campaign.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.campaign_members m where m.campaign_id = c.id and m.user_id = me and m.status = 'active') then
    return c.id; -- already in
  end if;
  if c.status <> 'active' then
    raise exception 'This campaign is archived and can''t be joined.' using errcode = 'P0001';
  end if;
  if c.phase <> 'recruiting' then
    raise exception 'This campaign has already started.' using errcode = 'P0001';
  end if;

  -- One join at a time per user, so two parallel joins can't both pass the limit.
  perform pg_advisory_xact_lock(hashtext('join_campaign:' || me::text));
  my_lim := private.plan_limits(private.user_plan(me));
  player_limit := (my_lim ->> 'campaignsJoined')::integer;
  select count(*) into playing
  from public.campaign_members m
  join public.campaigns pc on pc.id = m.campaign_id
  where m.user_id = me and m.role = 'player' and m.status = 'active' and pc.status = 'active';
  if playing >= player_limit then
    raise exception 'Your % plan lets you play in % active campaigns at once. Leave one before joining another.', my_lim ->> 'title', player_limit
      using errcode = 'P0001', hint = 'join_limit';
  end if;

  -- Lock the campaign row so two people can't take the last seat at once. Seats: what the DM asked for, at most the
  -- campaign owner's plan (a player's own plan never enlarges someone else's campaign).
  perform 1 from public.campaigns where id = c.id for update;
  seats := least(c.required_players, (private.plan_limits(private.user_plan(c.owner_id)) ->> 'partySize')::integer);
  select count(*) into members from public.campaign_members m where m.campaign_id = c.id and m.status = 'active';
  if members >= seats then
    raise exception 'This campaign is full.' using errcode = 'P0001';
  end if;
  insert into public.campaign_members (campaign_id, user_id, role, status, joined_at)
  values (c.id, me, 'player', 'active', now())
  on conflict (campaign_id, user_id) do update set status = 'active';
  return c.id;
end;
$$;
revoke all on function public.join_campaign(text) from public, anon;
grant execute on function public.join_campaign(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Characters: 6 / 30 / 100 / 300 (null = unlimited is no longer returned)
-- -----------------------------------------------------------------------------
create or replace function private.character_limit(uid uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select (private.plan_limits(private.user_plan(uid)) ->> 'characters')::integer; $$;
revoke all on function private.character_limit(uuid) from public, anon, authenticated;

-- Same as 20261115120000_character_limit.sql apart from the message (it named "Free" and promised "unlimited").
create or replace function public.register_character(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  lim integer;
  used integer;
begin
  if me is null then
    raise exception 'Sign in to create characters.' using errcode = '28000';
  end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,64}$' then
    raise exception 'That is not a valid character id.' using errcode = '22023';
  end if;
  -- One registration at a time per user, so two tabs can't both take the last slot.
  perform pg_advisory_xact_lock(hashtext('character_registry:' || me::text));
  if exists (select 1 from public.character_registry r where r.user_id = me and r.character_id = p_id and r.deleted_at is null) then
    return public.character_usage();
  end if;
  lim := private.character_limit(me);
  select count(*) into used from public.character_registry r where r.user_id = me and r.deleted_at is null;
  if lim is not null and used >= lim then
    raise exception 'Your % plan allows up to % characters. Delete one, or choose a larger plan.', private.plan_limits(private.user_plan(me)) ->> 'title', lim
      using errcode = 'P0001', hint = 'character_limit';
  end if;
  insert into public.character_registry (user_id, character_id) values (me, p_id)
  on conflict (user_id, character_id) do update set deleted_at = null, created_at = now();
  return public.character_usage();
end;
$$;
