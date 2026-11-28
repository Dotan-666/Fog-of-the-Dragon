/**
 * Combat with 2014 monsters (Assets/Data/srd-5.1-monsters.json): the 2014 action wording becomes attacks and saves,
 * and damage / condition immunities, resistances and vulnerabilities are read from the 2014 stat block format.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './helpers/sandbox.mjs';

const w = { console };
w.window = w;
const ctx = vm.createContext(w);
['JS/Campaign/combat-actions.js', 'JS/Campaign/combat-auto.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx));
const M = JSON.parse(fs.readFileSync(path.join(ROOT, 'Assets/Data/srd-5.1-monsters.json'), 'utf8')).monsters;
const mon = (id) => M.find((m) => m.id === id);
const J = (x) => JSON.parse(JSON.stringify(x));

test('combat 2014: weapon attacks — bonus, reach and damage dice with types', () => {
  const sc = w.FogCombatActions.fromMonster(mon('goblin')).find((a) => a.name === 'Scimitar');
  assert.equal(sc.type, 'attack');
  assert.equal(sc.bonus, 4);
  assert.deepEqual(J(sc.damage), [{ average: 5, dice: '1d6+2', type: 'Slashing' }]);
  const bite = w.FogCombatActions.fromMonster(mon('adult-red-dragon')).find((a) => a.name === 'Bite');
  assert.deepEqual(J(bite.damage).map((d) => d.type), ['Piercing', 'Fire'], 'extra damage of another type is kept');
});

test('combat 2014: saving throw actions — ability, DC, area, half damage on a success', () => {
  const br = w.FogCombatActions.fromMonster(mon('adult-red-dragon')).find((a) => /^Fire Breath/.test(a.name));
  assert.deepEqual([br.type, br.abilityName, br.dc, br.multi, br.half, br.recharge], ['save', 'Dexterity', 21, true, true, 'Recharge 5–6']);
  assert.deepEqual(J(br.damage), [{ average: 63, dice: '18d6', type: 'Fire' }]);
});

test('combat 2014: defenses from separate damage and condition immunities', () => {
  const d = w.FogCombatAuto.defenses(mon('lich'));
  assert.deepEqual(J(d.immune), ['Poison', 'Bludgeoning', 'Piercing', 'Slashing']);
  assert.deepEqual(J(d.resist), ['Cold', 'Lightning', 'Necrotic']);
  assert.ok(d.condImmune.includes('Paralyzed') && d.condImmune.includes('Charmed'));
});
