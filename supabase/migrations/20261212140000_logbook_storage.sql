-- =============================================================================
-- Logbook: the full Logbook on every plan, with a picture-storage allowance per account (approved pricing, revision 2,
-- §7; launch brief of 2026-12-11).
--
--   Text memories, quotes, recaps, session notes and video LINKS (YouTube etc.)   unlimited on every plan
--   Pictures (Logbook pictures, maps, campaign covers, adventure / homebrew images) count toward the account's storage:
--       Free 200 MB · Adventurer 1 GB · Dungeon Master 3 GB · Guildmaster 6 GB  (private.plan_limits → storageBytes)
--   Still: 3 MB per Logbook picture (bucket limit), JPEG / PNG / WebP only, no video or audio files.
--
-- Accounting (blocks the obvious bypasses):
--   * A campaign's files count for the campaign OWNER, whoever uploads (today only the DM can), archived campaigns too.
--   * Covers and adventure / homebrew images count for the person whose folder they are in.
--   * Foggie's generated pictures are not counted here: they are limited by the monthly picture allowance.
-- Enforcement is in the storage upload policies, so calling the storage API directly can't skip it. Storage records a
-- file's size only after the policy check, so each upload reserves the bucket's largest file size (3 MB for Logbook
-- pictures and maps, 2 MB for content images, 1 MB for covers): at most that much room is left unused, and parallel
-- uploads can overshoot by at most one file each. 200 pictures per campaign per day (an abuse guard).
-- Over the allowance (after a downgrade too) nothing is deleted or hidden: new uploads are refused until there is room.
--
-- Additive: policies are replaced with the same conditions plus the room check; no file or row is changed.
-- Safe to run again.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The full Logbook for every plan (pictures and video links, within the storage allowance)
-- -----------------------------------------------------------------------------
-- Was: the owner's plan is Adventurer or above. Every function that asks (write policies, the book, the Logbook page)
-- now gets "yes" for any campaign that exists.
create or replace function private.campaign_has_memories(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.campaigns c where c.id = target); $$;

-- -----------------------------------------------------------------------------
-- 2. Storage used and allowed
-- -----------------------------------------------------------------------------
create or replace function private.storage_used(p_owner uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0)::bigint
    from storage.objects o
   where (o.bucket_id = 'campaign-memories'
          and split_part(o.name, '/', 1) in (select c.id::text from public.campaigns c where c.owner_id = p_owner))
      or (o.bucket_id in ('campaign-covers', 'content-images') and split_part(o.name, '/', 1) = p_owner::text);
$$;
revoke all on function private.storage_used(uuid) from public, anon, authenticated;

