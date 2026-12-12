/**
 * The campaign book, bought once for the whole group (JS/Campaign/pages/memories.js, book-render.js, book-editor.js,
 * Styles/Campaign/book-offer.css; server rules mirrored by tests/ui/mock-campaign-refinements.js from
 * supabase/migrations/20261212150000_paddle_payments.sql, tested for real in tests/db/rls.test.mjs).
 *
 * Serve the repository root (python -m http.server 8132) and run:
 *   BASE_URL=http://127.0.0.1:8132 node tests/ui/browser/book-binding.mjs [screenshot folder]
 *
 * Covers: the offer and its price by the owner's plan (no per-person bindings), the archive offer (once per person),
 * honest disabled states, demo checkout → the book opens for everyone only after the (mock) server records it, Paddle
 * checkout (asks the server, never picks a price), the protected on-site book (watermark, blocked keys, print notice,
 * veil), the digital copy for every member, "Not now", the DM's editor (no Print, protected), Guildmaster (included, and
 * kept for good when the campaign ends on it), mobile 390 and Light Mode.
 */
import fs from 'node:fs';
import path from 'node:path';
import { open, BASE, SHOTS, A } from './lib.mjs';

const OUT = path.join(SHOTS, 'book');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, extra) => { results.push([ok ? 'PASS' : 'FAIL', name, ok ? '' : String(extra ?? '').slice(0, 300)]); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { browser, page, errors } = await open({ w: 1440, h: 900 });
const url = (who, extra, hash) => `${BASE}/tests/ui/campaign-harness.html?as=${who}&c=${A}${extra || ''}#${hash}`;
async function go(who, extra, hash) {
  await page.goto('about:blank');
  await page.goto(url(who, extra, hash), { waitUntil: 'load' });
  await page.waitForSelector('#campaign-content .cw-page', { timeout: 15000 });
  await sleep(900);
}
const body = () => page.$eval('#campaign-content', (e) => e.innerText);
const exists = (sel) => page.$(sel).then(Boolean);
const shot = (name, full) => page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: !!full });
const overflowX = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const blocked = (key, opts = {}) => page.evaluate((key, opts) => {
  const ev = new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, opts));
  return !(document.activeElement || document.body).dispatchEvent(ev);
}, key, opts);
const ADV = '&dmplan=dungeon-master&demopay=on';

