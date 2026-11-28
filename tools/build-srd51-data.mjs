#!/usr/bin/env node
/**
 * Fog of the Dragon — SRD 5.1 (D&D 5e 2014 rules) data generator.
 *
 *   node tools/build-srd51-data.mjs --json <dir>
 *
 * --json  Folder with the 5e-bits/5e-database `src/2014/en` JSON files at the pinned commit below
 *         (https://github.com/5e-bits/5e-database, MIT-licensed structure; the content is the SRD 5.1).
 *         The folder is only read as data; nothing from it is executed.
 *
 * Output (same shape as the 2024 files where the rules allow it, so the engine can reuse its code):
 *   JS/character-engine/data/srd-5.1-core.js    registers the 2014 rules as FogEditions '5e-2014'
 *                                                (never overwrites window.FogRules, the 2024 rules)
 *   JS/character-engine/data/srd-5.1-spells.js  adds .spells to the 2014 rules
 *   Assets/Data/srd-5.1-monsters.json           the 2014 bestiary (compendium dataset)
 *
 * 2014 differences kept as data (used by the 2014 character builder in phase 3): races with ability score increases and
 * subraces; backgrounds without ability increases or feats; feats as an optional replacement for an Ability Score
 * Improvement; Fighting Style as a class feature with its own options; no Weapon Mastery; subclasses chosen at level 1, 2
 * or 3; "known" casters (Bard, Ranger, Sorcerer, Warlock) with spells-known tables; separate damage and condition immunities.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = '5e-bits/5e-database@a6212beb4b278917c2cff41c2b04c4ef4f3e0d6f (src/2014/en)';
const ATTRIBUTION = 'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.';
const STRUCTURE_NOTE = 'Structured data derived from 5e-bits/5e-database (MIT License, Copyright (c) 2018-2020 Adrian Padua, Christopher Ward).';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const SRC = args[args.indexOf('--json') + 1];
if (!SRC || args.indexOf('--json') < 0 || !fs.existsSync(SRC)) { console.error('Usage: node tools/build-srd51-data.mjs --json <5e-database src/2014/en folder>'); process.exit(1); }
const load = (name) => JSON.parse(fs.readFileSync(path.join(SRC, '5e-SRD-' + name + '.json'), 'utf8'));

// ---------------------------------------------------------------------------------------------------------------------
const ABILS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ABIL_NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const CLASS_IDS = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];
const CASTER = { bard: 'full', cleric: 'full', druid: 'full', sorcerer: 'full', wizard: 'full', paladin: 'half', ranger: 'half', warlock: 'pact' };
const PREPARES = { cleric: true, druid: true, paladin: true, wizard: true }; // the rest of the casters know a fixed number
const text = (d) => (Array.isArray(d) ? d.join('\n\n') : String(d || '')).replace(/\r\n?/g, '\n').trim();
const title = (s) => String(s || '').replace(/\b([a-z])/g, (m) => m.toUpperCase());
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const camel = (s) => s.replace(/_([a-z0-9])/g, (m, c) => c.toUpperCase());
const signed = (n) => (n >= 0 ? '+' + n : String(n));
const mod = (score) => Math.floor((score - 10) / 2);
const cost = (c) => (c ? c.quantity + ' ' + String(c.unit).toUpperCase() : null);
const camelObj = (o) => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [camel(k), v])) : o);
const byIndex = (list) => Object.fromEntries(list.map((x) => [x.index, x]));

const Skills = load('Skills'), Languages = load('Languages'), Alignments = load('Alignments'), Equipment = load('Equipment');
const Props = load('Weapon-Properties'), Feats = load('Feats'), Backgrounds = load('Backgrounds'), Races = load('Races');
const Subraces = load('Subraces'), Traits = load('Traits'), Classes = load('Classes'), Levels = load('Levels');
const Features = load('Features'), Subclasses = load('Subclasses'), Spells = load('Spells'), Conditions = load('Conditions');
const Monsters = load('Monsters'), Abilities = load('Ability-Scores');
const TRAIT = byIndex(Traits), FEATURE = byIndex(Features), SUBRACE = byIndex(Subraces);

// ---------------------------------------------------------------------------------------------------------------------
// Core rules
const skills = Skills.map((s) => ({ id: s.index, name: s.name, ability: s.ability_score.index, description: text(s.desc) }));
const languages = {
  standard: Languages.filter((l) => l.type === 'Standard').map((l) => ({ id: l.index, name: l.name, typicalSpeakers: (l.typical_speakers || []).join(', '), script: l.script || null })),
  // The 2014 rules call these "exotic" languages; the key matches the 2024 data's "rare" so shared code can read both.
  rare: Languages.filter((l) => l.type !== 'Standard').map((l) => ({ id: l.index, name: l.name, typicalSpeakers: (l.typical_speakers || []).join(', '), script: l.script || null })),
};
const abilityMethods = {
  'standard-array': { id: 'standard-array', label: 'Standard Array', description: 'Assign each of these six scores to a different ability: 15, 14, 13, 12, 10, 8. Then apply your racial increases.', scores: [15, 14, 13, 12, 10, 8] },
  'point-buy': { id: 'point-buy', label: 'Point Buy (27 points)', description: 'Spend 27 points. Every score starts at 8 and can be raised to at most 15 before racial increases.', min: 8, max: 15, budget: 27, costs: { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 } },
  random: { id: 'random', label: 'Roll 4d6', description: 'Roll four d6 and add the highest three, six times; assign the totals to your abilities. Then apply your racial increases.' },
};
const TOOL_FAMILY = { "Artisan's Tools": 'artisan', 'Gaming Sets': 'gaming', 'Musical Instrument': 'instrument', 'Other Tools': 'other' };
const tools = Equipment.filter((e) => e.equipment_category && e.equipment_category.index === 'tools')
  .map((e) => ({ id: e.index, name: e.name, family: TOOL_FAMILY[e.tool_category] || 'other', cost: cost(e.cost) }));
const weapons = {};
Equipment.filter((e) => e.equipment_category && e.equipment_category.index === 'weapon').forEach((e) => {
  const props = (e.properties || []).map((p) => p.name);
  weapons[e.index] = {
    id: e.index, name: e.name, category: String(e.weapon_category || '').toLowerCase(), kind: String(e.weapon_range || '').toLowerCase(),
    damage: e.damage ? e.damage.damage_dice : null, damageType: e.damage ? e.damage.damage_type.name : null, properties: props,
    finesse: props.includes('Finesse'), light: props.includes('Light'),
    range: e.range ? (e.range.long ? e.range.normal + '/' + e.range.long : String(e.range.normal)) : null,
    thrownRange: e.throw_range ? e.throw_range.normal + '/' + e.throw_range.long : null,
    versatileDamage: e.two_handed_damage ? e.two_handed_damage.damage_dice : null, cost: cost(e.cost), weight: e.weight != null ? e.weight : null,
  };
});
const armor = {};
Equipment.filter((e) => e.equipment_category && e.equipment_category.index === 'armor').forEach((e) => {
  const cat = String(e.armor_category || '').toLowerCase();
  armor[e.index] = {
    id: e.index, name: e.name, category: cat === 'shield' ? 'shield' : cat, baseAC: e.armor_class ? e.armor_class.base : null,
    addDex: !!(e.armor_class && e.armor_class.dex_bonus), maxDex: e.armor_class && e.armor_class.max_bonus != null ? e.armor_class.max_bonus : null,
    strength: e.str_minimum || null, stealthDisadvantage: !!e.stealth_disadvantage, cost: cost(e.cost), weight: e.weight != null ? e.weight : null,
  };
});
const weaponProperties = Props.map((p) => ({ id: p.index, name: p.name, description: text(p.desc) }));
const gear = {};
Equipment.filter((e) => e.equipment_category && e.equipment_category.index === 'adventuring-gear').forEach((e) => {
  gear[e.index] = { id: e.index, name: e.name, cost: cost(e.cost), weight: e.weight != null ? e.weight : null, description: text(e.desc) || null,
    contents: e.contents && e.contents.length ? e.contents.map((c) => ({ id: c.item.index, name: c.item.name, count: c.quantity })) : null };
});
const feats = {};
Feats.forEach((f) => {
  feats[f.index] = {
    id: f.index, name: f.name, category: 'general', // 2014: a feat is optional and replaces an Ability Score Improvement
    prerequisite: (f.prerequisites || []).map((p) => (p.ability_score ? ABIL_NAME[p.ability_score.index] + ' ' + p.minimum_score + ' or higher' : '')).filter(Boolean).join(', ') || null,
    prerequisites: (f.prerequisites || []).filter((p) => p.ability_score).map((p) => ({ ability: p.ability_score.index, minimum: p.minimum_score })),
    repeatable: false, description: text(f.desc),
  };
});
const optionStrings = (o) => (o && o.from && o.from.options ? o.from.options.map((x) => x.string || x.desc || (x.item && x.item.name) || '').filter(Boolean) : []);
const backgrounds = {};
Backgrounds.forEach((b) => {
  backgrounds[b.index] = {
    id: b.index, name: b.name,
    skills: (b.starting_proficiencies || []).filter((p) => /^skill-/.test(p.index)).map((p) => p.index.replace(/^skill-/, '')),
    languageChoices: b.language_options ? b.language_options.choose : 0,
    equipment: (b.starting_equipment || []).map((e) => ({ id: e.equipment.index, name: e.equipment.name, count: e.quantity })),
    equipmentChoices: (b.starting_equipment_options || []).map((o) => o.desc || '').filter(Boolean),
    gold: b.starting_gold ? b.starting_gold.quantity : 0,
    feature: b.feature ? { name: b.feature.name, description: text(b.feature.desc) } : null,
    personalityTraits: optionStrings(b.personality_traits), ideals: optionStrings(b.ideals), bonds: optionStrings(b.bonds), flaws: optionStrings(b.flaws),
  };
});
const bonuses = (list) => Object.fromEntries((list || []).map((a) => [a.ability_score.index, a.bonus]));
const traitList = (refs) => (refs || []).map((r) => TRAIT[r.index]).filter(Boolean).map((t) => ({ id: t.index, name: t.name, description: text(t.desc), proficiencies: (t.proficiencies || []).map((p) => p.index),
    proficiencyChoices: t.proficiency_choices ? { choose: t.proficiency_choices.choose, from: ((t.proficiency_choices.from || {}).options || []).map((o) => o.item && o.item.index).filter(Boolean) } : null }));
const races = {};
Races.forEach((r) => {
  races[r.index] = {
    id: r.index, name: r.name, speed: r.speed, size: r.size, sizeText: r.size_description, ageText: r.age, alignmentText: r.alignment,
    abilityBonuses: bonuses(r.ability_bonuses),
    // e.g. Half-Elf: +1 to two other abilities of your choice
    abilityBonusChoice: r.ability_bonus_options ? { choose: r.ability_bonus_options.choose, bonus: (r.ability_bonus_options.from.options[0] || {}).bonus || 1,
      from: r.ability_bonus_options.from.options.map((o) => o.ability_score.index) } : null,
    languages: (r.languages || []).map((l) => l.index), languageText: r.language_desc,
    languageChoices: r.language_options ? r.language_options.choose : 0,
    proficiencies: (r.starting_proficiencies || []).map((p) => p.index),
    proficiencyChoices: r.starting_proficiency_options ? { choose: r.starting_proficiency_options.choose, from: (r.starting_proficiency_options.from.options || []).map((o) => o.item && o.item.index).filter(Boolean) } : null,
    traits: traitList(r.traits),
    // Dragonborn: the Draconic Ancestry table (each choice sets the breath weapon and resistance)
    traitOptions: Traits.filter((t) => t.parent && (r.traits || []).some((x) => x.index === t.parent.index)).map((t) => ({ parent: t.parent.index, id: t.index, name: t.name,
      damageType: t.trait_specific && t.trait_specific.damage_type ? t.trait_specific.damage_type.name : null, description: text(t.desc) })),
    subraces: (r.subraces || []).map((s) => SUBRACE[s.index]).filter(Boolean).map((s) => ({
      id: s.index, name: s.name, description: text(s.desc), abilityBonuses: bonuses(s.ability_bonuses), traits: traitList(s.racial_traits),
      proficiencies: (s.starting_proficiencies || []).map((p) => p.index), languageChoices: s.language_options ? s.language_options.choose : 0,
      // Hill Dwarf: Dwarven Toughness (+1 hit point per level)
      hpPerLevel: (s.racial_traits || []).some((t) => t.index === 'dwarven-toughness') ? 1 : 0,
    })),
  };
});

// ---------------------------------------------------------------------------------------------------------------------
// Classes
const spellClassList = (cid) => Spells.filter((s) => (s.classes || []).some((c) => c.index === cid)).map((s) => s.index).sort();
const featureDesc = (ref) => { const f = FEATURE[ref.index]; return f ? text(f.desc) : ''; };
const classes = {};
const metamagic = {}, invocations = {};
Classes.forEach((c) => {
  const cid = c.index;
  const lv = Levels.filter((l) => l.class.index === cid && !l.subclass).sort((a, b) => a.level - b.level);
  const levels = {};
  let prevAsi = 0;
  const asiLevels = [];
  lv.forEach((l) => {
    const sc = l.spellcasting || null;
    const e = { proficiencyBonus: l.prof_bonus, features: (l.features || []).map((f) => f.name) };
    if ((l.ability_score_bonuses || 0) > prevAsi) { e.abilityScoreImprovement = true; asiLevels.push(l.level); }
    prevAsi = l.ability_score_bonuses || 0;
    if (sc) {
      if (sc.cantrips_known != null) e.cantrips = sc.cantrips_known;
      if (sc.spells_known != null) e.spellsKnown = sc.spells_known;
      e.slots = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => sc['spell_slots_level_' + n] || 0);
    }
    if (l.class_specific) e.classSpecific = camelObj(l.class_specific);
    levels[l.level] = e;
  });
  const classFeatures = Features.filter((f) => f.class.index === cid && !f.subclass && !f.parent).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
    .map((f) => ({ id: f.index, level: f.level, name: f.name, description: text(f.desc) }));
  const options = {};
  Features.filter((f) => f.class.index === cid && f.parent && !f.subclass).forEach((f) => {
    (options[f.parent.index] = options[f.parent.index] || []).push({ id: f.index, name: f.name.replace(/^[^:]+:\s*/, ''), level: f.level, description: text(f.desc),
      prerequisites: (f.prerequisites || []).map((p) => (p.type === 'level' ? 'Level ' + p.level + '+' : p.type === 'spell' ? 'The ' + p.spell.split('/').pop().replace(/-/g, ' ') + ' cantrip' : p.type === 'feature' ? 'The ' + p.feature.split('/').pop().replace(/-/g, ' ') + ' feature' : '')).filter(Boolean) });
  });
  const sub = Subclasses.find((s) => s.class.index === cid);
  const subFeatures = Features.filter((f) => f.subclass && sub && f.subclass.index === sub.index && !f.parent).sort((a, b) => a.level - b.level)
    .map((f) => ({ id: f.index, level: f.level, name: f.name, description: text(f.desc) }));
  const subOptions = {};
  Features.filter((f) => f.subclass && sub && f.subclass.index === sub.index && f.parent).forEach((f) => {
    (subOptions[f.parent.index] = subOptions[f.parent.index] || []).push({ id: f.index, name: f.name.replace(/^[^:]+:\s*/, ''), level: f.level, description: text(f.desc) });
  });
  const subLevels = {};
  Levels.filter((l) => l.subclass && sub && l.subclass.index === sub.index).forEach((l) => { subLevels[l.level] = { features: (l.features || []).map((f) => f.name), specific: camelObj(l.subclass_specific || null) }; });
  // Starting equipment as two ready-made packages: option A takes every "(a)" choice, option B every "(b)" (or "(a)" when a
  // choice has only one). Items keep their equipment id, so armor and weapons can be worn and wielded.
  const EQUIP = byIndex(Equipment);
  const itemOf = (index, name, count) => {
    const e = EQUIP[index] || {};
    const cat = e.equipment_category ? e.equipment_category.index : '';
    return Object.assign({ name: name || e.name || index, count: count || 1 }, cat === 'armor' ? { armorId: index } : cat === 'weapon' ? { weaponId: index } : { gearId: index });
  };
  const optionItems = (o) => {
    if (!o) return [];
    if (o.option_type === 'counted_reference') return [itemOf(o.of.index, o.of.name, o.count)];
    if (o.option_type === 'multiple') return (o.items || []).flatMap(optionItems);
    if (o.option_type === 'choice') {
      const ch = o.choice || {};
      const cat = ch.from && ch.from.equipment_category ? ch.from.equipment_category.name : 'item';
      const noun = String(cat).toLowerCase().replace(/s$/, '').replace(/ foci$/, ' focus');
      return [{ name: (ch.choose > 1 ? ch.choose + ' × ' : '') + 'Any ' + noun + ' (your choice)', count: 1, choiceText: ch.desc || null }];
    }
    return [];
  };
  const equipmentPackages = () => {
    const fixed = (c.starting_equipment || []).map((e) => itemOf(e.equipment.index, e.equipment.name, e.quantity));
    const sets = (c.starting_equipment_options || []).map((s) => (s.from && s.from.options) || []);
    const pick = (which) => fixed.concat(sets.flatMap((opts) => optionItems(opts[which] || opts[0])));
    return [{ id: 'A', label: 'Option A', items: pick(0), gp: 0 }, { id: 'B', label: 'Option B', items: pick(1), gp: 0 }];
  };
  const choiceOf = (p) => ({ choose: p.choose, from: (p.from.options || []).map((o) => o.item && o.item.index).filter(Boolean).map((i) => i.replace(/^skill-/, '')), text: p.desc || '' });
  const skillPick = (c.proficiency_choices || []).find((p) => (p.from.options || []).some((o) => o.item && /^skill-/.test(o.item.index)));
  const sc = c.spellcasting || null;
  classes[cid] = {
    id: cid, name: c.name, hitDie: c.hit_die, fixedHpPerLevel: Math.floor(c.hit_die / 2) + 1,
    savingThrows: (c.saving_throws || []).map((s) => s.index),
    skillChoices: skillPick ? choiceOf(skillPick) : null,
    otherProficiencyChoices: (c.proficiency_choices || []).filter((p) => p !== skillPick).map(choiceOf),
    proficiencies: (c.proficiencies || []).filter((p) => !/^saving-throw-/.test(p.index)).map((p) => ({ id: p.index, name: p.name })),
    equipment: (c.starting_equipment || []).map((e) => ({ id: e.equipment.index, name: e.equipment.name, count: e.quantity })),
    equipmentChoices: (c.starting_equipment_options || []).map((o) => o.desc || '').filter(Boolean),
    equipmentPackages: equipmentPackages(),
    multiclassPrerequisites: c.multi_classing && c.multi_classing.prerequisites ? c.multi_classing.prerequisites.map((p) => ({ ability: p.ability_score.index, minimum: p.minimum_score })) : [],
    casterType: CASTER[cid] || 'none',
    spellcasting: sc ? { ability: sc.spellcasting_ability.index, fromLevel: sc.level, preparation: PREPARES[cid] ? 'prepared' : cid === 'warlock' ? 'pact' : 'known',
      info: (sc.info || []).map((i) => ({ name: i.name, description: text(i.desc) })) } : null,
    levels, features: classFeatures, asiLevels, featureOptions: options,
    subclassLevel: subFeatures.length ? subFeatures[0].level : null,
    subclassFlavor: sub ? sub.subclass_flavor : null,
    subclass: sub ? {
      id: sub.index, name: sub.name, flavor: sub.subclass_flavor, description: text(sub.desc), features: subFeatures, featureOptions: subOptions, levels: subLevels,
      spells: (sub.spells || []).map((s) => ({ requires: (s.prerequisites || []).map((p) => p.index), spell: s.spell.index })),
    } : null,
    spellList: CASTER[cid] ? spellClassList(cid) : [],
  };
  (options['metamagic-1'] || []).forEach((m) => { metamagic[m.id.replace(/^metamagic-/, '')] = { id: m.id.replace(/^metamagic-/, ''), name: m.name, description: m.description }; });
  (options['eldritch-invocations'] || []).forEach((v) => {
    const id = v.id.replace(/^eldritch-invocation-/, '');
    const lvl = (FEATURE[v.id].prerequisites || []).find((p) => p.type === 'level');
    invocations[id] = { id, name: v.name, prerequisite: v.prerequisites.join(', ') || null, minLevel: lvl ? lvl.level : null, description: v.description };
  });
});