create or replace function private.storage_allowed(p_owner uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$ select (private.plan_limits(private.user_plan(p_owner)) ->> 'storageBytes')::bigint; $$;
revoke all on function private.storage_allowed(uuid) from public, anon, authenticated;

-- True when a file of up to p_max_bytes still fits.
create or replace function private.storage_has_room(p_owner uuid, p_max_bytes bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select p_owner is not null and private.storage_used(p_owner) + p_max_bytes <= private.storage_allowed(p_owner); $$;
revoke all on function private.storage_has_room(uuid, bigint) from public, anon;
grant execute on function private.storage_has_room(uuid, bigint) to authenticated; -- called by the upload policies (as the uploader)

-- Abuse guard: at most 200 pictures uploaded per campaign per day.
create or replace function private.campaign_uploads_ok(p_campaign uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from storage.objects o
           where o.bucket_id = 'campaign-memories' and split_part(o.name, '/', 1) = p_campaign::text
             and o.created_at > now() - interval '1 day') < 200;
$$;
revoke all on function private.campaign_uploads_ok(uuid) from public, anon;
grant execute on function private.campaign_uploads_ok(uuid) to authenticated;

-- The owner of the campaign a Logbook picture or map belongs to (null when the path is neither).
create or replace function private.campaign_file_owner(p_name text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.owner_id from public.campaigns c
   where c.id = coalesce(private.memory_object_campaign(p_name), private.map_object_campaign(p_name));
$$;
revoke all on function private.campaign_file_owner(text) from public, anon;
grant execute on function private.campaign_file_owner(text) to authenticated;

-- What the signed-in person sees: their storage (all campaigns they own plus their own folders).
create or replace function public.my_storage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  lim jsonb;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  lim := private.plan_limits(private.user_plan(me));
  return jsonb_build_object('used', private.storage_used(me), 'allowed', (lim ->> 'storageBytes')::bigint,
    'plan', lim ->> 'plan', 'title', lim ->> 'title', 'maxPicture', 3145728);
end;
$$;
revoke all on function public.my_storage() from public, anon;
grant execute on function public.my_storage() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Upload policies: the same rules as before, plus "it fits" (and the daily guard for campaign pictures)
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.objects') is not null then
    -- Logbook pictures: <campaign>/<players|dm>/<file> — the DM uploads (was: plan permitting).
    execute 'drop policy if exists "Memory images: the DM uploads (plan permitting)" on storage.objects';
    execute 'drop policy if exists "Memory images: the DM uploads (storage permitting)" on storage.objects';
    execute $p$create policy "Memory images: the DM uploads (storage permitting)" on storage.objects for insert to authenticated
      with check (bucket_id = 'campaign-memories' and private.memory_object_campaign(name) is not null
        and (select private.is_campaign_owner(private.memory_object_campaign(name)))
        and (select private.storage_has_room(private.campaign_file_owner(name), 3145728))
        and (select private.campaign_uploads_ok(private.memory_object_campaign(name))))$p$;
    -- Maps: <campaign>/maps/<file> — the DM uploads.
    execute 'drop policy if exists "Map images: the DM uploads" on storage.objects';
    execute $p$create policy "Map images: the DM uploads" on storage.objects for insert to authenticated
      with check (bucket_id = 'campaign-memories' and private.map_object_campaign(name) is not null
        and (select private.is_campaign_owner(private.map_object_campaign(name)))
        and (select private.storage_has_room(private.campaign_file_owner(name), 3145728))
        and (select private.campaign_uploads_ok(private.map_object_campaign(name))))$p$;
    -- Campaign covers: own folder.
    execute 'drop policy if exists "Covers: upload to own folder" on storage.objects';
    execute $p$create policy "Covers: upload to own folder" on storage.objects for insert to authenticated
      with check (bucket_id = 'campaign-covers' and (storage.foldername(name))[1] = (select auth.uid())::text
        and (select private.storage_has_room(auth.uid(), 1048576)))$p$;
    execute 'drop policy if exists "Covers: replace own files" on storage.objects';
    execute $p$create policy "Covers: replace own files" on storage.objects for update to authenticated
      using (bucket_id = 'campaign-covers' and (storage.foldername(name))[1] = (select auth.uid())::text)
      with check (bucket_id = 'campaign-covers' and (storage.foldername(name))[1] = (select auth.uid())::text
        and (select private.storage_has_room(auth.uid(), 1048576)))$p$;
    -- Adventure and homebrew images: own folder.
    execute 'drop policy if exists "Content images: upload to own folder" on storage.objects';
    execute $p$create policy "Content images: upload to own folder" on storage.objects for insert to authenticated
      with check (bucket_id = 'content-images' and (storage.foldername(name))[1] = (select auth.uid())::text
        and (storage.foldername(name))[2] in ('adventures', 'homebrew')
        and (select private.storage_has_room(auth.uid(), 2097152)))$p$;
    execute 'drop policy if exists "Content images: replace own files" on storage.objects';
    execute $p$create policy "Content images: replace own files" on storage.objects for update to authenticated
      using (bucket_id = 'content-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
      with check (bucket_id = 'content-images' and (storage.foldername(name))[1] = (select auth.uid())::text
        and (select private.storage_has_room(auth.uid(), 2097152)))$p$;
  end if;
end;
$$;
