/**
 * Rules editions (JS/fog-editions.js): names, wording, SRD attribution per edition, the character/campaign edition
 * rules the pages rely on, and the rules-data registry that lets 2014 data sit next to the 2024 data.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, load } from './helpers/sandbox.mjs';

function editions(extra = {}) {
  const w = Object.assign({ console }, extra);
  w.window = w;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'JS/fog-editions.js'), 'utf8'), vm.createContext(w));
  return w;
}

test('editions: normalizing any spelling, labels and wording', () => {
  const E = editions().FogEditions;
  assert.equal(E.normalize('5e-2014'), '5e-2014');
  assert.equal(E.normalize('D&D 5E (2014 rules)'), '5e-2014');
  assert.equal(E.normalize('srd-5.1'), '5e-2014');
  assert.equal(E.normalize('D&D 5E (2024 rules)'), '5e-2024');
  assert.equal(E.normalize(undefined), '5e-2024', 'unknown or missing is the 2024 rules');
  assert.equal(E.label('5e-2014'), 'D&D 5e (2014 rules)');
  assert.equal(E.term('5e-2024', 'species'), 'Species');
  assert.equal(E.term('5e-2014', 'species'), 'Race');
  assert.equal(E.term('5e-2014', 'subspecies'), 'Subrace');
  assert.deepEqual(Array.from(E.list(), (e) => e.id), ['5e-2024', '5e-2014']);
});

test('editions: each edition carries its own SRD attribution (CC BY 4.0)', () => {
  const E = editions().FogEditions;
  assert.match(E.attribution('5e-2024'), /System Reference Document 5\.2\.1.*Creative Commons Attribution 4\.0/);
  assert.match(E.attribution('5e-2014'), /System Reference Document 5\.1.*Creative Commons Attribution 4\.0/);
});

test('editions: a character without an edition is 2024; 2014 can be chosen', () => {
  const E = editions().FogEditions;
  assert.equal(E.ofCharacter({ rules: { edition: '5e-2014' } }), '5e-2014');
  assert.equal(E.ofCharacter({ choices: {} }), '5e-2024');
  assert.equal(E.ofCharacter(null), '5e-2024');
  assert.equal(E.isAvailable('5e-2024'), true);
  assert.equal(E.isAvailable('5e-2014'), true, 'the 2014 character builder exists');
});

test('editions: registry — the loaded 2024 data registers itself; another edition can be swapped in and back', () => {
  const { w } = load(['JS/character-engine/data/srd-5.2.1-core.js']);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'JS/fog-editions.js'), 'utf8'), vm.createContext(w));
  const E = w.FogEditions;
  const r2024 = w.FogRules;
  assert.equal(E.active(), '5e-2024');
  assert.equal(E.rulesFor('5e-2024'), r2024, 'the 2024 data files are found as 5e-2024');
  assert.equal(E.use('5e-2014'), false, 'no 2014 data loaded yet: nothing changes');
  assert.equal(w.FogRules, r2024);
  const fake2014 = { meta: { id: 'srd-5.1', edition: 'D&D 5E (2014 rules)' } };
  E.register('5e-2014', fake2014);
  assert.equal(E.use('5e-2014'), true);
  assert.equal(w.FogRules, fake2014);
  assert.equal(E.active(), '5e-2014');
  assert.equal(E.use('5e-2024'), true);
  assert.equal(w.FogRules, r2024);
});
