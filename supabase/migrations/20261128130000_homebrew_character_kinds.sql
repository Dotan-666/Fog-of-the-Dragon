-- Homebrew races, classes and backgrounds.
--
-- The Homebrew page has offered "Race" and "Class" entries since the homebrew model added them, but the table's kind
-- check (20261110120100_homebrew.sql) only allowed monster / npc / spell / magic-item / feat / other, so saving one
-- failed. This adds 'race', 'class' and the new 'background' kind; the character creator offers them as options in
-- both rules editions (JS/character-engine/homebrew-rules.js).
--
-- Additive only: no rows change, the other checks, policies and grants stay as they are. Safe to run more than once.

alter table public.homebrew drop constraint if exists homebrew_kind_check;
alter table public.homebrew add constraint homebrew_kind_check
  check (kind in ('monster', 'npc', 'spell', 'magic-item', 'feat', 'race', 'class', 'background', 'other'));
