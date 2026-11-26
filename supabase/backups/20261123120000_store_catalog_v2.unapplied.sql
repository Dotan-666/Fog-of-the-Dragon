-- =============================================================================
-- Store catalog v2: full product catalog rebuild with 65 unique products.
-- Replaces the affiliate placeholder catalog with a real, diverse D&D product
-- catalog. Every product gets a unique photo, real description, and buy link.
-- Run after 20261122120000_store_affiliate.sql. Safe to run again (upsert).
-- =============================================================================

-- Relax photo_source check to allow any HTTPS source (Pexels, Unsplash, etc.)
alter table public.marketplace_store_products drop constraint if exists marketplace_store_products_photo_source_check;
alter table public.marketplace_store_products add constraint marketplace_store_products_photo_source_check
  check (photo_source is null or photo_source ~ '^https://');

-- Remove old products so we start clean
delete from public.marketplace_store_products;

-- ─────────────────────────────────────────────────────────────────────────────
-- DICE  (12 products)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.marketplace_store_products
  (sku, category, name, summary, details, art, price_cents, sort, buy_url, photo, photo_credit, photo_source)
values
  ('hollow-metal-dice',  'dice', 'Hollow Metal Dice Set',
   'Intricate hollow metal polyhedral dice with stunning cage designs. Heavy, satisfying rolls every time.',
   '{"material":"Metal alloy","pieces":7,"style":"Hollow cage"}',
   'dice-set', 2499, 10,
   'https://www.aliexpress.com/w/wholesale-dnd-hollow-metal-dice.html',
   'Assets/Pictures/store/ornate-dice.jpg',
   'Photo: Dagmara Dombrovska, Pexels License', null),

  ('metal-dice-antique',  'dice', 'Antique Finish Metal Dice',
   'Solid zinc-alloy dice with a weathered antique patina. Built to outlast any campaign.',
   '{"material":"Zinc alloy","pieces":7,"finish":"Antique bronze"}',
   'dice-set', 2999, 20,
   'https://www.amazon.com/s?k=dnd+metal+dice+set+antique',
   'Assets/Pictures/store/dice-marble.jpg',
   'Photo: Zsofia Feher, Pexels License', null),

  ('liquid-core-dice',  'dice', 'Liquid Core Sharp Edge Dice',
   'Transparent resin dice with liquid cores that swirl as you roll. Mesmerizing at the table.',
   '{"material":"Resin + liquid core","pieces":7,"style":"Sharp edge"}',
   'dice-set', 3499, 30,
   'https://www.aliexpress.com/w/wholesale-liquid-core-sharp-edge-dice-dnd.html',
   'Assets/Pictures/store/dice-set-dragonfire.jpg',
   'Photo: Diacritica, CC BY-SA 3.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Dice_(typical_role_playing_game_dice).jpg'),

  ('sharp-edge-resin',  'dice', 'Sharp Edge Resin Dice Set',
   'Hand-polished resin dice with razor-sharp edges and vivid color swirls. Each set one of a kind.',
   '{"material":"Resin","pieces":7,"style":"Sharp edge, hand-polished"}',
   'dice-set', 2799, 40,
   'https://www.amazon.com/s?k=sharp+edge+resin+dice+dnd',
   'Assets/Pictures/store/dice-set-mimic.jpg',
   'Photo: Dietmar Rabich, CC BY-SA 4.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:W%C3%BCrfel,_Ikosaeder_(W20)_--_2021_--_5634.jpg'),

  ('gemstone-dice',  'dice', 'Natural Gemstone Dice Set',
   'Polyhedral dice carved from real gemstone. Amethyst, obsidian, rose quartz — roll with the earth itself.',
   '{"material":"Natural gemstone","pieces":7,"options":"Amethyst, Obsidian, Rose Quartz"}',
   'dice-set', 4999, 50,
   'https://www.aliexpress.com/w/wholesale-gemstone-dice-set-dnd.html',
   'Assets/Pictures/store/dice-ornate-glass.jpg',
   'Photo: Dagmara Dombrovska, Pexels License', null),

  ('led-dice-set',  'dice', 'LED Rechargeable Dice Set',
   'Light-up electronic dice that glow in multiple colors. USB rechargeable for endless sessions.',
   '{"material":"Resin + LED","pieces":7,"battery":"Rechargeable USB"}',
   'dice-set', 4999, 60,
   'https://www.aliexpress.com/w/wholesale-led-rechargeable-dnd-dice-set.html',
   'Assets/Pictures/store/potions-dice.jpg',
   'Photo: Anete Lusina, Pexels License', null),

  ('mini-dice-set',  'dice', 'Mini Polyhedral Dice Set',
   'Compact 10mm dice that fit anywhere. Perfect for travel games or as backup sets.',
   '{"material":"Acrylic","pieces":7,"size":"10mm"}',
   'dice-set', 899, 70,
   'https://www.aliexpress.com/w/wholesale-mini-dnd-dice-set-10mm.html',
   'Assets/Pictures/store/poly-dice-wood.jpg',
   'Photo: Stephen Hardy, Pexels License', null),

  ('oversized-d20',  'dice', 'Oversized D20 (55mm)',
   'A massive 55mm D20 that commands attention. Resin with swirling color inclusions.',
   '{"material":"Resin","size":"55mm","type":"D20 only"}',
   'd20', 1499, 80,
   'https://www.amazon.com/s?k=oversized+d20+55mm+resin',
   'Assets/Pictures/store/d20-nat1-resin.jpg',
   'Photo: Stephan Sprinz, CC BY 4.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Self-made_polyhedral_dice_01.jpg'),

  ('d20-keychain',  'dice', 'D20 Metal Keychain',
   'A solid metal D20 on a keychain ring. Carry your luck everywhere you go.',
   '{"material":"Metal","size":"20mm","type":"Keychain"}',
   'd20', 699, 90,
   'https://www.aliexpress.com/w/wholesale-d20-dice-keychain-metal.html',
   'Assets/Pictures/store/d20-artistic.jpg',
   'Photo: Nika Benedictova, Pexels License', null),

  ('dice-starter-kit',  'dice', 'RPG Dice Starter Kit (5 Sets)',
   'Five complete polyhedral sets in different colors. Enough dice for the whole party.',
   '{"material":"Acrylic","pieces":35,"sets":5}',
   'dice-set', 1299, 100,
   'https://www.amazon.com/s?k=dnd+dice+set+5+pack+polyhedral',
   'Assets/Pictures/store/dice-on-map.jpg',
   'Photo: Nika Benedictova, Pexels License', null),

  ('glow-dark-dice',  'dice', 'Glow-in-the-Dark Dice Set',
   'Resin dice that absorb light and glow green in the dark. Dramatic rolls guaranteed.',
   '{"material":"Luminous resin","pieces":7,"glow":"Green"}',
   'dice-set', 1199, 110,
   'https://www.aliexpress.com/w/wholesale-glow-in-the-dark-dice-dnd.html',
   'Assets/Pictures/store/dice-tumbling-red.jpg',
   'Photo: DS Stories, Pexels License', null),

  ('stone-dice-obsidian',  'dice', 'Obsidian Stone Dice Set',
   'Hand-carved obsidian dice with gold numbering. Volcanic glass for volcanic crits.',
   '{"material":"Obsidian","pieces":7,"numbering":"Gold inlay"}',
   'dice-set', 5999, 120,
   'https://www.amazon.com/s?k=obsidian+stone+dice+set+dnd',
   'Assets/Pictures/store/blue-dice-cards.jpg',
   'Photo: maxbond, Pexels License', null)
