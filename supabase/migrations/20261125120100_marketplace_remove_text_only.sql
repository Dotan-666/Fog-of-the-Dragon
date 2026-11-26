-- =============================================================================
-- Marketplace: permanently delete the text-only placeholder listings. Approved by the owner on 2026-11-25
-- ("delete permanently", with a backup first).
--
-- They were inserted straight into the table as 'published' by the retired tools/seed-marketplace.js, with a description
-- but no content and no files, so there was nothing to open or use (submit_listing would have refused them). Official
-- content now lives in "FOD Originals".
--
-- Matches only PUBLISHED (or already soft-removed) listings with no content AND no files. A real creator's draft without
-- content yet is never touched; listings with content (e.g. "The Big Dragon") stay.
--
-- 1. Backup first, into locked tables (RLS on, no grants to anon/authenticated):
--      public.marketplace_listings_backup_20261125  - the listing rows
--      public.marketplace_library_backup_20261125   - library rows that pointed at them (they cascade on delete)
--      public.marketplace_reports_backup_20261125   - reports that pointed at them (they cascade on delete)
--    Order items are NOT affected: they keep their own ref/title/price snapshot (no foreign key), so order history stays.
--    Cover images in the "marketplace" storage bucket are not deleted by this script.
-- 2. Delete. Safe to run again (later runs back up anything new before deleting it).
--
-- Restore:
--   insert into public.marketplace_listings select * from public.marketplace_listings_backup_20261125 on conflict do nothing;
--   insert into public.marketplace_library select * from public.marketplace_library_backup_20261125 on conflict do nothing;
--   insert into public.marketplace_reports select * from public.marketplace_reports_backup_20261125 on conflict do nothing;
-- =============================================================================

create table if not exists public.marketplace_listings_backup_20261125 as table public.marketplace_listings with no data;
create table if not exists public.marketplace_library_backup_20261125 as table public.marketplace_library with no data;
create table if not exists public.marketplace_reports_backup_20261125 as table public.marketplace_reports with no data;
alter table public.marketplace_listings_backup_20261125 enable row level security;
alter table public.marketplace_library_backup_20261125 enable row level security;
alter table public.marketplace_reports_backup_20261125 enable row level security;
revoke all on public.marketplace_listings_backup_20261125, public.marketplace_library_backup_20261125, public.marketplace_reports_backup_20261125 from anon, authenticated;

drop table if exists pg_temp.fod_text_only;
create temporary table fod_text_only as
  select id from public.marketplace_listings
  where status in ('published', 'removed') and content is null and jsonb_array_length(files) = 0;

-- Copy only the columns each backup table has (it was made from the table as it was then; later migrations may add columns,
-- e.g. marketplace_listings.official), so running this again later still works.
do $$
declare
  t record;
  cols text;
begin
  for t in select * from (values
      ('marketplace_listings', 'marketplace_listings_backup_20261125', 'x.id in (select id from fod_text_only) and not exists (select 1 from public.marketplace_listings_backup_20261125 b where b.id = x.id)'),
      ('marketplace_library', 'marketplace_library_backup_20261125', 'x.listing_id in (select id from fod_text_only) and not exists (select 1 from public.marketplace_library_backup_20261125 b where b.user_id = x.user_id and b.listing_id = x.listing_id)'),
      ('marketplace_reports', 'marketplace_reports_backup_20261125', 'x.listing_id in (select id from fod_text_only) and not exists (select 1 from public.marketplace_reports_backup_20261125 b where b.id = x.id)')
    ) as v (src, dst, cond) loop
    select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into cols
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = t.dst
      and exists (select 1 from information_schema.columns s where s.table_schema = 'public' and s.table_name = t.src and s.column_name = c.column_name);
    execute format('insert into public.%I (%s) select %s from public.%I x where %s', t.dst, cols, (select string_agg('x.' || trim(c), ', ') from unnest(string_to_array(cols, ',')) c), t.src, t.cond);
  end loop;
end $$;

delete from public.marketplace_listings where id in (select id from fod_text_only);

drop table if exists pg_temp.fod_text_only;
