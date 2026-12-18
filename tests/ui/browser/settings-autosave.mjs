/**
 * Browser test (see lib.mjs): Settings save themselves (no Save button), and Bright Mode changes nothing in the sidebar.
 * FogSettings is replaced by a small localStorage-backed stand-in with the same get/save/apply contract, so the page's own
 * auto-save logic is what is tested.
 */
import fs from 'node:fs';
import { open, BASE, SHOTS } from './lib.mjs';
const { browser, page, errors } = await open();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const src = fs.readFileSync(new URL('./dashboard-regression.mjs', import.meta.url), 'utf8');
const accountStub = src.slice(src.indexOf('const stub = `') + 14, src.indexOf('})(window);`;') + 10) + ';';
const settingsStub = `
(function (g) {
  var D = { textSize: 'medium', theme: 'dark', musicOn: false, musicVolume: 65, sfxVolume: 70, fogOpacity: 50, dice3d: false, autosave: 'off' };
  function get() { try { return Object.assign({}, D, JSON.parse(localStorage.getItem('__settings') || '{}')); } catch (e) { return Object.assign({}, D); } }
  g.__saves = 0;
  g.FogSettings = {
    get: get,
    save: function (v) { g.__saves++; var n = Object.assign(get(), v); localStorage.setItem('__settings', JSON.stringify(n)); g.FogSettings.apply(n); return { ok: true }; },
    apply: function (s) { s = s || get(); document.documentElement.setAttribute('data-theme', s.theme === 'light' ? 'light' : 'dark'); document.documentElement.setAttribute('data-text-size', s.textSize); },
    TEXT_SIZES: {},
  };
})(window);`;
await page.setCacheEnabled(false);
await page.setRequestInterception(true);
page.on('request', r => {
  const u = r.url();
  if (/\/JS\/fog-account\.js$/.test(u)) return r.respond({ status: 200, contentType: 'application/javascript', body: accountStub + '\n' + settingsStub });
  if (/\/JS\/config\/supabase-config\.js$|\/JS\/supabase-client\.js$|supabase\.js$|\/JS\/fog-audio\.js$/.test(u)) return r.respond({ status: 200, contentType: 'application/javascript', body: '' });
  r.continue();
});
const res = [];
const openSettings = async (w = 1440) => { await page.setViewport({ width: w, height: 900 }); await page.goto('about:blank'); await page.goto(BASE + '/Pages/dashboard.html#settings', { waitUntil: 'load' }); await sleep(1500); };
await page.goto(BASE + '/Pages/dashboard.html#campaigns', { waitUntil: 'load' }); await page.evaluate(() => localStorage.removeItem('__settings'));
await openSettings();
res.push(['There is no Save Settings button (and no Cancel bar)', !(await page.$('#settings-save-btn')) && !(await page.$('.settings-save-bar')) && !/Save Settings/.test(await page.$eval('.settings-page', e => e.innerText))]);
res.push(['The page says changes are saved automatically', /saved in this browser for your account, automatically/.test(await page.$eval('.settings-intro', e => e.innerText))]);
// A select saves at once and applies
await page.select('#theme-select', 'light'); await sleep(150);
res.push(['Choosing Bright saves and applies at once', (await page.evaluate(() => JSON.parse(localStorage.getItem('__settings')).theme)) === 'light' && (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'light']);
res.push(['A small "Saved" note appears, then goes away', (await page.$eval('#settings-status', e => !e.hidden && /Saved/.test(e.innerText))) && (await sleep(2300), await page.$eval('#settings-status', e => e.hidden))]);
await page.select('#text-size-select', 'large'); await sleep(150);
res.push(['Text size saves at once', (await page.evaluate(() => JSON.parse(localStorage.getItem('__settings')).textSize)) === 'large']);
await page.$eval('#music-toggle', e => e.click()); await sleep(150);
res.push(['A toggle saves at once', (await page.evaluate(() => JSON.parse(localStorage.getItem('__settings')).musicOn)) === true]);
// A slider: many input events, one save shortly after
const before = await page.evaluate(() => window.__saves);
await page.$eval('#bg-music-slider', e => { for (const v of [10, 20, 30, 40]) { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); } });
await sleep(120);
res.push(['A slider waits until you stop, then saves once', (await page.evaluate(() => window.__saves)) === before]);
await sleep(500);
res.push(['...and the value is kept', (await page.evaluate(() => window.__saves)) === before + 1 && (await page.evaluate(() => JSON.parse(localStorage.getItem('__settings')).musicVolume)) === 40]);
// Leaving right after moving a slider keeps it
await page.$eval('#sfx-slider', e => { e.value = 12; e.dispatchEvent(new Event('input', { bubbles: true })); });
await page.evaluate(() => { location.hash = '#campaigns'; }); await sleep(900);
res.push(['Leaving the page just after moving a slider still keeps it', (await page.evaluate(() => JSON.parse(localStorage.getItem('__settings')).sfxVolume)) === 12]);
await openSettings();
res.push(['Reopening shows what was saved', (await page.$eval('#theme-select', e => e.value)) === 'light' && (await page.$eval('#text-size-select', e => e.value)) === 'large' && (await page.$eval('#bg-music-slider', e => e.value)) === '40']);

