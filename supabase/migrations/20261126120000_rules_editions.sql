-- =============================================================================
-- Rules editions, phase 1 (Fog of the Dragon): every campaign plays one D&D 5e edition, '5e-2024' (SRD 5.2.1, the
-- current rules) or '5e-2014' (SRD 5.1, being added). Owner approved the "per campaign + character" model on 2026-11-26;
-- this file must still be approved before it runs on the live project.
--
-- - campaigns.rules_edition: chosen when the campaign is created (default '5e-2024', so every existing campaign is
--   unchanged). The DM may change it only while no character has been set in the campaign.
-- - A character can only be set in a campaign of the same edition. The edition is read from the character document
--   (character_data -> rules -> edition, written by the character builder); documents without one are 2024.
-- Both rules are triggers, so every path (set_member_character, level-ups, DM corrections) follows them.
-- =============================================================================

alter table public.campaigns add column if not exists rules_edition text not null default '5e-2024';
alter table public.campaigns drop constraint if exists campaigns_rules_edition_check;
alter table public.campaigns add constraint campaigns_rules_edition_check check (rules_edition in ('5e-2024', '5e-2014'));
grant insert (rules_edition), update (rules_edition) on public.campaigns to authenticated;

create or replace function private.character_rules_edition(p_character jsonb)
returns text language sql immutable set search_path = ''
as $$ select coalesce(nullif(p_character -> 'rules' ->> 'edition', ''), '5e-2024') $$;

-- The edition is locked once any character is in the campaign.
create or replace function private.campaign_rules_edition_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.rules_edition is distinct from old.rules_edition
     and exists (select 1 from public.campaign_members m where m.campaign_id = new.id and m.character_data is not null) then
    raise exception 'The rules edition can''t change after characters have joined the campaign.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists campaigns_rules_edition_guard on public.campaigns;
create trigger campaigns_rules_edition_guard before update of rules_edition on public.campaigns
  for each row execute function private.campaign_rules_edition_guard();

-- A character joins only a campaign of its own edition.
create or replace function private.member_character_edition_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  ed text;
begin
  if new.character_data is null then return new; end if;
  if tg_op = 'UPDATE' and new.character_data is not distinct from old.character_data then return new; end if;
  select c.rules_edition into ed from public.campaigns c where c.id = new.campaign_id;
  if ed is not null and private.character_rules_edition(new.character_data) <> ed then
    raise exception 'This character uses the % rules, but the campaign plays the % rules.',
      case private.character_rules_edition(new.character_data) when '5e-2014' then '2014' else '2024' end,
      case ed when '5e-2014' then '2014' else '2024' end using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists campaign_members_character_edition_guard on public.campaign_members;
create trigger campaign_members_character_edition_guard before insert or update of character_data on public.campaign_members
  for each row execute function private.member_character_edition_guard();

revoke all on function private.character_rules_edition(jsonb), private.campaign_rules_edition_guard(), private.member_character_edition_guard() from public, anon, authenticated;