const conditions = Conditions.map((c) => {
  const lines = (c.desc || []).map((d) => String(d).replace(/^-\s*/, ''));
  const out = { id: c.index, name: c.name, description: text(lines) };
  if (c.index === 'exhaustion') out.levels = (c.desc || []).map((d) => /^(\d)\s*-\s*(.+)$/.exec(d)).filter(Boolean).map((m) => ({ level: Number(m[1]), effect: m[2].trim() }));
  return out;
});

// ---------------------------------------------------------------------------------------------------------------------
// Spells
const rangeFeet = (r) => { const m = /^(\d+)\s*feet/.exec(r || ''); return m ? Number(m[1]) : r === 'Touch' ? 5 : r === 'Self' ? 0 : null; };
const spells = {};
Spells.forEach((s) => {
  const desc = text(s.desc);
  spells[s.index] = {
    id: s.index, name: s.name, level: s.level, school: s.school ? s.school.name : null,
    classes: (s.classes || []).map((c) => c.index), subclasses: (s.subclasses || []).map((c) => c.index),
    castingTime: s.casting_time, ritual: !!s.ritual, range: s.range, rangeFeet: rangeFeet(s.range),
    components: (s.components || []).join(', ') + (s.material ? ' (' + s.material.replace(/\.$/, '') + ')' : ''),
    duration: s.duration, concentration: !!s.concentration,
    damageTypes: s.damage && s.damage.damage_type ? [s.damage.damage_type.index] : [],
    dealsDamage: !!s.damage, attackRoll: !!s.attack_type, savingThrow: s.dc ? ABIL_NAME[s.dc.dc_type.index] : null,
    healing: !!s.heal_at_slot_level, areaOfEffect: s.area_of_effect ? { type: s.area_of_effect.type, size: s.area_of_effect.size } : null,
    description: desc, higherLevels: text(s.higher_level) || null,
  };
});

