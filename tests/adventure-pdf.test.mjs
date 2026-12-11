/**
 * Adventure PDF export (JS/Dashboard/adventures/adventure-pdf.js): what each copy contains, and the PDF itself.
 * The PDF tests need jsPDF:  npm install --no-save jspdf@2.5.2   (or set JSPDF_MODULE to a jsPDF dist/jspdf.node.js file)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let jsPDF = null;
try { ({ jsPDF } = require(process.env.JSPDF_MODULE || 'jspdf')); } catch { /* the PDF tests are skipped */ }
const skip = jsPDF ? false : 'jsPDF not installed (npm install --no-save jspdf@2.5.2)';

const ctx = vm.createContext({ console });
ctx.window = ctx;
for (const f of ['JS/Dashboard/adventures/adventure-model.js', 'JS/Dashboard/adventures/adventure-pdf.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const M = ctx.FogAdventureModel;
const P = ctx.FogAdventurePdf;
const plain = (x) => JSON.parse(JSON.stringify(x));

function sample() {
  const a = M.normalize({ id: 'adv-1', title: 'The Sunken Bell', description: 'A drowned village’s secret.', theme: 'A cursed bell', notes: 'The mayor is the villain.', content: { chapters: [], assets: [] } });
  const ch1 = M.newChapter('Act I: Brinemoor'); ch1.summary = 'Arrive in the mist.'; ch1.dmNotes = 'Keep the pace slow.';
  const s1 = M.newSection('scene', 'Arrival'); s1.playerText = 'Fog rolls over the water.'; s1.dmNotes = 'The bell rings hourly.';
  const s2 = M.newSection('note', 'Prep'); s2.dmNotes = 'Print the map.';
  const s3 = M.newSection('npc', 'Mayor Odile'); s3.playerText = 'A nervous smile.'; s3.dmNotes = 'She made a deal with the hag.';
  ch1.sections.push(s1, s2, s3);
  const ch2 = M.newChapter('Act II: The Tower'); const s4 = M.newSection('encounter', 'Drowned ones'); s4.playerText = 'Shapes rise.'; s4.dmNotes = '4 zombies.'; ch2.sections.push(s4);
  a.content.chapters.push(ch1, ch2);
  a.content.assets = [
    M.newAsset('npc', 'Odile', { summary: 'Silver hair.', dmNotes: 'Lies.', link: { chapterId: ch1.id, sectionId: s3.id }, playerVisible: false }),
    M.newAsset('handout', 'The letter', { summary: 'Meet me at midnight.', link: { chapterId: ch1.id, sectionId: s3.id }, playerVisible: true }),
    M.newAsset('item', 'Bell clapper', { summary: 'Warm bronze.', playerVisible: true }),
    M.newAsset('spell', 'Hidden hex', { summary: 'Not in the book.', playerVisible: true, printable: false }),
  ];
  return M.normalize(a);
}

test('DM copy: everything, with secrets, stats and DM-only sections; the book settings decide appendix and handouts', () => {
  const ol = plain(P.outline(sample(), { view: 'dm' }));
  assert.equal(ol.view, 'dm');
  assert.equal(ol.chapters.length, 2);
  assert.deepEqual(ol.chapters[0].sections.map((s) => s.title), ['Arrival', 'Prep', 'Mayor Odile']);
  assert.equal(ol.chapters[0].secret, 'Keep the pace slow.');
  assert.equal(ol.chapters[0].sections[2].secret, 'She made a deal with the hag.');
  assert.equal(ol.notes, 'The mayor is the villain.');
  assert.deepEqual(ol.chapters[0].sections[2].assets.map((x) => [x.title, x.tag]), [['Odile', 'DM only'], ['The letter', '']]);
  assert.deepEqual(ol.appendix.map((x) => x.title), ['Bell clapper'], 'unplaced assets go to the appendix; "not in the book" is left out');
  assert.deepEqual(ol.handouts.map((x) => x.title), ['The letter']);
  assert.deepEqual(ol.contents.map((c) => c.title), ['Act I: Brinemoor', 'Act II: The Tower']);
});

test('Player copy: only what players may see; no secrets, no DM-only sections or assets', () => {
  const ol = plain(P.outline(sample(), { view: 'players' }));
  const all = JSON.stringify(ol);
  for (const secret of ['The bell rings hourly', 'Print the map', 'deal with the hag', 'Keep the pace slow', 'The mayor is the villain', 'Lies.', '4 zombies']) assert.ok(!all.includes(secret), 'leaked: ' + secret);
  assert.deepEqual(ol.chapters[0].sections.map((s) => s.title), ['Arrival', 'Mayor Odile'], 'the DM note section is left out');
  assert.equal(ol.chapters[0].hidden, 1);
  assert.deepEqual(ol.chapters[0].sections[1].assets.map((x) => x.title), ['The letter'], 'the DM-only NPC asset is left out');
  assert.ok(ol.chapters[0].sections.every((s) => !s.stats.length));
});

test('One chapter only; no pictures; book settings off', () => {
  const a = sample();
  a.content.book = { pageSize: 'a4', appendix: false, includeHandouts: false };
  const ol = plain(P.outline(a, { view: 'dm', chapter: 1, pictures: false }));
  assert.deepEqual(ol.chapters.map((c) => c.title), ['Act II: The Tower']);
  assert.deepEqual(ol.contents, []);
  assert.equal(ol.appendix.length, 0);
  assert.equal(ol.handouts.length, 0);
  assert.equal(ol.paper, 'a4');
  const full = plain(P.outline(a, { view: 'dm' }));
  assert.equal(full.appendix.length + full.handouts.length, 0, 'appendix and handout pages follow the book settings');
});

test('file names say which copy and which chapter', () => {
  const a = sample();
  assert.equal(P.fileNameFor(a, { view: 'dm' }), 'the-sunken-bell-dm.pdf');
  assert.equal(P.fileNameFor(a, { view: 'players', chapter: 0 }), 'the-sunken-bell-players-chapter-1.pdf');
  assert.equal(P.clean('It’s “here” – now…'), 'It\'s "here" - now...');
});

test('the PDF has the title, chapters, contents with page numbers and the right secrets', { skip }, () => {
  const a = sample();
  const dm = P.build(P.outline(a, { view: 'dm' }), jsPDF, { compress: false });
  const out = dm.output();
  assert.match(out, /^%PDF-1\.3/);
  for (const s of ['The Sunken Bell', 'Act I: Brinemoor', 'Act II: The Tower', 'Fog rolls over the water.', 'She made a deal with the hag.', 'DM copy - contains secrets', 'A drowned village\'s secret.']) {
    assert.ok(out.includes(s), 'missing ' + s);
  }
  assert.ok(dm.internal.getNumberOfPages() >= 4, 'title page, two chapters, appendix and a handout page');
  const pl = P.build(P.outline(a, { view: 'players' }), jsPDF, { compress: false }).output();
  assert.ok(pl.includes('Player copy') && pl.includes('Fog rolls over the water.'));
  for (const secret of ['She made a deal with the hag.', 'The bell rings hourly', 'Print the map']) assert.ok(!pl.includes(secret), 'player copy leaked ' + secret);
  const a4 = P.build(P.outline(a, { view: 'dm' }), jsPDF, { paper: 'a4', compress: false });
  assert.equal(Math.round(a4.internal.pageSize.getWidth()), 210);
});

test('the editor, the reader and the Campaign reading mode offer Export PDF; the reader reads in one column', () => {
  const code = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  assert.match(code('Pages/Dashboard/adventure-editor.html'), /id="adv-pdf"/);
  assert.match(code('Pages/Dashboard/adventure-reader.html'), /data-rd-act="pdf"/);
  assert.match(code('Pages/Dashboard/adventure-reader.html'), /class="rd-chapbar"/);
  const routes = code('JS/Dashboard/routes-config.js');
  assert.equal((routes.match(/adventure-pdf\.js/g) || []).length, 2, 'editor and reader routes load it');
  assert.match(code('JS/Campaign/campaign-routes.js'), /adventure-pdf\.js', 'Dashboard\/adventures\/adventure-reader\.js'/);
  assert.doesNotMatch(code('Styles/Dashboard/adventure-reader.css'), /column-count/);
  const pdf = code('JS/Dashboard/adventures/adventure-pdf.js');
  assert.match(pdf, /JSPDF_SRI = 'sha384-/, 'jsPDF is pinned with Subresource Integrity');
  assert.match(pdf, /jspdf@2\.5\.2/, 'the same version as the character sheet PDF');
});
