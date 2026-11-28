# Store product photos

Catalog v3 (2026-11-25, `supabase/migrations/20261125120000_store_catalog_v3.sql`): every product in the official store
uses a product photo uploaded to this folder by the site owner. Each product has its own photo; no photo is shared
between products. The site owner is responsible for having the right to use these photos (they were supplied without a
source or license note; many look like retailer listing photos, so confirm the rights before going public).

The `photo` column only accepts lowercase file names, so each upload was given a descriptive lowercase name. The original
uploads (identical copies, e.g. `Untitled.webp`, `images.jpg`) were removed on 2026-11-28 at the site owner's request; they
are in the Git history.

| Product file (used by the store) | Product |
|---|---|
| dice-blue-dragon-core.jpg | Blue Dragon Core Dice Set |
| dice-skull-resin.jpg | Crimson Skull Dice Set |
| dice-crimson-rune.webp | Crimson Rune Dice Set |
| dice-blue-red-swirl.webp | Blue & Crimson Swirl Dice Set |
| dice-blue-flash-stone.jpg | Blue Flash Stone Dice Set |
| dice-black-green-d100.jpg | Venom Complete Dice Set with D100 |
| dice-red-dragon-eye.jpg | Red Dragon Eye Dice Set |
| d20-led-light-up.jpg | Light-Up LED D20 |
| tower-red-dragon-keep.jpg | Red Dragon Keep Dice Tower |
| tower-skull-castle.jpg | Skull Citadel Dice Tower |
| tower-wyrm-watch.jpg | Wyrm's Watch Dice Tower |
| bag-goblin-head.jpg | Goblin Head Dice Bag |
| bag-charcoal-drawstring.jpg | Charcoal Drawstring Dice Bag |
| bag-dragon-eye.jpg | Dragon Eye Dice Bag |
| screen-roll-for-initiative.jpg | Roll for Initiative DM Screen |
| screen-dungeon-master-wood.jpg | Carved Wooden DM Screen |
| screen-violet-dragon.jpg | Violet Dragon DM Screen |
| screen-dragon-art.jpg | Dragonfire DM Screen with Reference Sheets |
| mat-parchment-grid.webp | Parchment Grid Battle Mat (36 × 24 in) |
| mat-neoprene-overlays.jpg | Battle Map & Game Mat with Grid Overlays |
| tee-dont-worry-plan.webp | Don't Worry, I Have a Plan T-Shirt |
| tee-dad-stat-block.webp | DAD Stat Block T-Shirt |
| tee-roll-for-concentration.webp | Roll for Concentration T-Shirt |
| cap-i-had-a-plan.jpg | I Had a Plan Cap |
| cap-embroidered-dice.jpg | Embroidered Dice Cap |
| glasses-mythic-dragon.webp | Mythic Dragon Glass Collection |
| mug-dragon-egg.webp | Dragon Egg Mug |
| tankard-dungeon-master.jpg | Dungeon Master Wooden Tankard |

## Files in this folder that the store does not use

| File | Why |
|---|---|
| imaages.jpg | A blank parchment grid mat that looks like the same product as `Untqitled.webp` (no size or details visible), so it was not listed as a separate product. |
| imgreEs.htm | Not an image: a saved Google Images web page that points to an Amazon photo. |
| hoodie-fog.jpg | Photo from the old catalog: [Holzweiler hanger hoodie (upper).jpg](https://commons.wikimedia.org/wiki/File:Holzweiler_hanger_hoodie_(upper).jpg), Premeditated, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0). |
| poly-dice-wood.jpg | Stock photo from an earlier attempt: [Polyhedral dice on wooden surface](https://www.pexels.com/photo/7061817/), Stephen Hardy, [Pexels License](https://www.pexels.com/license/). |
| tumbler-outdoor.jpg | Stock photo from an earlier attempt (shows a third-party brand logo): [Hand holding insulated bottle by stream](https://www.pexels.com/photo/14022334/), dimkidama, [Pexels License](https://www.pexels.com/license/). |

The photos of the previous catalogs (removed from this folder) and their credits are in the Git history of this file.
Two of them are still used by the landing page and now live in `Assets/Pictures/landing/` (see the ATTRIBUTION.md there).