// ---------------------------------------------------------------------------------------------------------------------
// Monsters (compendium dataset, the 2014 stat block)
const CR = (v) => (v === 0.125 ? '1/8' : v === 0.25 ? '1/4' : v === 0.5 ? '1/2' : String(v));
const usage = (u) => {
  if (!u) return '';
  if (u.type === 'recharge on roll') return ' (Recharge ' + u.min_value + (u.min_value < 6 ? '–6' : '') + ')';
  if (u.type === 'per day') return ' (' + u.times + '/Day)';
  if (u.type === 'recharge after rest') return ' (Recharges after a ' + (u.rest_types || []).map((r) => r + ' rest').join(' or ') + ')';
  return '';
};
const entries = (list) => (list || []).map((a) => ({ name: a.name + usage(a.usage), text: String(a.desc || '').trim() }));
const speedText = (sp) => Object.entries(sp || {}).map(([k, v]) => (k === 'walk' ? v : k === 'hover' ? null : k + ' ' + v)).filter(Boolean).join(', ') + (sp && sp.hover ? ' (hover)' : '');
const monsters = Monsters.map((m) => {
  const saveProf = {}, skillList = [];
  (m.proficiencies || []).forEach((p) => {
    if (/^saving-throw-/.test(p.proficiency.index)) saveProf[p.proficiency.index.replace('saving-throw-', '')] = p.value;
    else if (/^skill-/.test(p.proficiency.index)) skillList.push(p.proficiency.name.replace(/^Skill:\s*/, '') + ' ' + signed(p.value));
  });
  const scores = { str: m.strength, dex: m.dexterity, con: m.constitution, int: m.intelligence, wis: m.wisdom, cha: m.charisma };
  const abilities = Object.fromEntries(ABILS.map((a) => [a, { score: scores[a], mod: signed(mod(scores[a])), save: signed(saveProf[a] != null ? saveProf[a] : mod(scores[a])) }]));
  const ac = (m.armor_class || [])[0] || {};
  const acNote = ac.armor ? ac.armor.map((x) => x.name.toLowerCase()).join(', ') : ac.type && ac.type !== 'dex' ? ac.type + ' armor' : '';
  const senses = Object.entries(m.senses || {}).filter(([k]) => k !== 'passive_perception').map(([k, v]) => cap(k.replace(/_/g, ' ')) + ' ' + v);
  senses.push('Passive Perception ' + (m.senses ? m.senses.passive_perception : 10));
  const list = (l) => (l && l.length ? l.map((x) => (typeof x === 'string' ? x : x.name)).join('; ') : null);
  return {
    id: m.index, name: m.name, group: null, source: 'SRD 5.1', alignment: title(m.alignment), size: m.size, type: cap(m.type), typeTags: m.subtype ? title(m.subtype) : null,
    ac: String(ac.value != null ? ac.value : 10) + (acNote ? ' (' + acNote + ')' : ''), initiative: null, // the 2014 stat block has no Initiative line
    hp: m.hit_points + ' (' + String(m.hit_points_roll || m.hit_dice).replace(/(\d)\s*([+-])\s*(\d)/g, '$1 $2 $3') + ')', hpAverage: m.hit_points, speed: speedText(m.speed),
    abilities, skills: skillList.join(', ') || null,
    vulnerabilities: list(m.damage_vulnerabilities), resistances: list(m.damage_resistances),
    immunities: list(m.damage_immunities), conditionImmunities: list(m.condition_immunities), // kept apart, as the 2014 stat block prints them
    gear: null, senses: senses.join(', '), languages: m.languages || '—',
    cr: CR(m.challenge_rating), crValue: m.challenge_rating, crDetails: m.xp + ' XP; PB ' + signed(m.proficiency_bonus), xp: m.xp, proficiencyBonus: m.proficiency_bonus,
    traits: entries(m.special_abilities), actions: entries(m.actions), bonusActions: [], reactions: entries(m.reactions),
    legendaryActions: entries(m.legendary_actions), legendaryIntro: null, complete: true,
  };
}).sort((a, b) => a.name.localeCompare(b.name));