on conflict (sku) do update set
  category=excluded.category, name=excluded.name, summary=excluded.summary,
  details=excluded.details, art=excluded.art, price_cents=excluded.price_cents,
  sort=excluded.sort, buy_url=excluded.buy_url, photo=excluded.photo,
  photo_credit=excluded.photo_credit, photo_source=excluded.photo_source;

-- ─────────────────────────────────────────────────────────────────────────────
-- ACCESSORIES  (18 products)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.marketplace_store_products
  (sku, category, name, summary, details, art, price_cents, sort, buy_url, photo, photo_credit, photo_source)
values
  ('dm-screen-leather',  'accessories', 'Faux Leather DM Screen',
   'Four-panel faux leather DM screen with pockets for notes on the DM side. Premium feel at the table.',
   '{"panels":4,"material":"Faux leather","pockets":true}',
   'screen', 2499, 200,
   'https://www.aliexpress.com/w/wholesale-dnd-dm-screen-faux-leather.html',
   'Assets/Pictures/store/dm-screen-fog.jpg',
   'Photo: Graham Campbell, CC BY-SA 2.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:View_from_behind_the_screen_(8735516858).jpg'),

  ('dm-screen-wood',  'accessories', 'Wooden DM Screen',
   'Handcrafted wooden DM screen with magnetic panels. A centerpiece for any game table.',
   '{"panels":3,"material":"Wood","magnetic":true}',
   'screen', 5999, 210,
   'https://www.amazon.com/s?k=wooden+dm+screen+dnd+magnetic',
   'Assets/Pictures/store/rpg-sheet-dice.jpg',
   'Photo: Clement Proust, Pexels License', null),

  ('dm-screen-customizable',  'accessories', 'Customizable DM Screen',
   'Four-panel screen with clear insert pockets. Slide in your own reference sheets or artwork.',
   '{"panels":4,"material":"Faux leather + clear pockets","customizable":true}',
   'screen', 2999, 220,
   'https://www.amazon.com/s?k=dnd+dm+screen+customizable+inserts',
   'Assets/Pictures/store/dice-map-bw.jpg',
   'Photo: Nika Benedictova, Pexels License', null),

  ('dice-tower-wood',  'accessories', 'Wooden Dice Tower',
   'Solid wood dice tower with felt-lined interior. Quiet, controlled rolls every time.',
   '{"material":"Wood","lining":"Felt","height":"25cm"}',
   'tower', 2999, 230,
   'https://www.amazon.com/s?k=wooden+dice+tower+dnd',
   'Assets/Pictures/store/dice-tower-keep.jpg',
   'Photo: SteveBaker, CC BY-SA 3.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:HalfTImberedDiceTower.jpg'),

  ('dice-tower-castle',  'accessories', 'Castle Dice Tower',
   'Medieval castle-shaped dice tower in resin. Your dice descend through the fortress for dramatic reveals.',
   '{"material":"Resin","style":"Castle","height":"28cm"}',
   'tower', 3499, 240,
   'https://www.aliexpress.com/w/wholesale-castle-dice-tower-dnd.html',
   'Assets/Pictures/store/map-wand.jpg',
   'Photo: Rebornfilmes, Pexels License', null),

  ('dice-tower-folding',  'accessories', 'Magnetic Folding Dice Tower',
   'Collapsible dice tower with magnetic assembly. Folds flat for travel, sets up in seconds.',
   '{"material":"Wood/Leather","foldable":true,"magnetic":true}',
   'tower', 2499, 250,
   'https://www.aliexpress.com/w/wholesale-folding-magnetic-dice-tower-dnd.html',
   'Assets/Pictures/store/fantasy-map-notebook.jpg',
   'Photo: Gantas, Pexels License', null),

  ('dice-tray-hex',  'accessories', 'Hexagonal Dice Tray',
   'Hexagonal rolling tray with velvet lining. Keeps dice contained and the table scratch-free.',
   '{"material":"Wood + velvet","shape":"Hexagonal"}',
   'tray', 1999, 260,
   'https://www.amazon.com/s?k=hexagonal+dice+tray+velvet+dnd',
   'Assets/Pictures/store/dice-tray-fog.jpg',
   'Photo: yoppy, CC BY 2.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:I_bought_new_china_as_a_dice_tray._(8011365541).jpg'),

  ('dice-tray-leather',  'accessories', 'PU Leather Dice Tray',
   'Folding PU leather dice tray. Snaps together for rolling, folds flat for storage.',
   '{"material":"PU leather","foldable":true,"shape":"Octagonal"}',
   'tray', 1499, 270,
   'https://www.aliexpress.com/w/wholesale-folding-pu-leather-dice-tray-dnd.html',
   'Assets/Pictures/store/leather-embossed.jpg',
   'Photo: bertellifotografia, Pexels License', null),

  ('dice-bag-dragon',  'accessories', 'Dragon Hoard Dice Bag',
   'Embroidered drawstring bag with dragon design. Holds 100+ dice in style.',
   '{"material":"Velvet + embroidery","capacity":"100+ dice","drawstring":true}',
   'bag', 1999, 280,
   'https://www.amazon.com/s?k=dragon+dice+bag+dnd+embroidered',
   'Assets/Pictures/store/dice-bag-hoard.jpg',
   'Photo: Arm Storage, CC BY-SA 2.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:D%26D_Dice_Bag_(15051489919).jpg'),

  ('dice-bag-pocket',  'accessories', 'Multi-Pocket Dice Organizer',
   'Premium dice bag with individual pockets for each set. Never mix up your dice again.',
   '{"material":"Canvas/Nylon","pockets":"Multiple","capacity":"5+ sets"}',
   'bag', 2499, 290,
   'https://www.aliexpress.com/w/wholesale-dnd-dice-bag-pockets.html',
   'Assets/Pictures/store/leather-pouch.jpg',
   'Photo: bilakis, Pexels License', null),

  ('dice-bag-drawstring',  'accessories', 'Fabric Drawstring Dice Pouch',
   'Simple drawstring pouch for a single dice set. Lightweight and affordable.',
   '{"material":"Fabric","capacity":"1 set","drawstring":true}',
   'bag', 599, 300,
   'https://www.aliexpress.com/w/wholesale-dice-pouch-drawstring-dnd.html',
   'Assets/Pictures/store/bag-drawstring.jpg',
   'Photo: Pexels License', null),

  ('mimic-chest-box',  'accessories', 'Mimic Dice Chest',
   'A dice storage box shaped like a mimic. Teeth, tongue and all — the perfect DM accessory.',
   '{"material":"Resin","style":"Mimic monster","capacity":"2 sets"}',
   'chest', 2999, 310,
   'https://www.aliexpress.com/w/wholesale-mimic-dice-box-dnd.html',
   'Assets/Pictures/store/chest-mimic.jpg',
   'Photo: Unsplash License', null),

  ('condition-rings',  'accessories', 'Condition Rings Set',
   'Color-coded rings to track conditions on miniatures. No more forgetting who is poisoned.',
   '{"material":"Silicone","pieces":"40+","conditions":"Labeled"}',
   'rings', 1299, 320,
   'https://www.aliexpress.com/w/wholesale-dnd-condition-rings.html',
   'Assets/Pictures/store/condition-rings.jpg',
   'Photo: Unsplash License', null),

  ('status-markers',  'accessories', 'Status Effect Markers',
   'Acrylic status markers with printed condition names. Clip onto any miniature base.',
   '{"material":"Acrylic","pieces":"24","clip-on":true}',
   'rings', 1499, 330,
   'https://www.amazon.com/s?k=dnd+status+effect+markers+miniature',
   'Assets/Pictures/store/figurines-painted.jpg',
   'Photo: hikaique, Pexels License', null),

  ('battle-mat-grid',  'accessories', 'Battle Mat (Dry Erase Grid)',
   'Double-sided dry erase battle mat with 1-inch grid. Draw any dungeon in minutes.',
   '{"material":"Vinyl","sides":2,"grid":"1 inch square","erasable":true}',
   'mat', 2499, 340,
   'https://www.amazon.com/s?k=dnd+battle+mat+dry+erase+grid',
   'Assets/Pictures/store/mousepad-initiative.jpg',
   'Photo: Jeff Sheldon, CC0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Overhead_desktop_workspace_(Unsplash).jpg'),

  ('battle-mat-hex',  'accessories', 'Hex Battle Mat (Double-Sided)',
   'Reversible mat with hex grid on one side, square grid on the other. Works with wet and dry erase.',
   '{"material":"Vinyl","sides":2,"grid":"1 inch hex + square","erasable":true}',
   'mat', 2999, 350,
   'https://www.aliexpress.com/w/wholesale-dnd-hex-battle-mat-dry-erase.html',
   'Assets/Pictures/store/vintage-map.jpg',
   'Photo: Aaditya Arora, Pexels License', null),

  ('spell-templates',  'accessories', 'Spell AOE Templates',
   'Acrylic area-of-effect templates for fireball, cone, line, and more. Never argue about range again.',
   '{"material":"Acrylic","shapes":"Cone, Circle, Line, Cube","count":4}',
   'template', 1499, 360,
   'https://www.aliexpress.com/w/wholesale-dnd-spell-aoe-template.html',
   'Assets/Pictures/store/template-aoe.jpg',
   'Photo: Amos K, Unsplash License', null),

  ('mini-bulk-28mm',  'accessories', 'Miniatures Bulk Set (28mm)',
   'Assorted 28mm fantasy miniatures. Heroes, monsters, NPCs — populate your whole table.',
   '{"material":"Plastic/Resin","scale":"28mm","pieces":"20+"}',
   'minis', 1999, 370,
   'https://www.aliexpress.com/w/wholesale-dnd-miniatures-28mm-bulk.html',
   'Assets/Pictures/store/mini-bases-pack.jpg',
   'Photo: Stephen Hardy, Pexels License', null)
