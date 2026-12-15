/**
 * Browser test (see lib.mjs): Support Us. The link to the external contribution page comes from the site configuration
 * (FOG_SUPPORT_URL). Checks: with no address nothing is shown and the page says it is not open yet; with an https address the
 * footer links and the Contribute button appear and open it safely; anything that is not a plain https address is ignored;
 * the page makes it clear a contribution is voluntary, not a charity gift, and changes no plan; no overflow, no script errors.
 */
import fs from 'node:fs';
import { open, BASE, SHOTS } from './lib.mjs';
const { browser, page, errors } = await open();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let cfg = {};
let dash = false; // the Dashboard needs a signed-in stand-in (the one the dashboard regression test uses)
const src = fs.readFileSync(new URL('./dashboard-regression.mjs', import.meta.url), 'utf8');
const accountStub = src.slice(src.indexOf('const stub = `') + 14, src.indexOf('})(window);`;') + 10) + ';';
await page.setCacheEnabled(false);
await page.setRequestInterception(true);
page.on('request', r => {
  if (/\/JS\/config\/supabase-config\.js$/.test(r.url())) return r.respond({ status: 200, contentType: 'application/javascript', body: 'window.FOG_SUPABASE_CONFIG = ' + JSON.stringify(Object.assign({ url: 'https://example.supabase.co', publishableKey: 'sb_publishable_test' }, cfg)) + ';' });
  if (dash && /\/JS\/fog-account\.js$/.test(r.url())) return r.respond({ status: 200, contentType: 'application/javascript', body: accountStub });
  if (/supabase\.js$|\/JS\/supabase-client\.js$|\/JS\/fog-audio\.js$/.test(r.url())) return r.respond({ status: 200, contentType: 'application/javascript', body: '' });
  r.continue();
});
const res = [];
const go = async (p, w = 1280) => { await page.setViewport({ width: w, height: 900 }); await page.goto('about:blank'); await page.goto(BASE + p, { waitUntil: 'load' }); await sleep(600); };
const shown = sel => page.$$eval(sel, els => els.some(e => !e.hidden && e.offsetParent !== null));

