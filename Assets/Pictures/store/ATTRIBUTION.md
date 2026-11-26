# Store product photos

Catalog v3 (2026-11-25, `supabase/migrations/20261125120000_store_catalog_v3.sql`): every product in the official store
uses a product photo uploaded to this folder by the site owner. Each product has its own photo; no photo is shared
between products. The site owner is responsible for having the right to use these photos (they were supplied without a
source or license note; many look like retailer listing photos, so confirm the rights before going public).

The `photo` column only accepts lowercase file names, so each upload has a descriptive lowercase copy. The original
uploads are kept unchanged next to their copies.

| Product file (used by the store) | Original upload | Product |
|---|---|---|
| dice-blue-dragon-core.jpg | UntitQled.jpg | Blue Dragon Core Dice Set |
| dice-skull-resin.jpg | UntitSled.jpg | Crimson Skull Dice Set |
| dice-crimson-rune.webp | Untitled.webp | Crimson Rune Dice Set |
| dice-blue-red-swirl.webp | Untitleed.webp | Blue & Crimson Swirl Dice Set |
| dice-blue-flash-stone.jpg | images.jpg | Blue Flash Stone Dice Set |
| dice-black-green-d100.jpg | images1.jpg | Venom Complete Dice Set with D100 |
| dice-red-dragon-eye.jpg | imahges.jpg | Red Dragon Eye Dice Set |
| d20-led-light-up.jpg | smart-cube.jpg | Light-Up LED D20 |
| tower-red-dragon-keep.jpg | imaWges.jpg | Red Dragon Keep Dice Tower |
| tower-skull-castle.jpg | imagaes.jpg | Skull Citadel Dice Tower |
| tower-wyrm-watch.jpg | imagdes.jpg | Wyrm's Watch Dice Tower |
| bag-goblin-head.jpg | imadsges.jpg | Goblin Head Dice Bag |
| bag-charcoal-drawstring.jpg | imageas.jpg | Charcoal Drawstring Dice Bag |
| bag-dragon-eye.jpg | imasgses.jpg | Dragon Eye Dice Bag |
| screen-roll-for-initiative.jpg | imagexs.jpg | Roll for Initiative DM Screen |
| screen-dungeon-master-wood.jpg | imagses.jpg | Carved Wooden DM Screen |
| screen-violet-dragon.jpg | imakges.jpg | Violet Dragon DM Screen |
| screen-dragon-art.jpg | imasges.jpg | Dragonfire DM Screen with Reference Sheets |
| mat-parchment-grid.webp | Untqitled.webp | Parchment Grid Battle Mat (36 × 24 in) |
| mat-neoprene-overlays.jpg | imaswges.jpg | Battle Map & Game Mat with Grid Overlays |
| tee-dont-worry-plan.webp | Untitaled.webp | Don't Worry, I Have a Plan T-Shirt |
| tee-dad-stat-block.webp | Untitfled.webp | DAD Stat Block T-Shirt |
| tee-roll-for-concentration.webp | shopping.webp | Roll for Concentration T-Shirt |
| cap-i-had-a-plan.jpg | a.jpg | I Had a Plan Cap |
| cap-embroidered-dice.jpg | imagaaes.jpg | Embroidered Dice Cap |
| glasses-mythic-dragon.webp | Undtitled.webp | Mythic Dragon Glass Collection |
| mug-dragon-egg.webp | Untitledd.webp | Dragon Egg Mug |
| tankard-dungeon-master.jpg | aimages.jpg | Dungeon Master Wooden Tankard |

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
