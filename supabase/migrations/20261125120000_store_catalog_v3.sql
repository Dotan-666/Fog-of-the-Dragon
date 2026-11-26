-- =============================================================================
-- Store catalog v3 (Fog of the Dragon): the official store rebuilt from the product photos the site owner uploaded to
-- Assets/Pictures/store/. 28 products, one unique photo each (descriptive lowercase copies of the uploads, because the
-- photo column only accepts ^Assets/Pictures/store/[a-z0-9-]+.(jpg|png|webp)$). Approved by the owner on 2026-11-25.
--
-- What it does, in order:
--   1. Backs up every current row into public.marketplace_store_products_backup_20261125 (only the first time it runs;
--      the backup is locked: RLS on, no grants to anon/authenticated, so the API can't read it).
--   2. Deletes all rows from public.marketplace_store_products (the old catalog).
--   3. Inserts the new catalog. No buy_url: every product uses the cart and the demo checkout (payments simulated).
--
-- Not touched: orders, order items (they keep their own sku/title/price snapshot, no foreign key), carts (browser-side),
-- libraries, profiles, any other table. Prices are typical retail prices in USD for a demo store: nothing is charged or shipped.
-- Restore the old catalog:  delete from public.marketplace_store_products;
--   insert into public.marketplace_store_products select * from public.marketplace_store_products_backup_20261125;
-- =============================================================================

alter table public.marketplace_store_products add column if not exists buy_url text default '';

-- 1. Backup (first run only)
do $$
begin
  if to_regclass('public.marketplace_store_products_backup_20261125') is null then
    execute 'create table public.marketplace_store_products_backup_20261125 as table public.marketplace_store_products';
    execute 'alter table public.marketplace_store_products_backup_20261125 enable row level security';
    execute 'revoke all on public.marketplace_store_products_backup_20261125 from anon, authenticated';
  end if;
end $$;

-- 2 + 3. Replace the catalog
delete from public.marketplace_store_products;

insert into public.marketplace_store_products
  (sku, category, name, summary, details, art, price_cents, sort, buy_url, photo, photo_credit, photo_source, active)
values
  ('dice-blue-dragon-core', 'dice', 'Blue Dragon Core Dice Set',
   'Sharp-edged clear resin dice with a blue dragon sealed inside each die, numbered in bright orange.',
   '{"type":"Dice set","material":"Clear resin","edges":"Sharp edge","core":"Blue dragon","numbers":"Orange"}'::jsonb, 'dice-set', 3999, 10, '', 'Assets/Pictures/store/dice-blue-dragon-core.jpg', null, null, true),
  ('dice-skull-resin', 'dice', 'Crimson Skull Dice Set',
   'A polyhedral set where every die is carved as a skull, in swirling crimson and bone resin with violet numbers.',
   '{"type":"Dice set","material":"Resin","shape":"Skull-carved","colors":"Crimson and bone, violet numbers"}'::jsonb, 'dice-set', 2999, 20, '', 'Assets/Pictures/store/dice-skull-resin.jpg', null, null, true),
  ('dice-crimson-rune', 'dice', 'Crimson Rune Dice Set',
   'Seven blood-red polyhedral dice with bold black numerals and black-edged faces.',
   '{"type":"Dice set","pieces":7,"colors":"Red with black numerals"}'::jsonb, 'dice-set', 1499, 30, '', 'Assets/Pictures/store/dice-crimson-rune.webp', null, null, true),
  ('dice-blue-red-swirl', 'dice', 'Blue & Crimson Swirl Dice Set',
   'Seven marbled dice that swirl deep blue into crimson, with gold numbers that stay readable across the table.',
   '{"type":"Dice set","pieces":7,"colors":"Blue and red swirl, gold numbers"}'::jsonb, 'dice-set', 1299, 40, '', 'Assets/Pictures/store/dice-blue-red-swirl.webp', null, null, true),
  ('dice-blue-flash-stone', 'dice', 'Blue Flash Stone Dice Set',
   'Dark stone-look polyhedral dice that flash electric blue in the light, inked with gold numbers.',
   '{"type":"Dice set","pieces":7,"look":"Labradorite-style blue flash","numbers":"Gold"}'::jsonb, 'dice-set', 4499, 50, '', 'Assets/Pictures/store/dice-blue-flash-stone.jpg', null, null, true),
  ('dice-black-green-d100', 'dice', 'Venom Complete Dice Set with D100',
   'An extended black polyhedral set with toxic-green numbers, including a full D100 sphere and extra dice for big rolls.',
   '{"type":"Dice set","includes":"D100 and extended polyhedrals","colors":"Black with green numbers"}'::jsonb, 'dice-set', 1999, 60, '', 'Assets/Pictures/store/dice-black-green-d100.jpg', null, null, true),
  ('dice-red-dragon-eye', 'dice', 'Red Dragon Eye Dice Set',
   'Clear sharp-edge dice, each holding a glaring red dragon eye at its heart.',
   '{"type":"Dice set","material":"Clear resin","edges":"Sharp edge","core":"Red dragon eye"}'::jsonb, 'dice-set', 3499, 70, '', 'Assets/Pictures/store/dice-red-dragon-eye.jpg', null, null, true),
  ('d20-led-light-up', 'dice', 'Light-Up LED D20',
   'An oversized D20 that glows in shifting rainbow light, with colours controlled from a phone app.',
   '{"type":"Electronic die","lighting":"Multicolour LED","control":"Phone app"}'::jsonb, 'd20', 2999, 80, '', 'Assets/Pictures/store/d20-led-light-up.jpg', null, null, true),
  ('tower-red-dragon-keep', 'accessories', 'Red Dragon Keep Dice Tower',
   'A fully painted stone keep with a crimson dragon coiled around it. Dice drop through the tower and tumble out at the dragon''s feet.',
   '{"type":"Dice tower","finish":"Hand-painted","theme":"Red dragon and stone keep"}'::jsonb, 'tower', 4999, 90, '', 'Assets/Pictures/store/tower-red-dragon-keep.jpg', null, null, true),
  ('tower-skull-castle', 'accessories', 'Skull Citadel Dice Tower',
   'A towering skull crowned with castle spires. Roll into the battlements and your dice spill out of its open jaw.',
   '{"type":"Dice tower","finish":"Ivory","theme":"Skull citadel"}'::jsonb, 'tower', 3999, 100, '', 'Assets/Pictures/store/tower-skull-castle.jpg', null, null, true),
  ('tower-wyrm-watch', 'accessories', 'Wyrm''s Watch Dice Tower',
   'A grey stone watchtower guarded by a red-winged dragon, sculpted in sharp detail.',
   '{"type":"Dice tower","finish":"Grey stone with red dragon","theme":"Dragon watchtower"}'::jsonb, 'tower', 4499, 110, '', 'Assets/Pictures/store/tower-wyrm-watch.jpg', null, null, true),
  ('bag-goblin-head', 'accessories', 'Goblin Head Dice Bag',
   'A plush goblin head with a drawstring top that grins at the table while it guards your dice.',
   '{"type":"Dice bag","material":"Plush fabric","closure":"Drawstring"}'::jsonb, 'bag', 2499, 120, '', 'Assets/Pictures/store/bag-goblin-head.jpg', null, null, true),
  ('bag-charcoal-drawstring', 'accessories', 'Charcoal Drawstring Dice Bag',
   'A charcoal fabric dice bag with a teal printed emblem and a drawstring closure.',
   '{"type":"Dice bag","color":"Charcoal with teal print","closure":"Drawstring"}'::jsonb, 'bag', 1699, 130, '', 'Assets/Pictures/store/bag-charcoal-drawstring.jpg', null, null, true),
  ('bag-dragon-eye', 'accessories', 'Dragon Eye Dice Bag',
   'Black dragon-scale dice bag with a glowing green dragon eye set in the front.',
   '{"type":"Dice bag","texture":"Embossed dragon scale","color":"Black with green eye","closure":"Drawstring"}'::jsonb, 'bag', 2299, 140, '', 'Assets/Pictures/store/bag-dragon-eye.jpg', null, null, true),
  ('screen-roll-for-initiative', 'accessories', 'Roll for Initiative DM Screen',
   'A folding DM screen with embossed bronze-style art of a castle and dragon, shown with its reference cards.',
   '{"type":"DM screen","style":"Embossed bronze-look art","includes":"Reference cards (shown)"}'::jsonb, 'screen', 3999, 150, '', 'Assets/Pictures/store/screen-roll-for-initiative.jpg', null, null, true),
  ('screen-dungeon-master-wood', 'accessories', 'Carved Wooden DM Screen',
   'A hinged wooden DM screen engraved with twin dragons and the words Dungeon Master.',
   '{"type":"DM screen","material":"Wood","panels":3,"engraving":"Twin dragons, \"Dungeon Master\""}'::jsonb, 'screen', 6999, 160, '', 'Assets/Pictures/store/screen-dungeon-master-wood.jpg', null, null, true),
  ('screen-violet-dragon', 'accessories', 'Violet Dragon DM Screen',
   'A dark, ornate three-panel DM screen with a violet dragon emblem framed in gold corners.',
   '{"type":"DM screen","panels":3,"style":"Dark ornate panels, violet dragon"}'::jsonb, 'screen', 5999, 170, '', 'Assets/Pictures/store/screen-violet-dragon.jpg', null, null, true),
  ('screen-dragon-art', 'accessories', 'Dragonfire DM Screen with Reference Sheets',
   'A full-colour DM screen showing a dragon over a burning landscape, with printed reference sheets and a clear insert sleeve.',
   '{"type":"DM screen","includes":"Reference sheets and clear insert sleeve (shown)","art":"Dragon over burning landscape"}'::jsonb, 'screen', 2999, 180, '', 'Assets/Pictures/store/screen-dragon-art.jpg', null, null, true),
  ('mat-parchment-grid', 'accessories', 'Parchment Grid Battle Mat (36 × 24 in)',
   'A parchment-style battle mat with a one-inch square grid and a compass rose, made to survive drinks and snacks.',
   '{"type":"Battle mat","size":"91.4 × 61.2 cm (36 × 24 in)","grid":"1-inch squares","surface":"Multi-layer, spill-resistant"}'::jsonb, 'mat', 2499, 190, '', 'Assets/Pictures/store/mat-parchment-grid.webp', null, null, true),
  ('mat-neoprene-overlays', 'accessories', 'Battle Map & Game Mat with Grid Overlays',
   'A rolled neoprene game mat that comes with a hex-grid overlay and a square-grid overlay.',
   '{"type":"Battle mat","includes":"Neoprene mat, hex-grid overlay, square-grid overlay","mat":"Neoprene, 36 × 48 in"}'::jsonb, 'mat', 4999, 200, '', 'Assets/Pictures/store/mat-neoprene-overlays.jpg', null, null, true),
  ('tee-dont-worry-plan', 'clothing', 'Don''t Worry, I Have a Plan T-Shirt',
   'Navy tee with a D20 surrounded by frantic equations: "Don''t worry, I have a plan."',
   '{"type":"T-shirt","color":"Navy","print":"D20 and equations, \"Don''t worry, I have a plan\"","sizes":["S","M","L","XL","XXL"]}'::jsonb, 'tee:I HAVE A PLAN', 2299, 210, '', 'Assets/Pictures/store/tee-dont-worry-plan.webp', null, null, true),
  ('tee-dad-stat-block', 'clothing', 'DAD Stat Block T-Shirt',
   'Black tee that turns Dad into a character sheet, complete with ability scores, skills, wielding and immunities.',
   '{"type":"T-shirt","color":"Black","print":"\"DAD\" character stat block","sizes":["S","M","L","XL","XXL"]}'::jsonb, 'tee:DAD', 2299, 220, '', 'Assets/Pictures/store/tee-dad-stat-block.webp', null, null, true),
  ('tee-roll-for-concentration', 'clothing', 'Roll for Concentration T-Shirt',
   'Black tee with a gold D20 rolling a natural 1: "ADHD&D, Roll for Concentration."',
   '{"type":"T-shirt","color":"Black","print":"\"ADHD&D, Roll for Concentration\"","sizes":["S","M","L","XL","XXL"]}'::jsonb, 'tee:ROLL FOR CONCENTRATION', 2299, 230, '', 'Assets/Pictures/store/tee-roll-for-concentration.webp', null, null, true),
  ('cap-i-had-a-plan', 'clothing', 'I Had a Plan Cap',
   'White cap with a D20 rolling a natural 1 beside a sword, and "have" struck out for "had": I had a plan.',
   '{"type":"Cap","color":"White","print":"Natural 1 D20, \"I had a plan\""}'::jsonb, 'cap', 1999, 240, '', 'Assets/Pictures/store/cap-i-had-a-plan.jpg', null, null, true),
  ('cap-embroidered-dice', 'clothing', 'Embroidered Dice Cap',
   'Washed charcoal cap with a row of seven polyhedral dice embroidered in rainbow thread.',
   '{"type":"Cap","color":"Washed charcoal","decoration":"Embroidered polyhedral dice"}'::jsonb, 'cap', 2199, 250, '', 'Assets/Pictures/store/cap-embroidered-dice.jpg', null, null, true),
  ('glasses-mythic-dragon', 'everyday', 'Mythic Dragon Glass Collection',
   'A gift box of six stemless glasses, each wrapped by a different dragon clutching a glowing gem.',
   '{"type":"Drinkware","pieces":6,"style":"Stemless glasses","packaging":"Gift box"}'::jsonb, 'cup', 4999, 260, '', 'Assets/Pictures/store/glasses-mythic-dragon.webp', null, null, true),
  ('mug-dragon-egg', 'everyday', 'Dragon Egg Mug',
   'A scaled dragon-egg mug with a hatchling clinging to the rim and its tail curled into the handle.',
   '{"type":"Drinkware","style":"Sculpted dragon egg mug"}'::jsonb, 'mug:DRAGON', 2999, 270, '', 'Assets/Pictures/store/mug-dragon-egg.webp', null, null, true),
  ('tankard-dungeon-master', 'everyday', 'Dungeon Master Wooden Tankard',
   'A barrel-style wooden tankard with a carved handle and a Dungeon Master D20 emblem on the front.',
   '{"type":"Drinkware","material":"Wood","emblem":"\"Dungeon Master\" D20"}'::jsonb, 'mug:DM', 3499, 280, '', 'Assets/Pictures/store/tankard-dungeon-master.jpg', null, null, true)
on conflict (sku) do update set category = excluded.category, name = excluded.name, summary = excluded.summary, details = excluded.details,
  art = excluded.art, price_cents = excluded.price_cents, sort = excluded.sort, buy_url = excluded.buy_url, photo = excluded.photo,
  photo_credit = excluded.photo_credit, photo_source = excluded.photo_source, active = excluded.active;