on conflict (sku) do update set
  category=excluded.category, name=excluded.name, summary=excluded.summary,
  details=excluded.details, art=excluded.art, price_cents=excluded.price_cents,
  sort=excluded.sort, buy_url=excluded.buy_url, photo=excluded.photo,
  photo_credit=excluded.photo_credit, photo_source=excluded.photo_source;

-- ─────────────────────────────────────────────────────────────────────────────
-- BOOKS  (8 products)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.marketplace_store_products
  (sku, category, name, summary, details, art, price_cents, sort, buy_url, photo, photo_credit, photo_source)
values
  ('phb-2024',  'books', 'Player''s Handbook (2024)',
   'The 2024 D&D Player''s Handbook. Revised rules, updated classes, and stunning new artwork.',
   '{"edition":"2024","pages":384,"publisher":"Wizards of the Coast"}',
   'book', 4999, 400,
   'https://www.amazon.com/s?k=Dungeons+Dragons+Players+Handbook+2024',
   'Assets/Pictures/store/book-stack.jpg',
   'Photo: Prajwal, Pexels License', null),

  ('phb-5e',  'books', 'Player''s Handbook (5e Classic)',
   'The classic 5th Edition Player''s Handbook. The book that started millions of adventures.',
   '{"edition":"5e 2014","pages":320,"publisher":"Wizards of the Coast"}',
   'book', 3499, 410,
   'https://www.amazon.com/s?k=Dungeons+Dragons+Players+Handbook+5e',
   'Assets/Pictures/store/book-open-dim.jpg',
   'Photo: Mikhail Nilov, Pexels License', null),

  ('dmg-2024',  'books', 'Dungeon Master''s Guide (2024)',
   'The 2024 Dungeon Master''s Guide. World-building tools, encounter design, and DM advice.',
   '{"edition":"2024","pages":416,"publisher":"Wizards of the Coast"}',
   'book', 4999, 420,
   'https://www.amazon.com/s?k=Dungeons+Dragons+Dungeon+Masters+Guide+2024',
   'Assets/Pictures/store/spellbook-old.jpg',
   'Photo: Unsplash License', null),

  ('mm-2024',  'books', 'Monster Manual (2025)',
   'The latest Monster Manual with over 500 monsters, all with new stat blocks and artwork.',
   '{"edition":"2025","pages":416,"publisher":"Wizards of the Coast","monsters":"500+"}',
   'book', 4999, 430,
   'https://www.amazon.com/s?k=Dungeons+Dragons+Monster+Manual+2025',
   'Assets/Pictures/store/journal-gemstone.jpg',
   'Photo: Pexels License', null),

  ('core-gift-set',  'books', 'D&D Core Rulebook Gift Set',
   'PHB, DMG, and Monster Manual together. The complete foundation for any campaign.',
   '{"edition":"Various","books":3,"publisher":"Wizards of the Coast"}',
   'book', 9999, 440,
   'https://www.amazon.com/s?k=Dungeons+Dragons+Core+Rulebook+Gift+Set',
   'Assets/Pictures/store/notebook-spellbook.jpg',
   'Photo: Sam Wilson, CC BY-SA 4.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:William_Shakespeare_Hall%27s_1861_journal_01.jpg'),

  ('tashas-cauldron',  'books', 'Tasha''s Cauldron of Everything',
   'Expanded subclasses, group patrons, puzzles, and optional rules. A must-have supplement.',
   '{"edition":"5e 2020","pages":192,"publisher":"Wizards of the Coast"}',
   'book', 3499, 450,
   'https://www.amazon.com/s?k=Tashas+Cauldron+of+Everything+dnd',
   'Assets/Pictures/store/journal-leather-dark.jpg',
   'Photo: Pexels License', null),

  ('xanathars-guide',  'books', 'Xanathar''s Guide to Everything',
   'Subclasses, spells, tools, and the beholder''s personal tips. Essential player and DM resource.',
   '{"edition":"5e 2017","pages":192,"publisher":"Wizards of the Coast"}',
   'book', 3499, 460,
   'https://www.amazon.com/s?k=Xanathars+Guide+to+Everything+dnd',
   'Assets/Pictures/store/journal-compass.jpg',
   'Photo: Pexels License', null),

  ('starter-set-2024',  'books', 'D&D Starter Set (2024)',
   'Everything you need to start playing D&D: pre-made characters, adventure book, dice, and rules.',
   '{"edition":"2024","includes":"Adventure, characters, dice, rules","players":"2-6"}',
   'book', 1999, 470,
   'https://www.amazon.com/s?k=Dungeons+Dragons+Starter+Set+2024',
   'Assets/Pictures/store/campaign-notebook.jpg',
   'Photo: Nika Benedictova, Unsplash License', null)
