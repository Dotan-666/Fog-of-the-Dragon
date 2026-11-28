/**
 * Homebrew races, classes and backgrounds as character options (JS/character-engine/homebrew-rules.js), in the 2024 and
 * the 2014 rules: complete, valid characters through the same options / validation / derivation code, and a character
 * that keeps working from its own copy of the homebrew when the library isn't loaded (a campaign, the DM's screen).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, autoBuild, ENGINE_SCRIPTS, J } from './helpers/sandbox.mjs';

const SCRIPTS = ['JS/fog-editions.js'].concat(ENGINE_SCRIPTS, [
  'JS/character-engine/data/srd-5.1-core.js', 'JS/character-engine/data/srd-5.1-spells.js', 'JS/character-engine/data/srd-5.1-engine.js',
]);
function engine() {
  const { w } = load(SCRIPTS);
  w.FogEditions.use('5e-2024');
  return w;
}

const RACE = {
  id: 'r1', kind: 'race', name: 'Mistborn', version: 1, data: {
    schema: 1, description: 'Children of the fog.', baseRace: 'Custom', size: 'Small or Medium', speed: 35, darkvision: 60,
    abilityIncreases: '+2 Dexterity, +1 Wisdom', languages: ['Common', 'Sylvan'],
    traits: [{ id: 't1', name: 'Fog Step', text: 'Once per Long Rest you can teleport 30 feet into fog.' }],
  },
};
const CLASS = {
  id: 'c1', kind: 'class', name: 'Mistweaver', version: 3, data: {
    schema: 1, description: 'Casters of the fog.', baseClass: 'Custom', hitDie: 8, savingThrows: ['int', 'wis'], skillChoices: 2,
    skillList: ['arcana', 'insight', 'nature', 'perception'], proficiencies: 'Light armor, simple weapons, longswords, herbalism kit',
    equipment: 'A quarterstaff, a component pouch and an explorer\'s pack', subclassLevel: 3, subclassName: 'Fog Circle',
    castingAbility: 'int', castingType: 'prepared',
    features: [{ id: 'f1', level: 1, name: 'Mist Sight', text: 'You see through fog.' }, { id: 'f2', level: 2, name: 'Veil', text: 'A cloak of mist.' }],
  },
};
const BG = {
  id: 'b1', kind: 'background', name: 'Lamplighter', version: 1, data: {
    schema: 1, description: 'You kept the lanterns lit.', skills: ['perception', 'religion'], tool: "Tinker's Tools", languages: 1,
    abilities: ['dex', 'wis', 'cha'], feat: 'alert', equipment: 'A lantern, a tinderbox and a pole', gold: 10,
    featureName: 'Road Warden', featureText: 'Travellers on the Lantern Road give you shelter.',
  },
};
const LIB = [RACE, CLASS, BG, { id: 'm1', kind: 'monster', name: 'Not a rules option', data: { schema: 1 } }];

test('homebrew rules (2024): a homebrew race, class and background build a complete, valid character at levels 1, 3 and 5', () => {
  const w = engine();
  w.FogHomebrewRules.setLibrary(LIB);
  const A = w.FogRulesApi;
  assert.ok(A.getSpecies('hb-r1') && A.getClass('hb-c1') && A.getBackground('hb-b1'), 'offered as options');
  assert.ok(A.listClasses().some((c) => c.id === 'hb-c1') && A.listBackgrounds().some((b) => b.id === 'hb-b1') && A.listSpecies().some((sp) => sp.id === 'hb-r1'), 'listed in the creator');
  assert.equal(A.getSpecies('hb-r1').abilityBonuses, undefined, '2024: no racial ability increases');
  assert.deepEqual(J(A.getBackground('hb-b1').abilities), ['dex', 'wis', 'cha']);
  for (const lvl of [1, 3, 5]) {
    const { doc, errors } = autoBuild(w, 'hb-c1', lvl, { backgroundId: 'hb-b1', speciesId: 'hb-r1', speciesOptions: { size: 'Small' } });
    assert.deepEqual(J(errors), [], 'level ' + lvl + ': ' + JSON.stringify(J(errors)).slice(0, 300));
    const d = w.FogDeriveCharacter(doc);
    assert.equal(d.combat.speed, 35);
    assert.equal(d.combat.darkvision, 60);
    assert.ok(d.combat.hpMax >= 8, 'hit points from the d8');
    assert.ok(d.features.some((f) => f.name === 'Mist Sight') && d.features.some((f) => f.name === 'Fog Step'), 'class and race features on the sheet');
    assert.ok(d.proficiencies.armor.includes('Light armor'));
    if (lvl >= 3) assert.equal(doc.choices.subclassId, 'hb-c1-sub');
    assert.ok(d.spellcasting && d.spellcasting.ability === 'int', 'Intelligence spellcasting from the Wizard table');
  }
});

test('homebrew rules (2014): racial increases and languages, background feature and languages, no background increase', () => {
  const w = engine();
  w.FogHomebrewRules.setLibrary(LIB);
  w.FogEditions.use('5e-2014');
  w.FogHomebrewRules.ensure(null);
  const A = w.FogRulesApi;
  const sp = A.getSpecies('hb-r1');
  assert.deepEqual(J(sp.abilityBonuses), { dex: 2, wis: 1 });
  assert.deepEqual(J(sp.languages), ['common', 'sylvan']);
  const bg = A.getBackground('hb-b1');
  assert.deepEqual([J(bg.abilities), bg.feat.id, bg.languageChoices, bg.feature.name], [[], null, 1, 'Road Warden']);
  for (const lvl of [1, 3, 5]) {
    const { doc, errors } = autoBuild(w, 'hb-c1', lvl, { edition: '5e-2014', backgroundId: 'hb-b1', speciesId: 'hb-r1', speciesOptions: { size: 'Medium' } });
    assert.deepEqual(J(errors), [], 'level ' + lvl + ': ' + JSON.stringify(J(errors)).slice(0, 300));
    const O = w.FogCharacterOptions;
    w.FogEditions.withEdition('5e-2014', () => {
      const ab = O.abilityScores(doc);
      assert.ok(ab.breakdown.dex.some((b) => b.source === 'Mistborn' && b.value === 2), 'Mistborn +2 Dexterity');
      assert.ok(O.toolSources(doc, null)['tinkers-tools'], "the background's tool");
    });
    const d = w.FogDeriveCharacter(doc);
    assert.ok(d.features.some((f) => f.name === 'Mist Sight'));
  }
});

test('homebrew rules: increases written as choices, "+1 to all", or left empty', () => {
  const { w } = load(SCRIPTS);
  const P = w.FogHomebrewRules.parseIncreases;
  assert.deepEqual(J(P('+1 to all ability scores')), { bonuses: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }, flexible: 0 });
  assert.deepEqual(J(P('Charisma +2, and two other abilities of your choice +1')), { bonuses: { cha: 2 }, flexible: 1 });
  assert.deepEqual(J(P('Constitution score increases by 2')), { bonuses: { con: 2 }, flexible: 0 });
  assert.deepEqual(J(P('')), { bonuses: {}, flexible: 2 });
});

test('homebrew rules: a character keeps its own copy, so it works where the library is not loaded (a campaign, the DM)', () => {
  const w = engine();
  w.FogHomebrewRules.setLibrary(LIB);
  const { doc } = autoBuild(w, 'hb-c1', 3, { backgroundId: 'hb-b1', speciesId: 'hb-r1', speciesOptions: { size: 'Small' } });
  w.FogHomebrewRules.capture(doc);
  assert.deepEqual(Object.keys(J(doc.rules.homebrew)).sort(), ['background', 'class', 'species']);
  const saved = JSON.parse(JSON.stringify(doc));

  const other = engine(); // another page / another person: no homebrew library at all
  assert.equal(other.FogRulesApi.getClass('hb-c1'), null);
  assert.deepEqual(J(other.FogValidateCharacter.validateComplete(saved)), []);
  const d = other.FogDeriveCharacter(saved);
  assert.equal(d.combat.speed, 35);
  assert.ok(d.features.some((f) => f.name === 'Mist Sight'));

  // A newer version in the library replaces the copy the next time it is captured
  w.FogHomebrewRules.setLibrary([Object.assign({}, CLASS, { version: 4, data: Object.assign({}, CLASS.data, { hitDie: 10 }) }), RACE, BG]);
  w.FogHomebrewRules.capture(doc);
  assert.equal(doc.rules.homebrew.class.data.hitDie, 10);
  doc.choices.classId = 'wizard';
  w.FogHomebrewRules.capture(doc);
  assert.equal(doc.rules.homebrew.class, undefined, 'only the homebrew it uses');
});

test('homebrew rules: a 2024 background needs three abilities; a Pact Magic class follows the Warlock table', () => {
  const w = engine();
  w.FogHomebrewRules.setLibrary([Object.assign({}, BG, { id: 'b2', data: Object.assign({}, BG.data, { abilities: ['dex'] }) }),
    Object.assign({}, CLASS, { id: 'c2', data: Object.assign({}, CLASS.data, { castingType: 'pact', castingAbility: 'cha' }) })]);
  assert.equal(w.FogRulesApi.getBackground('hb-b2'), null, 'not offered with the 2024 rules');
  const pact = w.FogRulesApi.getClass('hb-c2');
  assert.equal(pact.levels[3].pactSlots, 2);
  assert.equal(pact.spellcasting.ability, 'cha');
  w.FogEditions.use('5e-2014');
  w.FogHomebrewRules.ensure(null);
  assert.ok(w.FogRulesApi.getBackground('hb-b2'), '2014 backgrounds have no ability increase, so it can be used');
});
