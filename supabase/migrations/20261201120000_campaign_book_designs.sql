-- Campaign book designs: the DM's designed version of the campaign book, kept for the whole campaign.
--
-- Until now the Book editor kept a design in the DM's browser only (localStorage), so other devices and the players
-- never saw it. This stores one design per campaign. Approved by the site owner on 2026-12-01 ("campaign-global").
--
-- Access goes only through the functions below (the table has RLS on and no grants to anon/authenticated):
--   public.campaign_book_design(target_campaign)                  → the design, for the DM and active members, when the
--                                                                   book is unlocked (same rule as public.campaign_book)
--   public.save_campaign_book_design(target_campaign, html, source, expected_version)
--                                                                 → DM only, book unlocked, campaign not archived;
--                                                                   optimistic version check; returns the new version
--   public.delete_campaign_book_design(target_campaign)           → DM only ("use the latest book")
--
-- `html` is the designed book. Pictures are stored as references (data-mem-path) to the campaign-memories bucket's
-- players folder, not as URLs. The client sanitizes the HTML before saving and again before showing it to anyone; the
-- server rejects anything that looks like script as a second line of defence. `source` fingerprints the book the design
-- was made from, so the page can say when memories changed afterwards.
--
-- Additive only: a new table and three functions. Nothing existing changes. Safe to run more than once.

create table if not exists public.campaign_book_designs (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade,
  html        text not null check (char_length(html) between 1 and 600000),
  source      text check (source is null or char_length(source) <= 100),
  version     integer not null default 1,
  updated_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now()
);
comment on table public.campaign_book_designs is 'The DM''s designed version of the campaign book (one per campaign). Read and written only through campaign_book_design(), save_campaign_book_design() and delete_campaign_book_design().';
alter table public.campaign_book_designs enable row level security;
revoke all on public.campaign_book_designs from anon, authenticated;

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
  if not private.campaign_book_unlocked(target_campaign) then
    raise exception 'The campaign book isn''t unlocked for this campaign.' using errcode = '42501';
  end if;
  select * into d from public.campaign_book_designs where campaign_id = target_campaign;
  if not found then return null; end if;
  return jsonb_build_object('html', d.html, 'source', d.source, 'version', d.version, 'updated_at', d.updated_at,
    'updated_by_name', (select p.display_name from public.profiles p where p.id = d.updated_by));
end;
$$;
revoke all on function public.campaign_book_design(uuid) from public, anon;
grant execute on function public.campaign_book_design(uuid) to authenticated;

create or replace function public.save_campaign_book_design(target_campaign uuid, p_html text, p_source text, expected_version integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cur integer;
begin
  if not private.is_campaign_owner(target_campaign) then
    raise exception 'Only the campaign''s Dungeon Master can design the book.' using errcode = '42501';
  end if;
  if not private.campaign_book_unlocked(target_campaign) then
    raise exception 'The campaign book isn''t unlocked for this campaign.' using errcode = '42501';
  end if;
  if exists (select 1 from public.campaigns c where c.id = target_campaign and c.status = 'archived') then
    raise exception 'This campaign is archived, so its book can''t be changed.' using errcode = '42501';
  end if;
  if p_html is null or char_length(p_html) < 1 then
    raise exception 'The book is empty.' using errcode = '22023';
  end if;
  if char_length(p_html) > 600000 then
    raise exception 'The designed book is too large to save. Remove a picture or two and try again.' using errcode = '22023';
  end if;
  if p_html ~* '<\s*(script|object|embed|link|meta|style|base|form)\M' or p_html ~* '\son[a-z]+\s*=' or p_html ~* 'javascript\s*:' then
    raise exception 'The book contains content that isn''t allowed.' using errcode = '22023';
  end if;

  select version into cur from public.campaign_book_designs where campaign_id = target_campaign for update;
  if not found then
    if coalesce(expected_version, 0) <> 0 then
      raise exception 'The book design was removed on another device. Reload the page to see the latest book.' using errcode = '40001';
    end if;
    insert into public.campaign_book_designs (campaign_id, html, source, version, updated_by)
    values (target_campaign, p_html, left(p_source, 100), 1, auth.uid());
    return 1;
  end if;
  if expected_version is distinct from cur then
    raise exception 'The book was changed on another device since you opened it. Reload the page to get the latest design.' using errcode = '40001';
  end if;
  update public.campaign_book_designs
     set html = p_html, source = left(p_source, 100), version = cur + 1, updated_by = auth.uid(), updated_at = now()
   where campaign_id = target_campaign;
  return cur + 1;
end;
$$;
revoke all on function public.save_campaign_book_design(uuid, text, text, integer) from public, anon;
grant execute on function public.save_campaign_book_design(uuid, text, text, integer) to authenticated;

create or replace function public.delete_campaign_book_design(target_campaign uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_campaign_owner(target_campaign) then
    raise exception 'Only the campaign''s Dungeon Master can change the book.' using errcode = '42501';
  end if;
  delete from public.campaign_book_designs where campaign_id = target_campaign;
end;
$$;
revoke all on function public.delete_campaign_book_design(uuid) from public, anon;
grant execute on function public.delete_campaign_book_design(uuid) to authenticated;
