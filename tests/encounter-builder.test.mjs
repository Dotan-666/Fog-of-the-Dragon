/**
 * Encounter difficulty on the campaign Encounters page (JS/Campaign/pages/encounter-builder.js, FogEncounterBudget):
 * one rule set per campaign edition, never a mix. 2024: SRD 5.2.1 XP budgets, no group multiplier, Low / Moderate / High.
 * 2014: DMG thresholds, the group multiplier, Easy / Medium / Hard / Deadly.
 * Run with: node --test "tests/*.test.mjs"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './helpers/sandbox.mjs';

const window = {};
const ctx = vm.createContext({ window, console, Math, JSON });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'JS/fog-editions.js'), 'utf8'), ctx, { filename: 'fog-editions.js' });
vm.runInContext(fs.readFileSync(path.join(ROOT, 'JS/Campaign/pages/encounter-builder.js'), 'utf8'), ctx, { filename: 'encounter-builder.js' });
const E = window.FogEncounterBudget;

// The XP comes from the real SRD 5.2.1 stat blocks, not typed in here.
const SRD = JSON.parse(fs.readFileSync(path.join(ROOT, 'Assets/Data/srd-5.2.1-monsters.json'), 'utf8')).monsters;
const xp = (name) => SRD.find((m) => m.name === name).xp;
const party = [{ xp: xp('Bandit'), count: 4 }, { xp: xp('Tough'), count: 2 }, { xp: xp('Scout'), count: 1 }];

test('2024 campaign: 4 Bandits + 2 Toughs + 1 Scout for four level 2 characters is 400 XP and Low (no multiplier)', () => {
  const r = E.evaluate({ edition: '5e-2024', level: 2, size: 4, monsters: party });
  assert.equal(r.rules, '2024');
  assert.equal(r.raw, 400);
  assert.equal(r.adjusted, 400, 'no group multiplier in the 2024 rules');
  assert.equal(r.multiplier, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(r.budgets.map((b) => [b.label, b.xp]))), [['Low', 400], ['Moderate', 600], ['High', 800]]);
  assert.equal(r.tier.label, 'Low');
  assert.equal(r.adventureDifficulty, 'Low', 'Save to Adventure keeps the same label');
});

test('2024 campaign: labels follow the budgets, and above the High budget it says so', () => {
  const at = (n) => E.evaluate({ edition: '5e-2024', level: 2, size: 4, monsters: [{ xp: 100, count: n }] });
  assert.equal(at(5).tier.label, 'Moderate'); // 500
  assert.equal(at(8).tier.label, 'High'); // 800
  assert.equal(at(9).tier.label, 'Above High'); // 900
  assert.equal(at(9).adventureDifficulty, 'High');
  assert.equal(E.evaluate({ edition: '5e-2024', level: 2, size: 4, monsters: [] }).tier, null);
  assert.equal(E.evaluate({ edition: undefined, level: 2, size: 4, monsters: party }).rules, '2024', 'a campaign without an edition uses the 2024 rules');
});

test('2014 campaign: the same group uses the DMG thresholds and the ×2.5 multiplier for 7 monsters (Deadly)', () => {
  const r = E.evaluate({ edition: '5e-2014', level: 2, size: 4, monsters: party });
  assert.equal(r.rules, '2014');
  assert.equal(r.raw, 400);
  assert.equal(r.multiplier, 2.5);
  assert.equal(r.adjusted, 1000);
  assert.deepEqual(JSON.parse(JSON.stringify(r.budgets.map((b) => [b.label, b.xp]))), [['Easy', 200], ['Medium', 400], ['Hard', 600], ['Deadly', 800]]);
  assert.equal(r.tier.label, 'Deadly');
  assert.equal(r.adventureDifficulty, 'High');
});

test('2014 multiplier: one step higher for fewer than 3 characters, one step lower for 6 or more', () => {
  assert.equal(E.multiplier2014(1, 4), 1);
  assert.equal(E.multiplier2014(2, 4), 1.5);
  assert.equal(E.multiplier2014(4, 4), 2);
  assert.equal(E.multiplier2014(15, 4), 4);
  assert.equal(E.multiplier2014(1, 2), 1.5);
  assert.equal(E.multiplier2014(1, 6), 0.5);
  assert.equal(E.multiplier2014(15, 2), 5);
  const trivial = E.evaluate({ edition: '2014', level: 5, size: 4, monsters: [{ xp: 50, count: 1 }] });
  assert.equal(trivial.tier.label, 'Trivial');
});
