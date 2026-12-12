/**
 * Logbook picture storage (JS/Campaign/pages/memories.js, campaign-data.js myStorage; server rules in
 * supabase/migrations/20261212140000_logbook_storage.sql, tested for real in tests/db/rls.test.mjs).
 *
 * Serve the repository root (python -m http.server 8132) and run:
 *   BASE_URL=http://127.0.0.1:8132 node tests/ui/browser/logbook-storage.mjs [screenshot folder]
 *
 * Covers: the full Logbook on the Free plan (main picture section open, no plan lock), the DM's quiet storage line,
 * "More room" only near the allowance (80%+), players see no storage line, 390 px and Light Mode.
 */
import fs from 'node:fs';
import path from 'node:path';
import { open, BASE, SHOTS, A } from './lib.mjs';

const OUT = path.join(SHOTS, 'logbook-storage');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, extra) => { results.push([ok ? 'PASS' : 'FAIL', name, ok ? '' : String(extra ?? '').slice(0, 300)]); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { browser, page, errors } = await open({ w: 1440, h: 900 });
async function go(who, extra, hash) {
  await page.goto('about:blank');
  await page.goto(`${BASE}/tests/ui/campaign-harness.html?as=${who}&c=${A}${extra || ''}#${hash}`, { waitUntil: 'load' });
  await page.waitForSelector('#campaign-content .cw-page', { timeout: 15000 });
  await sleep(900);
}
const text = (sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');
const exists = (sel) => page.$(sel).then(Boolean);
const shot = (name, full) => page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: !!full });
const overflowX = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

// ---------------------------------------------------------------- Free DM, plenty of room
await go('dm', '&reset=1&dmplan=warlord&storage=60', 'logbook');
check('Free DM: storage line shown', await exists('#mm-lock .cw-storage'));
check('Free DM: the numbers', /Pictures: 60 MB of 200 MB used across your campaigns \(Free plan\)\. Text memories are unlimited\./.test(await text('#mm-lock')), await text('#mm-lock'));
check('Free DM: no upgrade link while there is room', !(await exists('#mm-lock a')));
check('Free DM: no "Basic Logbook" plan lock any more', !/Basic Logbook/.test(await text('#campaign-content')));
await shot('free-dm-room');
// The empty Logbook shows "Write the first memory"; the header's "New memory" may be hidden, so click the visible one.
await page.evaluate(() => { const b = [...document.querySelectorAll('[data-mm="new"]')].find((e) => e.offsetParent && !e.disabled); if (b) b.click(); });
await sleep(600);
check('Free DM: the main picture section is open (not locked)', (await exists('.cw-mem-picture')) && !(await exists('.cw-mem-picture.is-locked')));
await shot('free-dm-editor');
await page.keyboard.press('Escape'); await sleep(300);

// ---------------------------------------------------------------- near the allowance
await go('dm', '&dmplan=warlord&storage=180', 'logbook');
check('near the allowance: warmer bar', await exists('#mm-lock .cw-storage.is-near'));
const href = await page.$eval('#mm-lock a', (a) => a.getAttribute('href')).catch(() => '');
check('near the allowance: one quiet "More room" link to the plans', /#upgrade/.test(href) && (await text('#mm-lock a')) === 'More room', href);
check('progress bar: 90%', (await page.$eval('#mm-lock [role="progressbar"]', (e) => e.getAttribute('aria-valuenow')).catch(() => '')) === '90');
await shot('free-dm-near');

// ---------------------------------------------------------------- players
await go('p1', '&dmplan=warlord&storage=180', 'logbook');
check('player: no storage line (it is the DM\'s account)', !(await exists('#mm-lock .cw-storage')));

// ---------------------------------------------------------------- 390 and Light Mode
await page.setViewport({ width: 390, height: 844 });
await go('dm', '&dmplan=warlord&storage=180&theme=light', 'logbook');
check('390 Light: storage line, no horizontal overflow', (await exists('#mm-lock .cw-storage')) && (await overflowX()) <= 0, await overflowX());
await shot('dm-near-390-light');
await page.setViewport({ width: 1440, height: 900 });
await go('dm', '&dmplan=warlord&storage=60&theme=light', 'logbook');
await shot('dm-room-light');

console.log(results.map((r) => r.join(' ')).join('\n'));
console.log('\nFAILS:', results.filter((r) => r[0] === 'FAIL').length, '/', results.length);
console.log('JS ERRORS:', errors.filter((e) => !/^404:|Failed to load resource/.test(e)));
console.log('404s:', [...new Set(errors.filter((e) => /^404:/.test(e)))].slice(0, 8));
console.log('Screenshots:', OUT);
await browser.close();
if (results.some((r) => r[0] === 'FAIL')) process.exitCode = 1;