try {
// ---------------------------------------------------------------- setup: a Logbook with something in it
await go('dm', '&reset=1' + ADV, 'logbook/book');
await page.evaluate(async (A) => {
  await FogCampaignData.saveMemory(A, { kind: 'event', title: 'The ford at dawn', content: 'The party crossed the river before the bells.', visibility: 'players', status: 'published', imagePath: A + '/players/ford.jpg' });
  await FogCampaignData.saveMemory(A, { kind: 'quote', title: 'Never trust a ferryman', content: 'Never trust a ferryman who smiles.', subject: 'Brienne', visibility: 'players', status: 'published' });
  await FogCampaignData.saveMemory(A, { kind: 'note', title: 'Secret: the lich', content: 'DM only.', visibility: 'dm', status: 'published' });
}, A);
await go('dm', ADV, 'logbook/book');
check('DM, active campaign, book locked: the group offer is the Book tab', await exists('#bo-offer') && !(await exists('.cw-book')) && /Keep the book, for the whole group/.test(await body()));
check('one purchase for the whole group, for good', /One purchase unlocks it for everyone in the campaign, for good/.test(await body()));
check('Adventurer owner: $19.99; the other prices are explained; no per-person copies or covers', /Unlock the book · \$19\.99/.test(await body()) && /\$24\.99 on Free, \$19\.99 on Adventurer, \$14\.99 on Dungeon Master/.test(await body()) && /included with Guildmaster/i.test(await body()) && !/9\.99 each|\$34\.99|Choose your binding/.test(await body()) && !(await exists('.bo-cov')));
check('what it includes is only what exists (no sound or sharing promised yet)', /Everyone in the campaign reads it here/.test(await body()) && /digital copy/.test(await body()) && !/sound|share/i.test(await page.$eval('#bo-offer', (e) => e.innerText)));
check('active campaign: no "Not now"', !(await exists('[data-mm="not-now"]')));
check('no on-site "Print or save as PDF" anywhere', !(await exists('[data-mm="print"]')) && !/Print or save as PDF/.test(await body()));
check('offer, 1440: no horizontal overflow', (await overflowX()) <= 0, await overflowX());
await shot('offer-active-dm-1440-dark', true);

// ---------------------------------------------------------------- the campaign ends
const arch = await page.evaluate((A) => FogCampaignStore.archive(A), A);
check('DM archives the campaign', arch.ok, JSON.stringify(arch));
const notes = await page.evaluate(() => ['dm', 'p1', 'p2'].map((k) => __mock.notifsFor(k).filter((n) => /keep its book/.test(n.title)).length));
check('archive: one book notification for each active member (DM and both players)', notes.join() === '1,1,1', notes.join());
check('the notification promises only what exists and links to the book', await page.evaluate(() => __mock.notifsFor('p1').some((n) => /keep its book/.test(n.title) && /#logbook\/book$/.test(n.link) && !/sound|share/i.test(n.body))));
await page.evaluate(async (A) => { await FogCampaignStore.restore(A); await FogCampaignStore.archive(A); }, A);
check('restored and archived again: no second notification', (await page.evaluate(() => __mock.notifsFor('p1').filter((n) => /keep its book/.test(n.title)).length)) === 1);

// ---------------------------------------------------------------- a player opens the archived campaign
await go('p1', ADV, 'logbook');
check('archived campaign: the player can still open the Logbook (published memories readable)', /The ford at dawn/.test(await body()) && !/Secret: the lich/.test(await body()));
check('Archive tab: "The campaign has ended" reminder with the price, See the book and Not now', await exists('.bo-ended [data-mm-tab="book"]') && await exists('.bo-ended [data-mm="not-now"]') && /\$19\.99/.test(await page.$eval('.bo-ended', (e) => e.innerText)));
await shot('reminder-archive-tab-1440');
await page.click('.bo-ended [data-mm-tab="book"]'); await sleep(500);
check('Book tab (archived): the offer with "The campaign has ended" and Not now; no book content loaded', await exists('#bo-offer [data-mm="not-now"]') && /The campaign has ended/i.test(await body()) && !(await exists('.cw-book')));
check('the reminder banner is not repeated on the Book tab', !(await exists('.bo-ended')));
check('demo payment explained, Buy enabled', await page.$eval('[data-mm="buy-book"]', (b) => !b.disabled) && /Demo payments are on/.test(await body()));
await shot('offer-archived-p1-1440-dark', true);
await page.click('[data-mm="buy-book"]'); await sleep(300);
const sent = await page.evaluate(() => window.__demoCheckout);
check('Buy: the demo checkout gets this campaign\'s book, whole group, $19.99 (the server prices it again)', sent && sent.item.type === 'campaign_book' && sent.item.ref === A && sent.item.unitCents === 1999 && !sent.item.options && sent.base === 'dashboard.html', JSON.stringify(sent));

await go('p1', ADV, 'logbook/book');
check('before the server records the payment: still locked', await exists('#bo-offer') && !(await exists('.cw-book')));
await page.evaluate(() => { window.__demoCheckout = { item: { type: 'campaign_book', ref: '11111111-1111-4111-8111-111111111111' } }; });
const declined = await page.evaluate(() => __mock.completeBookCheckout('decline'));
await go('p1', ADV, 'logbook/book');
check('a declined (simulated) card unlocks nothing', declined.ok && declined.order.status === 'declined' && !(await exists('.cw-book')));
await page.evaluate(() => { window.__demoCheckout = { item: { type: 'campaign_book', ref: '11111111-1111-4111-8111-111111111111' } }; });
const paid = await page.evaluate(() => __mock.completeBookCheckout('success'));
check('server: one purchase at 1999', paid.ok && paid.order.total === 1999, JSON.stringify(paid));
check('the whole group is told', await page.evaluate(() => ['dm', 'p2'].every((k) => __mock.notifsFor(k).some((n) => /book is unlocked/.test(n.title)))));
await go('p1', ADV, 'logbook/book');
check('after the server records it: the book opens, "unlocked for the whole campaign, for good, by Riley Brook", Digital copy', await exists('.cw-book') && /Unlocked for the whole campaign, for good, by Riley Brook/.test(await body()) && await exists('[data-mm="open-copy"]'));
check('the book never shows DM-only material', !/Secret: the lich/.test(await body()));
check('nothing left to buy: no unlock button', !(await exists('[data-mm="choose-binding"]')));

// ---------------------------------------------------------------- protection on the site
check('protected: guard, watermark layer, body.bo-protected', await exists('#mm-reader.bo-guard > .bo-mark') && await page.evaluate(() => document.body.classList.contains('bo-protected')));
const wm = await page.$eval('.bo-mark', (e) => decodeURIComponent(getComputedStyle(e).backgroundImage));
check('watermark carries the reader\'s name and the date', /Riley Brook/.test(wm) && new RegExp(String(new Date().getFullYear())).test(wm), wm.slice(0, 200));
check('text selection is off on the book', await page.$eval('#mm-reader', (e) => getComputedStyle(e).userSelect === 'none' || getComputedStyle(e).webkitUserSelect === 'none'));
check('Ctrl+P, Cmd+S and Ctrl+C blocked', (await blocked('p', { ctrlKey: true })) && (await blocked('s', { metaKey: true })) && (await blocked('c', { ctrlKey: true })));
check('blocking explains itself (the digital copy can be printed)', /digital copy to print it or save it as a PDF/.test(await page.evaluate(() => document.body.innerText)));
await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await sleep(100);
check('window blur: the book is hidden behind the veil', await exists('#mm-reader.is-veiled'));
await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await sleep(100);
check('focus again: the book comes back', !(await exists('#mm-reader.is-veiled')));
await page.emulateMediaType('print');
check('print (browser menu): a notice instead of the book', /can.t be printed from the website/.test(await page.evaluate(() => getComputedStyle(document.body, '::before').content)));
await page.emulateMediaType('screen');
await shot('book-protected-p1-1440-dark');

// ---------------------------------------------------------------- the digital copy
await page.click('[data-mm="open-copy"]'); await sleep(800);
check('Digital copy opens (after asking the server again)', await exists('.bo-copy[role="dialog"]'));
check('the copy: a cover, no watermark, the reader\'s name in the footer', await exists('.bo-copy .bo-copy-cover .bo-cover') && !(await exists('.bo-copy .bo-mark')) && /Digital copy for Riley Brook/.test(await page.$eval('.bo-copy-runfoot', (e) => e.textContent)));
check('in the copy, Ctrl+P is not blocked', !(await blocked('p', { ctrlKey: true })));
await shot('copy-view-p1-1440-dark');
await page.keyboard.press('Escape'); await sleep(200);
check('Escape closes the copy; focus returns to the button', !(await exists('.bo-copy')) && await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-mm') === 'open-copy'));
// the copy is never opened on the page's word alone
await page.evaluate(() => { __mockInternals.S.bookPaid = null; });
await page.click('[data-mm="open-copy"]'); await sleep(600);
check('server no longer has the book unlocked: the copy does not open, and says why', !(await exists('.bo-copy')) && /no copy of the book for you/.test(await page.evaluate(() => document.body.innerText)));
await page.evaluate(() => { __mockInternals.S.bookPaid = { by: 'u-p1', at: new Date().toISOString(), amount: 1999 }; __mockInternals.save(); });

// ---------------------------------------------------------------- p2: the group purchase covers them too
await go('p2', ADV, 'logbook');
check('p2: no reminder any more (the book is unlocked for everyone)', !(await exists('.bo-ended')));
await page.click('[data-mm-tab="book"]'); await sleep(500);
check('p2 reads the book and has the digital copy too', await exists('.cw-book') && await exists('[data-mm="open-copy"]'));
await page.setViewport({ width: 390, height: 844 });
await go('p2', ADV + '&theme=light', 'logbook/book');
check('390 Light: protected book, no horizontal overflow', await exists('#mm-reader.bo-guard') && (await overflowX()) <= 0, await overflowX());
await shot('book-protected-p2-390-light');
await page.setViewport({ width: 1440, height: 900 });

// ---------------------------------------------------------------- the DM's design workspace: no Print, protected
await go('dm', ADV, 'logbook/book');
await page.evaluate(async (A) => { await FogCampaignStore.restore(A); }, A);
await go('dm', ADV, 'logbook/book');
check('active again: the DM reads the book and can edit it', await exists('.cw-book') && await exists('[data-mm="edit-book"]'));
await page.click('[data-mm="edit-book"]'); await sleep(500);
check('editor: no Print button; the page is watermarked and editable', await exists('.bke-ws') && !(await exists('[data-bke="print"]')) && await exists('.bke-sheet.bo-guard.is-editable > .bo-mark'));
await page.click('[data-bke="cancel"]'); await sleep(300);

// ---------------------------------------------------------------- Free owner: Not now; offer at 390
await go('dm', '&reset=1&dmplan=warlord&demopay=on', 'logbook/book');
await page.evaluate(async (A) => {
  await FogCampaignData.saveMemory(A, { kind: 'event', title: 'The ford at dawn', content: 'Crossed.', visibility: 'players', status: 'published' });
  await FogCampaignStore.archive(A);
}, A);
await go('p2', '&dmplan=warlord&demopay=on', 'logbook');
check('Free owner: the reminder says $24.99', await exists('.bo-ended') && /\$24\.99/.test(await page.$eval('.bo-ended', (e) => e.innerText)));
await page.click('.bo-ended [data-mm="not-now"]'); await sleep(400);
check('Not now: the reminder goes away', !(await exists('.bo-ended')));
await go('p2', '&dmplan=warlord&demopay=on', 'logbook');
check('Not now is remembered by the server', !(await exists('.bo-ended')));
await page.click('[data-mm-tab="book"]'); await sleep(500);
check('after Not now the offer is still on the Book tab (without Not now), $24.99', await exists('#bo-offer') && !(await exists('[data-mm="not-now"]')) && /Unlock the book · \$24\.99/.test(await body()));
await page.setViewport({ width: 390, height: 844 });
await go('p2', '&dmplan=warlord&demopay=on', 'logbook/book');
check('offer, 390 Dark: no horizontal overflow', (await overflowX()) <= 0, await overflowX());
await shot('offer-p2-390-dark', true);
await go('p2', '&dmplan=warlord&demopay=on&theme=light', 'logbook/book');
check('offer, 390 Light: no horizontal overflow', (await overflowX()) <= 0);
await shot('offer-p2-390-light', true);
await page.setViewport({ width: 1440, height: 900 });
await go('p2', '&dmplan=warlord&demopay=on&theme=light', 'logbook/book');
await shot('offer-p2-1440-light', true);

// ---------------------------------------------------------------- Guildmaster: included, and kept for good when it ends on it
await go('p1', '&reset=1&dmplan=guildmaster&demopay=on', 'logbook/book');
check('Guildmaster owner: the book is readable without a purchase', await exists('.cw-book') && /Included with the Dungeon Master.s Guildmaster plan/.test(await body()) && !(await exists('#bo-offer')));
check('Guildmaster: everyone has the digital copy, nothing to buy', await exists('[data-mm="open-copy"]') && !(await exists('[data-mm="choose-binding"]')));
await go('dm', '&dmplan=guildmaster&demopay=on', 'logbook/book');
const garch = await page.evaluate(async (A) => FogCampaignStore.archive(A), A);
check('the DM ends the campaign on Guildmaster', garch.ok, JSON.stringify(garch));
check('ended on Guildmaster: "yours to keep" for the group', await page.evaluate(() => ['dm', 'p1', 'p2'].every((k) => __mock.notifsFor(k).some((n) => /yours to keep/.test(n.title)))));
await go('p1', '&dmplan=warlord&demopay=on', 'logbook/book');
check('after the owner leaves Guildmaster: still unlocked, "Kept for good"', await exists('.cw-book') && /Kept for good/.test(await body()));
await shot('book-kept-for-good-1440-dark');

// ---------------------------------------------------------------- honest states and the real checkout
await go('p1', '&reset=1&dmplan=dungeon-master&demopay=on&bookpricing=3', 'logbook/book');
check('server without the group book yet: Buy disabled, says checkout isn\'t open', await page.$eval('[data-mm="buy-book"]', (b) => b.disabled) && /isn.t open on the server yet/.test(await body()));
await go('p1', '&dmplan=dungeon-master', 'logbook/book');
check('payments off: Buy disabled, says payments aren\'t switched on', await page.$eval('[data-mm="buy-book"]', (b) => b.disabled) && /aren.t switched on/.test(await body()));
await go('p1', '&dmplan=fogger-of-the-dragons&pay=on', 'logbook/book');
check('Paddle on: Dungeon Master owner $14.99, secure checkout explained', await page.$eval('[data-mm="buy-book"]', (b) => !b.disabled) && /\$14\.99/.test(await body()) && /Secure checkout by Paddle/.test(await body()));
await page.click('[data-mm="buy-book"]'); await sleep(300);
const bought = await page.evaluate(() => window.__bought);
check('Buy asks the server for "campaign_book" of this campaign (no price from the page) and comes back to the book', bought && bought.p === 'campaign_book' && bought.c === A && /#logbook\/book$/.test(bought.back || ''), JSON.stringify(bought));
check('nothing unlocks on the click', !(await exists('.cw-book')));

// ---------------------------------------------------------------- leaving the Logbook
await go('p1', '&dmplan=guildmaster', 'logbook/book');
await page.evaluate(() => { location.hash = '#overview'; }); await sleep(900);
check('leaving the Logbook removes the protection', !(await page.evaluate(() => document.body.classList.contains('bo-protected'))) && !(await blocked('c', { ctrlKey: true })));
await go('dm', '&dmplan=guildmaster', 'overview');
await page.evaluate(async (A) => { await FogCampaignStore.archive(A); }, A);
await go('p1', '&dmplan=guildmaster', 'overview');
check('archived campaign Overview: links to the book in the Logbook', await exists('#campaign-content a[href="#logbook/book"]') && /its book/.test(await body()));
} catch (e) { check('the run itself (a step threw)', false, e.message); }

console.log(results.map((r) => r.join(' ')).join('\n'));
console.log('\nFAILS:', results.filter((r) => r[0] === 'FAIL').length, '/', results.length);
console.log('JS ERRORS:', errors.filter((e) => !/^404:|Failed to load resource/.test(e)));
console.log('404s:', [...new Set(errors.filter((e) => /^404:/.test(e)))].slice(0, 8));
console.log('Screenshots:', OUT);
await browser.close();
if (results.some((r) => r[0] === 'FAIL')) process.exitCode = 1;
