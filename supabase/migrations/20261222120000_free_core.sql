-- =============================================================================
-- Free core (owner decision, 2026-12-22): every core tool is free forever for Dungeon Masters and players.
--
-- The website promises "players always join free" with no plans to choose. The CORE limits (people per campaign,
-- campaigns you join, characters, homebrew) are the same generous numbers on every plan, Free included.
-- Owner, 2026-12-22 (phase 2): a free account RUNS one active campaign as Dungeon Master. Supporters (public.supporters,
-- 20261223130000_foggie_credit_packs.sql) and subscriptions bought before the free core run as many as they like.
--
--                         before (Free / Adventurer / DM / Guildmaster)   now
--   Active campaigns run     2 / 4 / 8 / 20                                Free 1; older subscriptions 1000; Supporters 1000
--   People per campaign      6 / 7 / 8 / 10                                  10  (including the DM)
--   Campaigns joined         3 / 6 / 10 / 20                               1000  (no practical limit)
--   Characters               6 / 30 / 100 / 300                             300
--   Homebrew              2000 on every plan                               2000  (unchanged)
--
-- The AI pools: a free account has NO monthly allowance any more (textCredits 0). Instead every account gets 150 Gold
-- Coins once (20261223130000_foggie_credit_packs.sql), which never reset. Accounts that still have a paid plan keep
-- their monthly AI pools and larger storage. Picture storage (storageBytes) and the Meeting allowances (voiceHours,
-- videoHours; the feature was removed) are unchanged.
--
-- Part 2 (below): reading the Campaign Book on the site is free for everyone in the campaign. public.campaign_book and
-- public.campaign_book_design no longer require the paid unlock; they still require being the DM or an active member.
-- The clean export (the digital copy to print or save as a PDF), editing the book's text and the printed book stay paid
-- (my_campaign_book, save_campaign_book_design and the Paddle products are unchanged).
--
-- private.plan_limits changes in part 1; every check that reads it (the campaigns trigger, joining, the character limit)
-- picks the new numbers up. Nothing existing is removed. Safe to run again. Written 2026-12-22 on branch ux/free-core;
-- Applied to the FOD project on 2026-12-22 (supabase db push).
-- =============================================================================

create or replace function private.plan_limits(p_plan text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select (case private.plan_rank(p_plan)
    when 3 then jsonb_build_object('plan', 'guildmaster', 'rank', 3, 'title', 'Guildmaster',
      'textCredits', 6000, 'textDaily', 600, 'images', 40, 'imagesDaily', 4, 'listenCredits', 2400,
      'voiceHours', 100, 'videoHours', 30, 'storageBytes', 6::bigint * 1024 * 1024 * 1024)
    when 2 then jsonb_build_object('plan', 'fogger-of-the-dragons', 'rank', 2, 'title', 'Dungeon Master',
      'textCredits', 2500, 'textDaily', 250, 'images', 20, 'imagesDaily', 2, 'listenCredits', 1200,
      'voiceHours', 50, 'videoHours', 15, 'storageBytes', 3::bigint * 1024 * 1024 * 1024)
    when 1 then jsonb_build_object('plan', 'dungeon-master', 'rank', 1, 'title', 'Adventurer',
      'textCredits', 1500, 'textDaily', 150, 'images', 10, 'imagesDaily', 1, 'listenCredits', 0,
      'voiceHours', 30, 'videoHours', 0, 'storageBytes', 1::bigint * 1024 * 1024 * 1024)
    else jsonb_build_object('plan', 'warlord', 'rank', 0, 'title', 'Free',
      'textCredits', 0, 'textDaily', 0, 'images', 0, 'imagesDaily', 0, 'listenCredits', 0,
      'voiceHours', 5, 'videoHours', 0, 'storageBytes', 200::bigint * 1024 * 1024)
  end)
  -- the free core: the same on every plan, apart from the campaigns a free account runs as DM (1)
  || jsonb_build_object('campaignsRun', case when private.plan_rank(p_plan) = 0 then 1 else 1000 end,
       'partySize', 10, 'campaignsJoined', 1000, 'characters', 300, 'homebrew', 2000);
$$;
grant execute on function private.plan_limits(text) to authenticated;
revoke all on function private.plan_limits(text) from public;

-- =============================================================================
-- Part 2: the Campaign Book is free to read on the site.
-- The same functions as in 20261113120000_campaign_refinements.sql and 20261201120000_campaign_book_designs.sql,
-- without the private.campaign_book_unlocked check.
-- =============================================================================

create or replace function public.campaign_book(target_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.campaigns%rowtype;
begin
  if not (private.is_campaign_owner(target_campaign) or private.is_active_campaign_member(target_campaign)) then
    raise exception 'Campaign not found.' using errcode = 'P0002';
  end if;
  select * into c from public.campaigns where id = target_campaign;
  return jsonb_build_object(
    'campaign', jsonb_build_object('name', c.name, 'description', c.description, 'cover_url', c.image_url, 'started_at', c.started_at, 'created_at', c.created_at),
    'dm', (select p.display_name from public.profiles p where p.id = c.owner_id),
    'party', coalesce((select jsonb_agg(jsonb_build_object('player', coalesce(p.display_name, 'Player'), 'character', m.character_name) order by m.joined_at)
                         from public.campaign_members m left join public.profiles p on p.id = m.user_id
                        where m.campaign_id = c.id and m.status = 'active' and m.role = 'player'), '[]'::jsonb),
    'meetings', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'starts_at', t.starts_at, 'summary', t.summary) order by t.starts_at)
                            from public.campaign_meetings t where t.campaign_id = c.id and t.status = 'completed'), '[]'::jsonb),
    'memories', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'title', x.title, 'content', x.content, 'occurred_on', x.occurred_on,
                              'meeting_id', x.meeting_id, 'subject', x.subject, 'image_path', x.image_path, 'recap', x.recap)
                              order by x.occurred_on nulls last, x.created_at)
                            from public.campaign_memories x where x.campaign_id = c.id and x.status = 'published' and x.visibility = 'players'), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', h.kind, 'summary', h.summary, 'at', h.created_at) order by h.created_at)
                            from public.campaign_history h where h.campaign_id = c.id and h.kind in ('started', 'level_up')), '[]'::jsonb));
end;
$$;
revoke all on function public.campaign_book(uuid) from public, anon;
grant execute on function public.campaign_book(uuid) to authenticated;

create or replace function public.campaign_book_design(target_campaign uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d public.campaign_book_designs;
begin
  if not (private.is_campaign_owner(target_campaign) or private.is_active_campaign_member(target_campaign)) then
    raise exception 'Campaign not found.' using errcode = 'P0002';
  end if;
  select * into d from public.campaign_book_designs where campaign_id = target_campaign;
  if not found then return null; end if;
  return jsonb_build_object('html', d.html, 'source', d.source, 'version', d.version, 'updated_at', d.updated_at,
    'updated_by_name', (select p.display_name from public.profiles p where p.id = d.updated_by));
end;
$$;
revoke all on function public.campaign_book_design(uuid) from public, anon;
grant execute on function public.campaign_book_design(uuid) to authenticated;
