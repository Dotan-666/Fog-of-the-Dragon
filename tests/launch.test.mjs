/**
 * Launch checks (static): the sitemap and robots.txt, one contact address, no leftover placeholder text on public pages,
 * the Marketplace "coming soon" switch, and the settings page has no Save button. Run with: node --test "tests/*.test.mjs"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers/sandbox.mjs';

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const publicPages = ['index.html', ...fs.readdirSync(path.join(ROOT, 'Pages')).filter((f) => f.endsWith('.html')).map((f) => 'Pages/' + f),
  ...fs.readdirSync(path.join(ROOT, 'Pages/Auth')).map((f) => 'Pages/Auth/' + f), ...fs.readdirSync(path.join(ROOT, 'Pages/Terms&Privacy')).map((f) => 'Pages/Terms&Privacy/' + f),
  'Pages/Dashboard/legal-terms.html', 'Pages/Dashboard/legal-privacy.html'];

test('sitemap.xml: valid, one address per public page that exists, none for the signed-in app or pages that are not open', () => {
  const xml = read('sitemap.xml');
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\s*<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal((xml.match(/<url>/g) || []).length, locs.length);
  assert.equal(new Set(locs).size, locs.length, 'no duplicates');
  for (const l of locs) {
    assert.match(l, /^https:\/\/fogofthedragon\.com\//, l);
    assert.ok(!/&(?!amp;)/.test(l), 'ampersands are escaped: ' + l);
    const rel = decodeURIComponent(l.replace('https://fogofthedragon.com/', '').replace(/&amp;/g, '&')) || 'index.html';
    assert.ok(fs.existsSync(path.join(ROOT, rel)), 'the page exists: ' + rel);
    assert.ok(!/dashboard|campaign\.html|support\.html|creators\.html|reset-password|forgot-password|404/.test(rel), 'not for search engines: ' + rel);
  }
  assert.ok(locs.includes('https://fogofthedragon.com/'), 'the home page');
  for (const needed of ['Pages/about.html', 'Pages/contact.html', 'Pages/library.html', 'Pages/Terms&amp;Privacy/terms.html', 'Pages/Terms&amp;Privacy/privacy.html']) assert.ok(locs.includes('https://fogofthedragon.com/' + needed), needed);
  const robots = read('robots.txt');
  assert.match(robots, /^Sitemap: https:\/\/fogofthedragon\.com\/sitemap\.xml$/m);
  assert.match(robots, /^Disallow: \/Pages\/dashboard\.html$/m);
});

test('one contact address everywhere (contact@fogofthedragon.com), and no placeholder text a visitor could see', () => {
  const all = [...publicPages, 'JS/contact.js', 'JS/fog-footer.js'];
  for (const f of all) {
    const t = read(f);
    assert.ok(!/support(@|&#64;)fogofthedragon/i.test(t), f + ' still has the old support address');
    assert.ok(!/\[INSERT|lorem ipsum/i.test(t), f + ' has placeholder text');
    for (const m of t.matchAll(/([a-z0-9._-]+)(?:@|&#64;)fogofthedragon\.com/gi)) assert.equal(m[1].toLowerCase(), 'contact', f + ': ' + m[0]);
  }
  for (const f of ['Pages/contact.html', 'JS/contact.js', 'index.html', 'JS/fog-footer.js', 'Pages/Terms&Privacy/terms.html', 'Pages/Terms&Privacy/privacy.html', 'Pages/Dashboard/legal-terms.html', 'Pages/Dashboard/legal-privacy.html']) {
    assert.match(read(f), /contact(@|&#64;)fogofthedragon\.com/i, f);
  }
  assert.match(read('Pages/Terms&Privacy/terms.html'), /<a href="mailto:contact@fogofthedragon\.com">/);
  assert.match(read('Pages/Terms&Privacy/privacy.html'), /<a href="mailto:contact@fogofthedragon\.com">/);
  // Visible text never says Lemon Squeezy (a payment processor we do not use) on the public pages
  for (const f of publicPages) assert.ok(!/Lemon ?Squeezy/i.test(read(f)), f);
});

test('the Marketplace and the Store are "coming soon" unless FOG_MARKETPLACE is on', () => {
  const page = read('JS/Dashboard/marketplace/market-page.js');
  assert.match(page, /marketplace === true/);
  assert.match(page, /if \(!marketOpen\(\)\) \{ comingSoon\(root\)/);
  const tool = read('tools/write-supabase-config.mjs');
  assert.match(tool, /FOG_MARKETPLACE/);
  assert.match(read('.env.example'), /^FOG_MARKETPLACE=false$/m);
  assert.match(read('Pages/home.html'), /Coming soon to the Marketplace/);
  assert.match(read('index.html'), /The Marketplace: coming soon/);
});

test('the settings page has no Save button: it saves by itself', () => {
  const html = read('Pages/Dashboard/settings.html'), js = read('JS/Dashboard/settings.js');
  assert.ok(!/Save Settings|settings-save-btn|settings-save-bar/.test(html + js));
  assert.match(js, /addEventListener\('change', persist\)/);
});

test('every page in the sitemap has a title, a description and a canonical address on the main domain', () => {
  const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  for (const l of locs) {
    const rel = decodeURIComponent(l.replace('https://fogofthedragon.com/', '').replace(/&amp;/g, '&')) || 'index.html';
    if (/Auth\//.test(rel)) continue; // sign-in pages: not described for search
    const t = read(rel);
    assert.match(t, /<title>[^<]+<\/title>/, rel);
    assert.match(t, /<meta name="description" content="[^"]{20,}"/, rel);
    const c = t.match(/<link rel="canonical" href="([^"]+)"/);
    assert.ok(c, rel + ' has no canonical');
    assert.equal(c[1].replace(/%26/g, '&amp;'), l.replace(/&amp;/g, '&amp;'), rel + ' canonical matches the sitemap');
  }
});