// Nothing configured
cfg = {};
await go('/Pages/support.html');
res.push(['Not configured: the page says Support Us is not open yet, and has no Contribute button', (await page.$eval('#su-closed', e => !e.hidden && /not open yet/.test(e.innerText))) && !(await shown('#su-give'))]);
res.push(['Not configured: no Support Us link in the footer', !(await shown('[data-support-link]'))]);
await go('/index.html?intro');
res.push(['Not configured: no Support Us link on the landing page', !(await shown('[data-support-link]'))]);
// Not a plain https address: ignored
for (const bad of ['javascript:alert(1)', 'http://ko-fi.com/x', '//ko-fi.com/x', 'https://a.com/" onmouseover="x']) {
  cfg = { supportUrl: bad }; await go('/Pages/support.html');
  res.push([`An address that is not plain https is ignored (${bad.slice(0, 24)})`, !(await shown('#su-give')) && !(await shown('[data-support-link]'))]);
}
// Configured
cfg = { supportUrl: 'https://ko-fi.com/fogofthedragon', supportPlatform: 'Ko-fi' };
await go('/Pages/support.html');
const give = await page.$eval('#su-give', e => ({ href: e.href, rel: e.rel, target: e.target, text: e.innerText.trim(), vis: !e.hidden && e.offsetParent !== null }));
res.push(['Configured: the Contribute button opens the platform in a new tab, safely', give.vis && give.href === 'https://ko-fi.com/fogofthedragon' && give.target === '_blank' && /noopener/.test(give.rel) && /noreferrer/.test(give.rel), JSON.stringify(give)]);
res.push(['Configured: the button names the platform', /Contribute on Ko-fi/.test(give.text), give.text]);
res.push(['Configured: "not open yet" is gone', !(await shown('#su-closed'))]);
const text = await page.$eval('main', e => e.innerText);
res.push(['The page says: voluntary, not a charity gift, not tax-deductible, changes no plan, once or monthly chosen there, handled elsewhere', /voluntary/i.test(text) && /not a donation to a charity/.test(text) && /not tax-deductible/.test(text) && /does not change your plan, your allowances/.test(text) && /single contribution or a monthly one/.test(text) && /separate contribution platform/.test(text)]);
res.push(['The page holds no price and no plan name that could look like a purchase', !/\$\d/.test(text) && !/Adventurer|Guildmaster|Dungeon Master/.test(text)]);
await go('/index.html?intro');
res.push(['Configured: the landing page footer links to the Support Us page', await shown('[data-support-link]') && (await page.$eval('[data-support-link]', e => /support\.html$/.test(e.href)))]);
await go('/Pages/about.html');
res.push(['Configured: the About page footer links to the Support Us page', await shown('[data-support-link]')]);
await go('/Pages/home.html');
res.push(['Configured: the public home page footer (fog-footer.js) links to the Support Us page', (await page.$$eval('.site-footer a', as => as.some(a => /Support Us/.test(a.innerText) && /support\.html$/.test(a.href))))]);
cfg = {}; await go('/Pages/home.html');
res.push(['Not configured: the public home page footer has no Support Us link', !(await page.$$eval('.site-footer a', as => as.some(a => /Support Us/.test(a.innerText))))]);
// The extra links the owner asked for: the Upgrade page and the public home page
const bodyLink = sel => page.$$eval(sel, els => els.some(e => !e.hidden && e.offsetParent !== null && /support\.html$/.test((e.querySelector('a') || e).href || '')));
cfg = {}; await go('/Pages/home.html');
res.push(['Not configured: no Support Us line on the public home page', !(await shown('.fh-support'))]);
cfg = { supportUrl: 'https://ko-fi.com/fogofthedragon' }; await go('/Pages/home.html');
res.push(['Configured: the public home page has a Support Us line linking to the Support Us page', await bodyLink('.fh-support')]);
dash = true;
cfg = {}; await go('/Pages/dashboard.html#upgrade'); await sleep(1500);
res.push(['Not configured: no Support Us line on the Upgrade page', (await page.$('.support-note')) !== null && !(await shown('.support-note'))]);
cfg = { supportUrl: 'https://ko-fi.com/fogofthedragon' }; await go('/Pages/dashboard.html#upgrade'); await sleep(1500);
const sn = await page.$eval('.support-note', e => ({ hidden: e.hidden, op: !!e.offsetParent, html: e.innerHTML.slice(0, 160), fs: typeof FogSupport })); res.push(['Configured: the Upgrade page has a Support Us line linking to the Support Us page, saying it does not change the plan', await bodyLink('.support-note') && /doesn.t change your plan/.test(await page.$eval('.support-note', e => e.innerText)), JSON.stringify(sn)]);
await page.screenshot({ path: SHOTS + '/upgrade-support-1280.png', fullPage: true });
dash = false;
for (const [w, theme, name] of [[1440, 'dark', 'support-1440-dark'], [390, 'dark', 'support-390-dark'], [1440, 'light', 'support-1440-light']]) {
  await go('/Pages/support.html', w); await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
  await page.evaluate(() => document.querySelectorAll('.fade-in').forEach(e => e.classList.add('visible'))); await sleep(500);
  res.push([`Support page: no sideways overflow at ${w}`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))]);
  await page.screenshot({ path: SHOTS + '/' + name + '.png', fullPage: true });
}
const bad = errors.filter(e => !/CORS|cdn|net::|favicon|supabase|fonts/i.test(e));
res.push(['No script errors or missing files', bad.length === 0, bad.slice(0, 3).join(' | ')]);
let fail = 0;
for (const [name, ok, extra] of res) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && extra ? '  → ' + extra : '')); if (!ok) fail++; }
console.log(`${res.length - fail}/${res.length} passed`);
await browser.close();
process.exit(fail ? 1 : 0);
