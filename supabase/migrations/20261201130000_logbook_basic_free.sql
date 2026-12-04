-- Logbook: a basic version for every plan.
--
-- Decided by the site owner on 2026-12-01: "only the most basic version is for free". Until now writing any memory
-- needed the campaign DM's plan to include the Logbook (private.campaign_has_memories: Adventurer or Dungeon Master).
-- Now:
--   Every plan (the basic Logbook): the campaign DM writes, edits and publishes text memories of every kind: formatted
--     text, text boxes, quotes, recaps, players / DM-only, drafts.
--   Adventurer and Dungeon Master (unchanged): pictures (the main picture, image_path, and pictures inside the text),
--     embedded video links, Foggy-assisted recaps (gated by Foggy itself) and the campaign book (campaign_book_unlocked).
--
-- Only the two write policies change. Reading, deleting, the picture bucket's policies (uploads still need the plan) and
-- every other rule stay as they were. Safe to run more than once.

-- Text-only content: no picture or video blocks (they need the plan).
create or replace function private.memory_is_text_only(p_image_path text, p_content text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_image_path is null and coalesce(p_content, '') !~* '(data-mem-path|data-video|<img|<iframe|<video)';
$$;
grant execute on function private.memory_is_text_only(text, text) to authenticated;
revoke all on function private.memory_is_text_only(text, text) from public;

drop policy if exists "Memories: the DM writes (plan permitting)" on public.campaign_memories;
drop policy if exists "Memories: the DM writes (basic for every plan)" on public.campaign_memories;
create policy "Memories: the DM writes (basic for every plan)" on public.campaign_memories for insert to authenticated
  with check (
    created_by = (select auth.uid()) and (select private.is_campaign_owner(campaign_id))
    and (select private.campaign_is_active(campaign_id))
    and ((select private.campaign_has_memories(campaign_id)) or private.memory_is_text_only(image_path, content))
  );

drop policy if exists "Memories: the DM edits (plan permitting)" on public.campaign_memories;
drop policy if exists "Memories: the DM edits (basic for every plan)" on public.campaign_memories;
create policy "Memories: the DM edits (basic for every plan)" on public.campaign_memories for update to authenticated
  using ((select private.is_campaign_owner(campaign_id)) and (select private.campaign_is_active(campaign_id)))
  with check (
    (select private.is_campaign_owner(campaign_id))
    and ((select private.campaign_has_memories(campaign_id)) or private.memory_is_text_only(image_path, content))
  );