// ---------------------------------------------------------------------------------------------------------------------
// Write
const meta = {
  id: 'srd-5.1', edition: 'D&D 5E (2014 rules)', source: 'System Reference Document 5.1', license: 'CC BY 4.0', attribution: ATTRIBUTION, structure: STRUCTURE_NOTE,
  generatedFrom: { json: SOURCE }, maxLevel: 20, supportedClassIds: CLASS_IDS,
};
const rules = {
  meta, abilities: ABILS, abilityNames: ABIL_NAME,
  abilityDescriptions: Object.fromEntries(Abilities.map((a) => [a.index, text(a.desc)])),
  skills, languages, abilityMethods, alignments: Alignments.map((a) => a.name), tools, weapons, armor, weaponProperties,
  feats, backgrounds, races, classes, metamagic, invocations, gear, conditions,
};
const banner = (what) => `/**\n * ${what} — GENERATED by tools/build-srd51-data.mjs from ${SOURCE}. Do not edit by hand.\n * ${ATTRIBUTION}\n * ${STRUCTURE_NOTE}\n */\n`;
const core = banner('D&D 5e 2014 rules (SRD 5.1): core rules data') +
  `(function (global) {\n  'use strict';\n  var rules = ${JSON.stringify(rules)};\n` +
  `  if (global.FogEditions) global.FogEditions.register('5e-2014', rules);\n  global.FogRules2014 = rules; // also reachable without FogEditions (tests, tools)\n` +
  `})(typeof window !== 'undefined' ? window : globalThis);\n`;