on conflict (sku) do update set
  category=excluded.category, name=excluded.name, summary=excluded.summary,
  details=excluded.details, art=excluded.art, price_cents=excluded.price_cents,
  sort=excluded.sort, buy_url=excluded.buy_url, photo=excluded.photo,
  photo_credit=excluded.photo_credit, photo_source=excluded.photo_source;

-- ─────────────────────────────────────────────────────────────────────────────
-- CLOTHING  (12 products)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.marketplace_store_products
  (sku, category, name, summary, details, art, price_cents, sort, buy_url, photo, photo_credit, photo_source)
values
  ('tee-nat1-club',  'clothing', 'Nat 1 Club T-Shirt',
   'Welcome to the Nat 1 Club. Membership is involuntary. Cotton tee for the unluckiest roller at the table.',
   '{"material":"Cotton","sizes":["S","M","L","XL","XXL"]}',
   'tee:NAT 1 CLUB', 1499, 500,
   'https://www.amazon.com/s?k=nat+1+club+dnd+t+shirt',
   'Assets/Pictures/store/tee-nat1-club.jpg',
   'Photo: Juan de Vojnikov, CC BY-SA 3.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Ironed_black_T-shirt_(001).JPG'),

  ('tee-mimic-chest',  'clothing', 'Mimic Chest T-Shirt',
   'That chest is definitely safe. Definitely. A mimic-themed tee for the trusting adventurer.',
   '{"material":"Cotton","sizes":["S","M","L","XL","XXL"]}',
   'tee:MIMIC', 1499, 510,
   'https://www.aliexpress.com/w/wholesale-mimic-chest-dnd-t-shirt.html',
   'Assets/Pictures/store/tee-mimic.jpg',
   'Photo: Juan de Vojnikov, CC BY-SA 3.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Ironed_black_T-shirt_(003).JPG'),

  ('tee-trust-dm',  'clothing', 'Trust Your DM T-Shirt',
   'Trust your Dungeon Master. What could possibly go wrong? Famous last words on cotton.',
   '{"material":"Cotton blend","sizes":["S","M","L","XL","XXL"]}',
   'tee:TRUST DM', 1799, 520,
   'https://www.amazon.com/s?k=trust+your+dm+dnd+shirt',
   'Assets/Pictures/store/tee-trust-dm.jpg',
   'Photo: THOR, CC BY 2.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Ringflash_Tshirt_Blank_Template_(3214240974).jpg'),

  ('tee-class-barbarian',  'clothing', 'Barbarian Class T-Shirt',
   'I would like to rage. A tee for the barbarian who solves every problem with a greataxe.',
   '{"material":"Cotton","sizes":["S","M","L","XL","XXL"]}',
   'tee:BARBARIAN', 1499, 530,
   'https://www.aliexpress.com/w/wholesale-barbarian+dnd+t+shirt+class.html',
   'Assets/Pictures/store/tshirt-casual.jpg',
   'Photo: cottonbro, Pexels License', null),

  ('tee-meme-bard',  'clothing', 'Bard Meme T-Shirt',
   'I seduce the dragon. The bard''s answer to every encounter, now on a shirt.',
   '{"material":"Cotton","sizes":["S","M","L","XL","XXL"]}',
   'tee:BARD', 1499, 540,
   'https://www.amazon.com/s?k=bard+dnd+funny+t+shirt',
   'Assets/Pictures/store/tshirt-hanger.jpg',
   'Photo: Anna Nekrashevich, Pexels License', null),

  ('hoodie-dragon',  'clothing', 'Dragon Silhouette Hoodie',
   'Heavyweight hoodie with a subtle dragon silhouette on the chest. Cozy enough for a long rest.',
   '{"material":"Cotton/Polyester blend","sizes":["S","M","L","XL","XXL"],"weight":"Heavyweight"}',
   'hoodie', 3499, 550,
   'https://www.amazon.com/s?k=dragon+silhouette+hoodie+dnd',
   'Assets/Pictures/store/hoodie-dark.jpg',
   'Photo: Unsplash License', null),

  ('hoodie-fog-logo',  'clothing', 'D20 Zip-Up Hoodie',
   'Full-zip hoodie with embroidered D20 logo on the chest. Layer up for game night.',
   '{"material":"Cotton/Polyester blend","sizes":["S","M","L","XL","XXL"],"style":"Full zip"}',
   'hoodie', 3999, 560,
   'https://www.aliexpress.com/w/wholesale-d20+zip+up+hoodie+dnd.html',
   'Assets/Pictures/store/hoodie-fog.jpg',
   'Photo: Premeditated, CC BY-SA 4.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Holzweiler_hanger_hoodie_(upper).jpg'),

  ('cap-d20',  'clothing', 'D20 Embroidered Cap',
   'Embroidered D20 on a structured baseball cap. Roll with style at the table or the tavern.',
   '{"material":"Cotton twill","style":"Structured baseball cap","fit":"Adjustable"}',
   'cap', 1299, 570,
   'https://www.aliexpress.com/w/wholesale-d20-embroidered-hat-dnd.html',
   'Assets/Pictures/store/cap-crit.jpg',
   'Photo: TexasRebel (derivative by ReneeWrites), CC BY 4.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Baseball_cap.png'),

  ('cap-class-embroidered',  'clothing', 'Class Emblem Cap',
   'Baseball cap with embroidered D&D class emblem. Available in Fighter, Rogue, Wizard, and more.',
   '{"material":"Cotton twill","fit":"Adjustable snapback"}',
   'cap', 1499, 580,
   'https://www.amazon.com/s?k=dnd+class+embroidered+cap+hat',
   'Assets/Pictures/store/cap-embroidered.jpg',
   'Photo: yousefsammm, Pexels License', null),

  ('cap-trucker',  'clothing', 'D&D Trucker Hat',
   'Mesh-back trucker hat with D20 patch. Breathable for summer sessions and outdoor games.',
   '{"material":"Cotton + mesh","style":"Trucker","fit":"Snapback"}',
   'cap', 1199, 590,
   'https://www.aliexpress.com/w/wholesale-dnd+trucker+hat+d20.html',
   'Assets/Pictures/store/cap-gray-embr.jpg',
   'Photo: introspectivedsgn, Pexels License', null),

  ('beanie-dragon',  'clothing', 'Dragon Knit Beanie',
   'Knit beanie with embroidered dragon motif. Warm enough for Icewind Dale.',
   '{"material":"Acrylic knit","style":"Cuff beanie"}',
   'beanie', 1299, 600,
   'https://www.amazon.com/s?k=dragon+beanie+knit+hat+dnd',
   'Assets/Pictures/store/beanie-dragon.jpg',
   'Photo: Olivia Craftox, CC BY-SA 2.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Slouchy_beanie_with_stars._Jacquard_knitting_pattern.jpg'),

  ('beanie-dice',  'clothing', 'D20 Dice Beanie',
   'Slouchy beanie with knitted D20 pattern. Crit warmth on cold game nights.',
   '{"material":"Acrylic knit","style":"Slouchy beanie"}',
   'beanie', 1199, 610,
   'https://www.aliexpress.com/w/wholesale-dice+beanie+knit+hat.html',
   'Assets/Pictures/store/beanie-knit-pair.jpg',
   'Photo: Lee Hanson, Pexels License', null)