// Bright Mode changes nothing in the sidebar: the same picture, pixel for pixel, as in Dark Mode.
const sidebarShot = async theme => {
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto('about:blank'); await page.goto(BASE + '/Pages/dashboard.html#campaigns', { waitUntil: 'load' }); await sleep(1500);
  await page.evaluate(t => { document.documentElement.setAttribute('data-theme', t); }, theme);
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; } video { visibility: hidden !important; }' });
  await sleep(500);
  const el = await page.$('#dashboardSidebar');
  const css = await page.$eval('#dashboardSidebar', e => { const q = s => { const n = e.querySelector(s); return n ? getComputedStyle(n).color + '|' + getComputedStyle(n).backgroundColor + '|' + getComputedStyle(n).fontWeight : ''; }; return [getComputedStyle(e).backgroundColor, getComputedStyle(e).color, q('.fod-dragon-nav'), q('.nav-group-label, .sidebar-group-title, [class*="group"]')].join(' // '); });
  return { png: await el.screenshot({ type: 'png' }), css };
};
const dark1 = await sidebarShot('dark'), dark2 = await sidebarShot('dark'), light = await sidebarShot('light'), light2 = await sidebarShot('light'), dark3 = await sidebarShot('dark');
fs.writeFileSync(SHOTS + '/sidebar-dark.png', dark1.png); fs.writeFileSync(SHOTS + '/sidebar-light.png', light.png);
res.push(['Sidebar: two Dark Mode captures are identical (so the comparison means something)', Buffer.compare(dark1.png, dark2.png) === 0]);
const maxDiff = await page.evaluate(async (a, b) => { const load = u => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + u; }); const [x, y] = await Promise.all([load(a), load(b)]); const px = i => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; }; const p = px(x), q = px(y); let m = 0; for (let i = 0; i < p.length; i += 4) m = Math.max(m, Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); return [x.width === y.width && x.height === y.height, m]; }, dark1.png.toString('base64'), light.png.toString('base64'));
// Pixel for pixel, within 3 of 255 on a colour channel (the faint glow behind the translucent layers is not the very same in both); text, icons and art are identical.
res.push(['Sidebar: Bright Mode looks like Dark Mode, pixel for pixel (no colour channel differs by more than 3 of 255, which the eye cannot see)', maxDiff[0] && maxDiff[1] <= 3, 'same size ' + maxDiff[0] + ', largest difference ' + maxDiff[1]]);
res.push(['Sidebar: the colours of its text and items are the same in both modes', dark1.css.split(' // ').slice(1).join() === light.css.split(' // ').slice(1).join(), dark1.css + '  VS  ' + light.css]);
const bad = errors.filter(e => !/CORS|cdn|net::|favicon|supabase|fonts/i.test(e));
res.push(['No script errors or missing files', bad.length === 0, bad.slice(0, 3).join(' | ')]);
let fail = 0;
for (const [name, ok, extra] of res) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && extra ? '  → ' + extra : '')); if (!ok) fail++; }
console.log(`${res.length - fail}/${res.length} passed`);
await browser.close();
process.exit(fail ? 1 : 0);
