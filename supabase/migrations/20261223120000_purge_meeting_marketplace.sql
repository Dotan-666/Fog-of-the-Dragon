-- =====================================================================================================================
-- Purge: Meeting in the Fog, the Community Marketplace and the Creator Program (owner's "Go", 2026-12-22)
--
-- Applied to the FOD project on 2026-12-22 (supabase db push). Safe to run twice.
--
-- The website code for these features was deleted on branch cleanup/purge-and-routing (JS/Campaign/meeting/,
-- clip-that.js, the marketplace pages, fog-cart.js, creators.html, the Edge Functions meeting-fog and
-- marketplace-review). This file stops what still RUNS on the server for them and removes what nothing uses.
--
-- What it does
--   1. Stops the two pg_cron jobs of Meeting in the Fog (fod-meeting-meter every minute, fod-capacity every 15 min).
--      The scheduler's job (fod-schedule-processing) is not touched.
--   2. Stops new Meeting rooms: drops the trigger that opened a room for every meeting held "in the Fog", and closes
--      any room still open.
--   3. Revokes the Meeting functions from signed-in users (nothing in the app calls them any more).
--   4. Stops the AI listing review: removes its queue trigger and makes ai_publish_listing uncallable.
--
-- NO TABLE IS DROPPED (owner, 2026-12-22: keep historical tables intact). marketplace_ai_reviews,
-- creator_applications and the three *_backup_20261125 tables stay exactly as they are, rows included.
--
-- What it KEEPS, on purpose (removing these would break things that still work)
--   * marketplace_orders / _order_items / _settings / _store_products / _listings / _library and the functions in
--     20261117120000_marketplace.sql (fulfil_order, unlock_campaign_book, plan_price, notify_account, is_test_owner,
--     marketplace_access, …): the Campaign Book purchase and the billing pages are built on them.
--   * marketplace_moderators and dev_test_owners: used by is_moderator / is_test_owner inside other policies.
--   * The scheduler functions defined in 20261118120300_meeting_in_the_fog.sql (schedule_try_auto_propose,
--     schedule_write_proposal, confirm_schedule): the next-session scheduler runs on them.
--   * meeting_rooms, meeting_room_participants, meeting_usage and the capacity_* tables: admin_overview() still reads
--     them (its numbers simply stay at zero), and they hold the history of calls already made. They are kept
--     for good, like every other historical table.
--   * campaign_meetings.venue: old meetings keep 'fog'; the website shows them without a place.
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Cron jobs
-- ---------------------------------------------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    if exists (select 1 from cron.job where jobname = 'fod-meeting-meter') then perform cron.unschedule('fod-meeting-meter'); end if;
    if exists (select 1 from cron.job where jobname = 'fod-capacity') then perform cron.unschedule('fod-capacity'); end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. No new rooms; close the open ones
-- ---------------------------------------------------------------------------------------------------------------------
drop trigger if exists campaign_meetings_fog_room on public.campaign_meetings;

do $$
begin
  if to_regclass('public.meeting_rooms') is not null then
    update public.meeting_rooms set status = 'closed', closed_at = coalesce(closed_at, now()) where status <> 'closed';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Meeting functions: no longer callable from the website
-- ---------------------------------------------------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.open_meeting_room(uuid, uuid, text)',
    'public.close_meeting_room(uuid)',
    'public.leave_meeting_room(uuid)',
    'public.meeting_join_grant(uuid)',
    'public.meeting_heartbeat(uuid)',
    'public.meeting_now()',
    'public.set_room_audio_state(uuid, bigint, jsonb)',
    'public.meeting_allowance(uuid)',
    'public.meeting_meter_apply(uuid, jsonb)',
    'public.meeting_meter_rooms()',
    'public.my_meeting_time()'
  ] loop
    if to_regprocedure(f) is not null then
      execute format('revoke all on function %s from public, anon, authenticated', f);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. AI listing review: nothing new is queued and the review can't be published (its tables are kept)
-- ---------------------------------------------------------------------------------------------------------------------
drop trigger if exists marketplace_queue_notify on public.marketplace_listings;
do $$
begin
  if to_regprocedure('public.ai_publish_listing(uuid, timestamptz)') is not null then
    revoke all on function public.ai_publish_listing(uuid, timestamptz) from public, anon, authenticated;
  end if;
end $$;