on conflict (sku) do update set
  category=excluded.category, name=excluded.name, summary=excluded.summary,
  details=excluded.details, art=excluded.art, price_cents=excluded.price_cents,
  sort=excluded.sort, buy_url=excluded.buy_url, photo=excluded.photo,
  photo_credit=excluded.photo_credit, photo_source=excluded.photo_source;

-- ─────────────────────────────────────────────────────────────────────────────
-- EVERYDAY & FUN  (15 products)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public.marketplace_store_products
  (sku, category, name, summary, details, art, price_cents, sort, buy_url, photo, photo_credit, photo_source)
values
  ('mug-dm-tears',  'everyday', 'DM Tears Coffee Mug',
   'A black ceramic mug for the DM who runs on caffeine and player suffering.',
   '{"material":"Ceramic","volume":"350 ml","color":"Black"}',
   'mug:DM TEARS', 1499, 700,
   'https://www.amazon.com/s?k=dungeon+master+tears+coffee+mug',
   'Assets/Pictures/store/mug-dm-tears.jpg',
   'Photo: www.Pixel.la Free Stock Photos, CC0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Black-and-white-coffee-cup-mug_(23698833853)_(cropped).jpg'),

  ('mug-tavern',  'everyday', 'Tavern Keeper Mug',
   'White ceramic mug. Start every morning like you are opening the tavern for another long day.',
   '{"material":"Ceramic","volume":"350 ml","color":"White"}',
   'mug:TAVERN', 1499, 710,
   'https://www.amazon.com/s?k=dnd+tavern+coffee+mug',
   'Assets/Pictures/store/mug-tavern.jpg',
   'Photo: Janko Ferlic, CC0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:White_Ceramic_Mug_Filled_With_Coffee_Beside_Coffee_Beans_(43087322071).jpg'),

  ('mug-d20-ceramic',  'everyday', 'D20 Ceramic Mug Set',
   'Matching pair of ceramic mugs with D20 designs. For the couple who rolls together.',
   '{"material":"Ceramic","volume":"400 ml","pieces":2}',
   'mug:D20', 2499, 720,
   'https://www.aliexpress.com/w/wholesale-d20+ceramic+mug+dnd.html',
   'Assets/Pictures/store/mug-ceramic-pair.jpg',
   'Photo: korekkaptures, Pexels License', null),

  ('tankard-medieval',  'everyday', 'Medieval Wooden Tankard',
   'Authentic-style wooden tankard. Because adventurers do not drink from glass.',
   '{"material":"Wood","volume":"500 ml","style":"Medieval barrel"}',
   'mug:TANKARD', 2499, 730,
   'https://www.aliexpress.com/w/wholesale-medieval-wooden-beer-mug-tankard.html',
   'Assets/Pictures/store/wooden-bowl-dark.jpg',
   'Photo: rkphotography, Pexels License', null),

  ('tankard-horn',  'everyday', 'Viking Horn Tankard',
   'Drinking horn with wooden stand. Toast your victories like a true Norse adventurer.',
   '{"material":"Horn + wood stand","volume":"400 ml","style":"Viking"}',
   'mug:HORN', 2999, 740,
   'https://www.amazon.com/s?k=viking+drinking+horn+tankard+stand',
   'Assets/Pictures/store/mug-brown-wooden.jpg',
   'Photo: Jin He, Pexels License', null),

  ('tumbler-nat20',  'everyday', 'Nat 20 Travel Tumbler',
   'Insulated travel tumbler with Nat 20 design. Keeps your coffee hot through a 4-hour session.',
   '{"material":"Stainless steel","volume":"500 ml","insulated":true}',
   'cup', 1999, 750,
   'https://www.amazon.com/s?k=nat+20+travel+tumbler+dnd',
   'Assets/Pictures/store/cup-travel-nat20.jpg',
   'Photo: Brugo, CC BY 3.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Travel_mug.jpg'),

  ('tumbler-adventure',  'everyday', 'Adventure Awaits Tumbler',
   'Stainless steel tumbler with leak-proof lid. Hydration for the road between dungeons.',
   '{"material":"Stainless steel","volume":"600 ml","insulated":true}',
   'cup', 1799, 760,
   'https://www.aliexpress.com/w/wholesale-adventure+travel+tumbler+stainless.html',
   'Assets/Pictures/store/cup-travel.jpg',
   'Photo: Unsplash License', null),

  ('tumbler-black-steel',  'everyday', 'Matte Black Insulated Bottle',
   'Sleek matte black bottle. Double-walled insulation keeps drinks cold for 24 hours or hot for 12.',
   '{"material":"Stainless steel","volume":"750 ml","insulated":true,"color":"Matte black"}',
   'cup', 2299, 770,
   'https://www.amazon.com/s?k=matte+black+insulated+water+bottle',
   'Assets/Pictures/store/tumbler-black.jpg',
   'Photo: Ivan Larin, Pexels License', null),

  ('tumbler-outdoor',  'everyday', 'Outdoor Adventure Bottle',
   'Rugged insulated bottle with carabiner clip. Built for sessions in the park and hikes to game night.',
   '{"material":"Stainless steel","volume":"500 ml","insulated":true,"clip":"Carabiner"}',
   'cup', 1999, 780,
   'https://www.aliexpress.com/w/wholesale-outdoor+insulated+bottle+carabiner.html',
   'Assets/Pictures/store/tumbler-outdoor.jpg',
   'Photo: dimkidama, Pexels License', null),

  ('poster-dragon',  'everyday', 'Dragon Fantasy Art Print',
   'High-quality art print featuring a dragon in a fantasy landscape. Ready to frame.',
   '{"material":"Premium matte paper","size":"18x24 inch"}',
   'poster', 1499, 790,
   'https://www.amazon.com/s?k=dragon+fantasy+art+print+poster',
   'Assets/Pictures/store/poster-art.jpg',
   'Photo: Unsplash License', null),

  ('poster-map',  'everyday', 'Fantasy World Map Poster',
   'Detailed parchment-style fantasy world map. Decorate your game room or plan your next campaign.',
   '{"material":"Premium matte paper","size":"24x36 inch","style":"Parchment"}',
   'poster', 1799, 800,
   'https://www.amazon.com/s?k=fantasy+world+map+poster+parchment+dnd',
   'Assets/Pictures/store/poster-dragon-map.jpg',
   'Photo: Yale University Press, Public domain, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Vinland_Map_HiRes.jpg'),

  ('canvas-art',  'everyday', 'D&D Canvas Wall Art',
   'Stretched canvas print with fantasy battle scene. Gallery-wrapped, ready to hang.',
   '{"material":"Canvas","size":"16x20 inch","style":"Gallery-wrapped"}',
   'poster', 2999, 810,
   'https://www.amazon.com/s?k=dungeons+dragons+canvas+wall+art',
   'Assets/Pictures/store/canvas-wall-art.jpg',
   'Photo: hngstrm, Pexels License', null),

  ('sticker-sheet',  'everyday', 'D&D Sticker Sheet (50 pcs)',
   'Fifty vinyl stickers with D&D class icons, funny quotes, and fantasy art. Waterproof and durable.',
   '{"material":"Vinyl","pieces":50,"waterproof":true}',
   'stickers', 799, 820,
   'https://www.aliexpress.com/w/wholesale-dnd+stickers+50+vinyl+waterproof.html',
   'Assets/Pictures/store/sticker-sheet.jpg',
   'Photo: Unsplash License', null),

  ('sticker-crit-fails',  'everyday', 'Crit & Fail Sticker Pack',
   'Sticker pack featuring natural 20 celebrations and natural 1 disasters. For laptops, bottles, and journals.',
   '{"material":"Vinyl","pieces":25,"waterproof":true}',
   'stickers', 599, 830,
   'https://www.amazon.com/s?k=dnd+critical+hit+sticker+pack',
   'Assets/Pictures/store/stickers-crit-fails.jpg',
   'Photo: nclm, CC BY-SA 4.0, via Wikimedia Commons',
   'https://commons.wikimedia.org/wiki/File:Dot_stickers_-_Large_-_1_sheet.jpg'),

  ('sticker-laptop',  'everyday', 'RPG Laptop Sticker Bundle',
   'Premium die-cut stickers sized for laptops. Dragons, dice, swords, and scrolls.',
   '{"material":"Vinyl","pieces":30,"die-cut":true}',
   'stickers', 899, 840,
   'https://www.aliexpress.com/w/wholesale-dnd+laptop+stickers+fantasy.html',
   'Assets/Pictures/store/sticker-laptop.jpg',
   'Photo: meyra, Pexels License', null)
on conflict (sku) do update set
  category=excluded.category, name=excluded.name, summary=excluded.summary,
  details=excluded.details, art=excluded.art, price_cents=excluded.price_cents,
  sort=excluded.sort, buy_url=excluded.buy_url, photo=excluded.photo,
  photo_credit=excluded.photo_credit, photo_source=excluded.photo_source;
