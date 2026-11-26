-- =============================================================================
-- Paid FOD Originals + closing a paywall gap (Fog of the Dragon). Owner approved the server-side paywall design on
-- 2026-11-25; this file must still be approved before it runs on the live project.
--
-- 1. marketplace_listings.official: marks listings made by the Fog of the Dragon team. They show in the Marketplace's
--    "Originals" tab (not Community) and are bought through the normal cart / demo checkout / library. Only the server
--    (SQL editor, service role) can set it: the client's insert/update column grants don't include it.
--
-- 2. Paywall gap (pre-existing): authenticated users had SELECT on EVERY column of marketplace_listings, so anyone signed
--    in could read the `content` of any published listing, paid or not, straight from the API without buying it. The app
--    itself never selects `content` (it uses public.listing_content(), which checks creator / moderator / library), and
--    the AI reviewer uses the service role, so `content` is simply removed from what clients may select. Every other
--    column stays readable exactly as before (the row-level policy is unchanged).
--
-- The paid listings themselves are inserted by a separate, git-ignored seed (supabase/private/), so their content never
-- appears in the public repository.
-- =============================================================================

alter table public.marketplace_listings add column if not exists official boolean not null default false;
create index if not exists marketplace_listings_official on public.marketplace_listings (official, status) where official;

-- Clients may read every column except `content` (columns are listed at run time, so this stays correct if the table grows;
-- re-run this file after adding a column to marketplace_listings, and after re-running 20261117120000_marketplace.sql,
-- whose table-wide "grant select" would otherwise make `content` readable again).
do $$
declare
  cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'marketplace_listings' and column_name <> 'content';
  execute 'revoke select on public.marketplace_listings from authenticated';
  execute format('grant select (%s) on public.marketplace_listings to authenticated', cols);
end $$;
