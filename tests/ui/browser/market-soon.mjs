/**
 * Browser test (see lib.mjs): until FOG_MARKETPLACE is on, the Marketplace and the Store show a "coming soon" panel and nothing
 * else (no store, cart, library or tabs), in both themes and on a phone. The shop itself is covered by marketplace.mjs, which
 * opens it with the switch on.
 */
import fs from 'node:fs';
import { open, BASE, SHOTS } from './lib.mjs';
const { browser, page, errors } = await open();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const src = fs.readFileSync(new URL('./dashboard-regression.mjs', import.meta.url), 'utf8');
const accountStub = src.slice(src.indexOf('const stub = `') + 14, src.indexOf('})(window);`;') + 10) + ';';
await page.setCacheEnabled(false);
await page.setRequestInterception(true);
page.on('request', r => {
  const u = r.url();
  if (/\/JS\/fog-account\.js$/.test(u)) return r.respond({ status: 200, contentType: 'application/javascript', body: accountStub });
  if (/\/JS\/config\/supabase-config\.js$/.test(u)) return r.respond({ status: 200, contentType: 'application/javascript', body: 'window.FOG_SUPABASE_CONFIG = { url: "https://example.supabase.co", publishableKey: "sb_publishable_test" };' });
  if (/\/JS\/supabase-client\.js$|supabase\.js$|\/JS\/fog-audio\.js$/.test(u)) return r.respond({ status: 200, contentType: 'application/javascript', body: '' });
  r.continue();
});
const res = [];
const go = async (hash, w, theme) => { await page.setViewport({ width: w, height: 900 }); await page.goto('about:blank'); await page.goto(BASE + '/Pages/dashboard.html' + hash, { waitUntil: 'load' }); await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme); await sleep(1500); };
for (const hash of ['#marketplace', '#marketplace/cart', '#marketplace/community', '#marketplace/orders']) {
  await go(hash, 1440, 'dark');
  const t = await page.$eval('#mk-root', e => e.innerText);
  res.push([`${hash}: shows the coming-soon panel`, /Clearing the fog from the path/.test(t) && /Coming soon/i.test(t) && /Marketplace & Store/i.test(t), t.slice(0, 160)]);
  res.push([`${hash}: nothing to buy, browse or open behind it`, !(await page.$('#mk-root .mk-tabs, #mk-root .mk-cart-btn, #mk-root [data-mk-nav], #mk-root .mk-card')) && !/Add to cart|Checkout|Buy/i.test(t)]);
}
await page.screenshot({ path: SHOTS + '/market-soon-1440-dark.png' });
await go('#marketplace', 1440, 'light'); await page.screenshot({ path: SHOTS + '/market-soon-1440-light.png' });
await go('#marketplace', 390, 'dark');
res.push(['No sideways overflow on a phone', !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))]);
await page.screenshot({ path: SHOTS + '/market-soon-390-dark.png' });
await page.$eval('[data-mk-soon-back]', e => e.click()); await sleep(1200);
res.push(['"Back to my campaigns" goes to Campaigns', /#campaigns/.test(await page.evaluate(() => location.hash))]);
const bad = errors.filter(e => !/CORS|cdn|net::|favicon|supabase|fonts/i.test(e));
res.push(['No script errors or missing files', bad.length === 0, bad.slice(0, 3).join(' | ')]);
let fail = 0;
for (const [name, ok, extra] of res) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && extra ? '  → ' + extra : '')); if (!ok) fail++; }
console.log(`${res.length - fail}/${res.length} passed`);
await browser.close();
process.exit(fail ? 1 : 0);
