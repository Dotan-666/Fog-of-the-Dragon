/**
 * D&D 5e 2014 options that are NOT in the free System Reference Document 5.1, by name only.
 *
 * Fog of the Dragon can only include rules text that is openly licensed (SRD 5.1, CC BY 4.0). The options below are in
 * the 2014 Player's Handbook, so only their names are listed here (names alone, no rules text), with where to find
 * them legally. Players can add one with their DM's approval as Homebrew (Homebrew → Create) using their own book.
 * Shown by the character creator in 2014 mode ("More 2014 options").
 */
(function (global) {
  'use strict';

  var beyond = {
    note: 'These 2014 options are in the Player\'s Handbook (2014), not in the free System Reference Document 5.1, so Fog of the Dragon can\'t include their rules. To use one, look it up in an official source: the Player\'s Handbook (2014) (search online for where to get it, in print or digitally) or the free Basic Rules (2014) on D&D Beyond, which cover part of it. Then, with your DM\'s approval, add it as Homebrew.',
    sources: [
      { name: 'Basic Rules (2014), free to read on D&D Beyond', url: 'https://www.dndbeyond.com/sources/dnd/basic-rules-2014' },
      { name: 'System Reference Document 5.1 (the free rules in Fog of the Dragon), from Wizards of the Coast', url: 'https://dnd.wizards.com/resources/systems-reference-document' },
    ],
    subclasses: {
      barbarian: ['Path of the Totem Warrior'],
      bard: ['College of Valor'],
      cleric: ['Knowledge Domain', 'Light Domain', 'Nature Domain', 'Tempest Domain', 'Trickery Domain', 'War Domain'],
      druid: ['Circle of the Moon'],
      fighter: ['Battle Master', 'Eldritch Knight'],
      monk: ['Way of Shadow', 'Way of the Four Elements'],
      paladin: ['Oath of the Ancients', 'Oath of Vengeance'],
      ranger: ['Beast Master'],
      rogue: ['Arcane Trickster', 'Assassin'],
      sorcerer: ['Wild Magic'],
      warlock: ['The Archfey', 'The Great Old One'],
      wizard: ['School of Abjuration', 'School of Conjuration', 'School of Divination', 'School of Enchantment', 'School of Illusion', 'School of Necromancy', 'School of Transmutation'],
    },
    subraces: {
      dwarf: ['Mountain Dwarf'],
      elf: ['Wood Elf', 'Dark Elf (Drow)'],
      halfling: ['Stout Halfling'],
      gnome: ['Forest Gnome'],
      human: ['Variant Human (a feat and a skill instead of +1 to every ability)'],
    },
    backgrounds: ['Charlatan', 'Criminal', 'Entertainer', 'Folk Hero', 'Guild Artisan', 'Hermit', 'Noble', 'Outlander', 'Sage', 'Sailor', 'Soldier', 'Urchin'],
    feats: ['Actor', 'Alert', 'Athlete', 'Charger', 'Crossbow Expert', 'Defensive Duelist', 'Dual Wielder', 'Dungeon Delver', 'Durable', 'Elemental Adept',
      'Great Weapon Master', 'Healer', 'Heavily Armored', 'Heavy Armor Master', 'Inspiring Leader', 'Keen Mind', 'Lightly Armored', 'Linguist', 'Lucky', 'Mage Slayer',
      'Magic Initiate', 'Martial Adept', 'Medium Armor Master', 'Mobile', 'Moderately Armored', 'Mounted Combatant', 'Observant', 'Polearm Master', 'Resilient',
      'Ritual Caster', 'Savage Attacker', 'Sentinel', 'Sharpshooter', 'Shield Master', 'Skilled', 'Skulker', 'Spell Sniper', 'Tavern Brawler', 'Tough', 'War Caster', 'Weapon Master'],
  };

  var rules = (global.FogEditions && global.FogEditions.rulesFor('5e-2014')) || global.FogRules2014Engine;
  if (rules) rules.beyondSrd = beyond;
  global.FogRules2014Beyond = beyond;
})(typeof window !== 'undefined' ? window : globalThis);
