/**
 * The character engine with the 2014 rules (SRD 5.1): complete, valid characters for every class at levels 1–20 through
 * the same options / validation / derivation code as 2024, and the rules that differ in 2014.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, autoBuild as build, ENGINE_SCRIPTS, J } from './helpers/sandbox.mjs';

// Every character here is a 2014 character (rules.edition '5e-2014'), so the engine checks it with the 2014 rules.
const autoBuild = (w, cls, lvl, o = {}) => build(w, cls, lvl, Object.assign({ edition: '5e-2014' }, o));

const SCRIPTS = ['JS/fog-editions.js'].concat(ENGINE_SCRIPTS, [
  'JS/character-engine/data/srd-5.1-core.js', 'JS/character-engine/data/srd-5.1-spells.js', 'JS/character-engine/data/srd-5.1-engine.js',
]);
function engine2014() {
  const { w } = load(SCRIPTS);
  assert.ok(w.FogEditions.use('5e-2014'), '2014 rules registered');
  return w;
}
const HUMAN = { backgroundId: 'acolyte', speciesId: 'human', speciesOptions: {} };
const CLASSES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];

test('2014 engine: the active rules are the 2014 rules, and switching back gives the 2024 rules', () => {
  const w = engine2014();
  assert.equal(w.FogRulesApi.edition(), '5e-2014');
  assert.equal(w.FogRulesApi.listSpecies().length, 9);
  assert.equal(w.FogRulesApi.listBackgrounds().length, 1);
  w.FogEditions.use('5e-2024');
  assert.equal(w.FogRulesApi.edition(), '5e-2024');
});

test('2014 engine: every class builds a complete, valid character at levels 1, 3, 5, 11 and 20', () => {
  const w = engine2014();
  for (const cls of CLASSES) {
    for (const lvl of [1, 3, 5, 11, 20]) {
      const { doc, errors } = autoBuild(w, cls, lvl, HUMAN);
      assert.deepEqual(J(errors), [], cls + ' ' + lvl + ': ' + JSON.stringify(J(errors)).slice(0, 300));
      const d = w.FogDeriveCharacter(doc);
      assert.ok(d.combat.hpMax > 0, cls + ' ' + lvl + ' has hit points');
    }
  }
});

test('2014 engine: racial ability increases (Human +1 to all, Hill Dwarf, Half-Elf choices); no background increase', () => {
  const w = engine2014();
  const O = w.FogCharacterOptions;
  const human = autoBuild(w, 'fighter', 1, HUMAN).doc;
  const s = O.abilityScores(human).scores;
  assert.deepEqual([s.str, s.con, s.dex, s.int, s.wis, s.cha], [16, 15, 14, 13, 11, 9], 'standard array + 1 each');
  const dwarf = autoBuild(w, 'cleric', 4, { backgroundId: 'acolyte', speciesId: 'dwarf', speciesOptions: { lineage: 'hill-dwarf', tool: 'smiths-tools' } });
  assert.deepEqual(J(dwarf.errors), []);
  const ds = O.abilityScores(dwarf.doc).scores;
  assert.equal(ds.wis, 15 + 1 + 0 + (O.abilityScores(dwarf.doc).breakdown.wis.some((b) => /Ability Score Improvement/.test(b.source)) ? 2 : 0), 'Hill Dwarf +1 Wisdom on top of the ASI');
  assert.ok(O.abilityScores(dwarf.doc).breakdown.con.some((b) => b.source === 'Dwarf' && b.value === 2), 'Dwarf +2 Constitution');
  const dd = w.FogDeriveCharacter(dwarf.doc);
  assert.ok(dd.combat.hpBreakdown.some((t) => /Dwarven Toughness: \+4/.test(t)), 'Dwarven Toughness +1 per level');
  assert.ok(O.weaponProficient(dwarf.doc, w.FogRulesApi.getWeapon('battleaxe')), 'Dwarven Combat Training');
  assert.ok(O.toolSources(dwarf.doc, null)['smiths-tools'], 'the chosen tool');
  const half = autoBuild(w, 'bard', 1, { backgroundId: 'acolyte', speciesId: 'half-elf', speciesOptions: { asi1: 'dex', asi2: 'con', skill: 'perception', skill2: 'stealth' } });
  assert.deepEqual(J(half.errors), []);
  const hb = O.abilityScores(half.doc).breakdown;
  assert.ok(hb.cha.some((b) => b.value === 2) && hb.dex.some((b) => b.value === 1) && hb.con.some((b) => b.value === 1));
  assert.ok(O.skillSources(half.doc, null).perception && O.skillSources(half.doc, null).stealth, 'Skill Versatility');
  const bad = autoBuild(w, 'bard', 1, { backgroundId: 'acolyte', speciesId: 'half-elf', speciesOptions: { asi1: 'dex', asi2: 'dex', skill: 'perception', skill2: 'stealth' } });
  assert.ok(bad.errors.some((e) => e.field === 'speciesOptions.asi2'), 'two different abilities');
});

test('2014 engine: Fighting Style is a class feature limited to the class; Grappler needs Strength 13', () => {
  const w = engine2014();
  const O = w.FogCharacterOptions;
  const pal = autoBuild(w, 'paladin', 2, HUMAN).doc;
  const slot = O.featSlots(pal).find((x) => x.key === 'class-fightingStyle');
  assert.ok(slot, 'Paladin chooses a Fighting Style at level 2');
  assert.deepEqual(J(O.allowedFeats(pal, slot).map((f) => f.id).sort()), ['defense', 'dueling', 'great-weapon-fighting', 'protection'], 'no Archery for a Paladin');
  const ftr = autoBuild(w, 'fighter', 1, HUMAN).doc;
  assert.equal(O.allowedFeats(ftr, O.featSlots(ftr).find((x) => x.key === 'class-fightingStyle')).length, 6);
  const weak = autoBuild(w, 'wizard', 4, HUMAN).doc;
  Object.assign(weak.choices.abilityScoresBase, { str: 8, cha: 12 }); // Strength 9 after the Human +1
  const asi = O.featSlots(weak).find((x) => x.key === 'level-4');
  assert.ok(O.blockedFeats(weak, asi).some((b) => b.feat.id === 'grappler' && /Strength 13/.test(b.reason)));
});

test('2014 engine: spellcasting — prepared = modifier + level, known casters use the table, Life Domain and pact slots', () => {
  const w = engine2014();
  const O = w.FogCharacterOptions;
  const wiz = autoBuild(w, 'wizard', 5, HUMAN).doc;
  const so = O.spellOptions(wiz);
  const intMod = Math.floor((O.abilityScores(wiz).scores.int - 10) / 2);
  assert.equal(so.prepared.count, intMod + 5, 'Wizard prepares Int modifier + level');
  assert.equal(so.spellbook.count, 6 + 2 * 4);
  const pal = autoBuild(w, 'paladin', 5, HUMAN).doc;
  assert.equal(O.spellOptions(pal).prepared.count, Math.floor((O.abilityScores(pal).scores.cha - 10) / 2) + 2, 'Paladin: Cha modifier + half level');
  assert.equal(O.spellOptions(autoBuild(w, 'bard', 3, HUMAN).doc).prepared.count, 6, 'Bard knows 6 spells at level 3');
  assert.equal(O.spellOptions(autoBuild(w, 'sorcerer', 1, HUMAN).doc).prepared.count, 2);
  const cle = autoBuild(w, 'cleric', 1, HUMAN).doc;
  assert.ok(O.alwaysPrepared(cle).includes('bless') && O.alwaysPrepared(cle).includes('cure-wounds'), 'Life Domain spells from level 1');
  assert.equal(cle.choices.subclassId, 'life', 'Clerics choose their domain at level 1');
  const wl = autoBuild(w, 'warlock', 5, HUMAN).doc;
  assert.deepEqual(J(O.spellOptions(wl).pact), { count: 2, level: 3 });
  assert.equal(O.spellOptions(wl).prepared.count, 6);
});

test('2014 engine: class choices at their 2014 levels (Rogue Expertise, Sorcerer Metamagic, Warlock invocations and Pact Boon)', () => {
  const w = engine2014();
  const O = w.FogCharacterOptions;
  const ids = (doc) => O.classChoices(doc).map((c) => c.id);
  assert.ok(ids(autoBuild(w, 'rogue', 1, HUMAN).doc).includes('expertise1'));
  const s3 = autoBuild(w, 'sorcerer', 3, HUMAN).doc;
  assert.equal(O.choiceOptions(s3, O.classChoices(s3).find((c) => c.id === 'metamagic')).count, 2);
  assert.ok(!ids(autoBuild(w, 'warlock', 1, HUMAN).doc).includes('invocations'), 'no invocations at Warlock 1 in 2014');
  const wl = autoBuild(w, 'warlock', 5, HUMAN).doc;
  assert.equal(O.invocationOptions(wl).count, 3);
  assert.ok(wl.choices.classOptions.pactBoon, 'Pact Boon chosen at level 3');
  const agon = w.FogRulesApi.getInvocation('agonizing-blast');
  const noBlast = J(wl);
  noBlast.choices.spells.cantrips = noBlast.choices.spells.cantrips.filter((x) => x !== 'eldritch-blast');
  assert.match(O.invocationBlockReason(noBlast, agon, 0) || '', /eldritch blast/i, 'Agonizing Blast needs the eldritch blast cantrip');
});

test('2014 engine: 2014 Tiefling gets Infernal Legacy spells with Charisma', () => {
  const w = engine2014();
  const t = autoBuild(w, 'warlock', 5, { backgroundId: 'acolyte', speciesId: 'tiefling', speciesOptions: {} });
  assert.deepEqual(J(t.errors), []);
  const d = w.FogDeriveCharacter(t.doc);
  const ids = d.otherSpells.map((x) => x.spellId);
  assert.ok(ids.includes('thaumaturgy') && ids.includes('hellish-rebuke') && ids.includes('darkness'));
  assert.ok(d.otherSpells.every((x) => x.ability === 'cha'));
});

test('2014 engine: on a page with both editions each character is computed with its own rules', () => {
  const w = engine2014();
  const c14 = autoBuild(w, 'fighter', 3, HUMAN).doc;
  w.FogEditions.use('5e-2024');
  const c24 = build(w, 'fighter', 3).doc; // a 2024 character (background increases, Weapon Mastery)
  assert.equal(w.FogValidateCharacter.validateComplete(c24).length, 0);
  assert.equal(w.FogValidateCharacter.validateComplete(c14).length, 0, 'the 2014 character still validates while 2024 is active');
  const d14 = w.FogDeriveCharacter(c14);
  assert.ok(d14.features.some((f) => /Fighting Style/.test(f.name)) || d14.features.length > 0);
  assert.equal(w.FogRulesApi.edition(), '5e-2024', 'the page\'s active rules are restored afterwards');
  w.FogEditions.use('5e-2014');
  assert.equal(w.FogValidateCharacter.validateComplete(c24).length, 0, 'and the 2024 character validates while 2014 is active');
});

test('2014 engine: conditions for combat (same glossary shape as 2024) and the names of options outside the free rules', () => {
  const { w } = load(SCRIPTS.concat(['JS/character-engine/data/srd-5.1-beyond.js']));
  w.FogEditions.use('5e-2014');
  const conds = Object.values(w.FogRules.glossary).filter((e) => e.tag === 'Condition');
  assert.equal(conds.length, 15);
  assert.equal(conds.find((c) => c.name === 'Exhaustion').levels.length, 6);
  const b = w.FogRules.beyondSrd;
  assert.ok(b && b.subclasses.fighter.includes('Battle Master') && b.backgrounds.includes('Criminal') && b.feats.includes('Lucky'));
  assert.match(b.note, /Player's Handbook \(2014\)/);
  assert.ok(b.sources.every((s) => /^https:\/\/(www\.dndbeyond\.com|dnd\.wizards\.com)\//.test(s.url)), 'official sources only');
  assert.ok(!JSON.stringify(b).match(/description|text:/i), 'names only, no rules text');
});

test('2014 engine: racial weapon training on the sheet, Life Domain heavy armor, High Elf wizard cantrip', () => {
  const w = engine2014();
  const O = w.FogCharacterOptions;
  const dwarf = autoBuild(w, 'wizard', 1, { backgroundId: 'acolyte', speciesId: 'dwarf', speciesOptions: { lineage: 'hill-dwarf', tool: 'smiths-tools' } });
  assert.deepEqual(J(dwarf.errors), []);
  const weapons = w.FogDeriveCharacter(dwarf.doc).proficiencies.weapons.join(' | ');
  assert.match(weapons, /Battleaxe/, 'Dwarven Combat Training is listed: ' + weapons);
  const c1 = autoBuild(w, 'cleric', 1, HUMAN).doc;
  assert.equal(!!O.armorTraining(c1).heavy, true, 'Life Domain (level 1): heavy armor');
  assert.ok(w.FogDeriveCharacter(c1).proficiencies.armor.includes('Heavy armor'));
  const ch = w.FogRulesApi.getSpecies('elf').choices.find((x) => x.id === 'cantrip');
  assert.ok(ch && ch.options.some((o) => o.id === 'fire-bolt'), 'High Elf picks a wizard cantrip');
  const missing = autoBuild(w, 'fighter', 1, { backgroundId: 'acolyte', speciesId: 'elf', speciesOptions: { lineage: 'high-elf' } });
  assert.ok(J(missing.errors).some((e) => /cantrip/i.test(e.message)), 'the cantrip is required');
  const elf = autoBuild(w, 'fighter', 1, { backgroundId: 'acolyte', speciesId: 'elf', speciesOptions: { lineage: 'high-elf', cantrip: 'fire-bolt' } });
  assert.deepEqual(J(elf.errors).filter((e) => /cantrip/i.test(e.message)), []);
  const fb = w.FogDeriveCharacter(elf.doc).otherSpells.find((s) => s.spellId === 'fire-bolt');
  assert.ok(fb && fb.ability === 'int' && /High Elf/.test(fb.source), 'Fire Bolt with Intelligence from High Elf');
});

test('2014 engine: Magical Secrets, Additional Magical Secrets, the Fiend expanded spells, Guardian of Faith', () => {
  const w = engine2014();
  const O = w.FogCharacterOptions;
  const bard9 = autoBuild(w, 'bard', 9, HUMAN).doc;
  const bard10 = autoBuild(w, 'bard', 10, HUMAN);
  assert.deepEqual(J(bard10.errors), []);
  const ms = O.classChoices(bard10.doc).find((ch) => ch.id === 'magicalSecrets10');
  assert.ok(ms && ms.type === 'spells' && ms.count === 2, 'Magical Secrets at level 10');
  assert.ok(O.choiceOptions(bard10.doc, ms).from.includes('fireball'), 'from any class (Fireball is a wizard spell)');
  assert.equal(O.spellOptions(bard10.doc).prepared.count, 14 - 2, 'the two secrets are part of the 14 Spells Known');
  assert.ok(O.classChoices(bard9).some((ch) => ch.id === 'additionalMagicalSecrets'), 'College of Lore: Additional Magical Secrets at 6');
  assert.ok(!O.classChoices(bard9).some((ch) => ch.id === 'magicalSecrets10'));
  const wl = autoBuild(w, 'warlock', 5, HUMAN).doc;
  const from = O.spellOptions(wl).prepared.from;
  assert.ok(from.includes('burning-hands') && from.includes('fireball'), 'the Fiend adds Burning Hands and Fireball to the choices');
  assert.ok(!O.spellOptions(wl).alwaysPrepared.includes('fireball'), 'expanded, not always prepared');
  const cl = autoBuild(w, 'cleric', 7, HUMAN).doc;
  assert.ok(O.alwaysPrepared(cl).includes('guardian-of-faith') && O.alwaysPrepared(cl).includes('death-ward'));
});

test('Dragonborn Breath Weapon on the sheet: 2014 (2d6 → 5d6, line or cone, Dex or Con) and 2024 (1d10 → 4d10)', () => {
  const w = engine2014();
  const red6 = autoBuild(w, 'fighter', 6, { backgroundId: 'acolyte', speciesId: 'dragonborn', speciesOptions: { ancestry: 'red' } });
  assert.deepEqual(J(red6.errors), []);
  const b = w.FogDeriveCharacter(red6.doc).breathWeapon;
  const con = w.FogCharacterOptions.abilityScores(red6.doc).scores.con;
  assert.deepEqual([b.dice, b.damageType, b.ability, b.area, b.dc], ['3d6', 'Fire', 'dex', '15 ft. cone', 8 + Math.floor((con - 10) / 2) + 3]);
  const silver = w.FogDeriveCharacter(autoBuild(w, 'fighter', 1, { backgroundId: 'acolyte', speciesId: 'dragonborn', speciesOptions: { ancestry: 'silver' } }).doc).breathWeapon;
  assert.deepEqual([silver.dice, silver.ability, silver.area], ['2d6', 'con', '15 ft. cone']);
  const blue = w.FogDeriveCharacter(autoBuild(w, 'fighter', 16, { backgroundId: 'acolyte', speciesId: 'dragonborn', speciesOptions: { ancestry: 'blue' } }).doc).breathWeapon;
  assert.deepEqual([blue.dice, blue.area], ['5d6', '5 by 30 ft. line']);
  w.FogEditions.use('5e-2024');
  const d24 = build(w, 'fighter', 5, { speciesId: 'dragonborn', speciesOptions: { ancestry: 'gold' } });
  assert.deepEqual(J(d24.errors), []);
  const b24 = w.FogDeriveCharacter(d24.doc).breathWeapon;
  assert.deepEqual([b24.dice, b24.damageType, b24.ability], ['2d10', 'Fire', 'dex']);
});

test('Guided Tips follow the edition: 2014 wording for races, backgrounds and feats; 2024 unchanged', () => {
  const w = engine2014();
  const T = w.FogGuidedTips;
  assert.equal(T.get('species').title, 'Race');
  assert.match(T.get('background').summary, /doesn't change ability scores or give a feat/);
  assert.equal(T.get('backgroundIncrease').rule, null, 'no 2024 quote for a rule 2014 does not have');
  assert.match(T.get('class:fighter').rule.source, /^5e 2014/);
  w.FogEditions.use('5e-2024');
  assert.equal(T.get('species').title, 'Species');
  assert.match(T.get('class:fighter').rule.source, /^5e 2024/);
});