const spellsJs = banner('D&D 5e 2014 rules (SRD 5.1): spells') +
  `(function (global) {\n  'use strict';\n  var rules = (global.FogEditions && global.FogEditions.rulesFor('5e-2014')) || global.FogRules2014;\n` +
  `  if (!rules) throw new Error('Load srd-5.1-core.js before srd-5.1-spells.js');\n  rules.spells = ${JSON.stringify(spells)};\n})(typeof window !== 'undefined' ? window : globalThis);\n`;
const monsterJson = {
  meta: { id: 'srd-5.1-monsters', kind: 'monster', edition: '2014 (SRD 5.1)', source: 'System Reference Document 5.1', origin: 'official-srd', license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/legalcode', attribution: ATTRIBUTION, structure: STRUCTURE_NOTE, generatedFrom: SOURCE, count: monsters.length },
  monsters,
};
fs.writeFileSync(path.join(ROOT, 'JS/character-engine/data/srd-5.1-core.js'), core);
fs.writeFileSync(path.join(ROOT, 'JS/character-engine/data/srd-5.1-spells.js'), spellsJs);
fs.writeFileSync(path.join(ROOT, 'Assets/Data/srd-5.1-monsters.json'), JSON.stringify(monsterJson));
console.log(`classes ${Object.keys(classes).length}, races ${Object.keys(races).length} (subraces ${Subraces.length}), backgrounds ${Object.keys(backgrounds).length}, feats ${Object.keys(feats).length},`,
  `spells ${Object.keys(spells).length}, monsters ${monsters.length}, conditions ${conditions.length}, weapons ${Object.keys(weapons).length}, armor ${Object.keys(armor).length},`,
  `invocations ${Object.keys(invocations).length}, metamagic ${Object.keys(metamagic).length}`);
