/**
 * FOD Originals (JS/Dashboard/marketplace/originals-*.js): the official Marketplace content is real, structured data that
 * survives the Homebrew and Adventure models unchanged, so "Add to my Homebrew" always produces usable entries.
 * Also checks the store catalog migration and the mock store stay in step (one existing, unique photo per product).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { ROOT } from './helpers/sandbox.mjs';

function loadOriginals() {
  const window = { crypto: crypto.webcrypto, console };
  window.window = window;
  const ctx = vm.createContext(window);
  ['JS/Dashboard/homebrew/homebrew-model.js', 'JS/Dashboard/adventures/adventure-model.js',
    'JS/Dashboard/marketplace/originals-compendium.js', 'JS/Dashboard/marketplace/originals-adventures.js']
    .forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
  return window;
}
const TYPES = ['adventure', 'encounter', 'map', 'handout', 'monster', 'npc', 'magic-item', 'spell', 'hazard'];

test('originals: unique ids, every listing complete, varied content', () => {
  const w = loadOriginals();
  const list = w.FogOriginals;
  assert.ok(list.length >= 20, 'at least 20 listings');
  const ids = list.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const o of list) {
    assert.match(o.id, /^fod-[a-z0-9-]{3,50}$/);
    assert.ok(TYPES.includes(o.type), o.id + ' type');
    assert.ok(o.title && o.title.length <= 80, o.id + ' title');
    assert.ok(o.summary && o.summary.length <= 200, o.id + ' summary');
    assert.ok(o.description.split(/\n{2,}/).filter(Boolean).length >= 2, o.id + ' description has paragraphs');
    assert.ok(Array.isArray(o.entries) && o.entries.length >= 1, o.id + ' has content for Homebrew');
    assert.equal(o.adventure != null, o.type === 'adventure', o.id + ' adventure only on adventures');
    if (o.image) assert.ok(fs.existsSync(path.join(ROOT, o.image)), o.id + ' image exists: ' + o.image);
    if (o.type === 'map') assert.ok(o.image && /\.svg$/.test(o.image), o.id + ' a map has its map artwork');
  }
  const types = new Set(list.map((o) => o.type));
  assert.ok(TYPES.every((t) => types.has(t)), 'every content type is represented');
});

test('originals: every Homebrew entry validates and keeps its values through normalize', () => {
  const w = loadOriginals();
  const M = w.FogHomebrewModel;
  for (const o of w.FogOriginals) {
    for (const e of o.entries) {
      assert.ok(M.KINDS[e.kind], o.id + ': kind ' + e.kind);
      const n = M.normalize(e);
      const errs = Array.from(M.validate(n)); // copy out of the vm realm before comparing
      assert.deepEqual(errs, [], o.id + ' / ' + e.name);
      assert.equal(n.name, e.name);
      if (e.kind === 'monster' || (e.kind === 'npc' && e.data.hasStats)) {
        assert.equal(n.data.cr, String(e.data.cr), e.name + ' CR');
        assert.ok(n.data.actions.length >= 1, e.name + ' has actions');
      }
      if (e.kind === 'magic-item') assert.equal(n.data.rarity, e.data.rarity, e.name + ' rarity');
      if (e.kind === 'spell') assert.equal(n.data.level, e.data.level, e.name + ' level');
    }
  }
});

test('originals: the adventure survives the Adventure model and every encounter monster can be found', () => {
  const w = loadOriginals();
  const srd = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'Assets/Data/srd-5.2.1-monsters.json'), 'utf8')).monsters.map((m) => m.name.toLowerCase()));
  for (const o of w.FogOriginals.filter((x) => x.type === 'adventure')) {
    const a = w.FogAdventureModel.normalize(o.adventure);
    const c = o.adventure.content;
    assert.equal(a.content.chapters.length, c.chapters.length, 'chapters kept');
    assert.equal(a.content.encounters.length, c.encounters.length, 'encounters kept');
    assert.equal(a.content.assets.length, c.assets.length, 'assets kept');
    assert.ok(a.content.chapters.length >= 3 && a.content.encounters.length >= 3, 'a complete adventure');
    const own = new Set(o.entries.filter((e) => e.kind === 'monster' || (e.kind === 'npc' && e.data.hasStats)).map((e) => e.name.toLowerCase()));
    for (const enc of a.content.encounters) for (const m of enc.monsters) {
      assert.ok(srd.has(m.name.toLowerCase()) || own.has(m.name.toLowerCase()), enc.name + ': "' + m.name + '" is an SRD monster or comes with the adventure');
    }
  }
});

test('store catalog: migration v3 and the mock store list the same 28 products, each with its own existing photo', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261125120000_store_catalog_v3.sql'), 'utf8');
  const sqlPhotos = [...sql.matchAll(/'(Assets\/Pictures\/store\/[a-z0-9-]+\.(?:jpg|webp))'/g)].map((m) => m[1]);
  assert.equal(sqlPhotos.length, 28);
  assert.equal(new Set(sqlPhotos).size, 28, 'no photo is reused');
  sqlPhotos.forEach((p) => assert.ok(fs.existsSync(path.join(ROOT, p)), p));
  assert.match(sql, /create table public\.marketplace_store_products_backup_20261125 as table public\.marketplace_store_products/, 'old catalog backed up first');
  const mock = fs.readFileSync(path.join(ROOT, 'tests/ui/mock-marketplace.js'), 'utf8');
  const mockPhotos = [...mock.matchAll(/"([a-z0-9-]+\.(?:jpg|webp))"\]/g)].map((m) => 'Assets/Pictures/store/' + m[1]);
  assert.deepEqual(mockPhotos, sqlPhotos, 'the browser harness shows the same catalog');
});
