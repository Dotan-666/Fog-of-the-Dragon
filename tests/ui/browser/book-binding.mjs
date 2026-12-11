/**
 * The campaign book's "choose your binding" (JS/Campaign/pages/memories.js, book-render.js, book-editor.js,
 * Styles/Campaign/book-offer.css; server rules mirrored by tests/ui/mock-campaign-refinements.js from
 * supabase/migrations/20261205130000_book_binding_prices.sql).
 *
 * Serve the repository root (python -m http.server 8132) and run:
 *   BASE_URL=http://127.0.0.1:8132 node tests/ui/browser/book-binding.mjs [screenshot folder]
 *
 * Covers: the archive offer (once per person), covers and formats, honest disabled states, demo checkout → the copy only
 * after the (mock) server records it, the protected on-site book (watermark, blocked keys, print notice, veil), the
 * buyer's digital copy (clean, cover, name on every page, prints), "Not now", a gift for the party, the DM's editor
 * (no Print, protected), the top plan, mobile 390 and Light Mode.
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
// a cancelable key press dispatched on the page: returns true when the page blocked it
const blocked = (key, opts = {}) => page.evaluate((key, opts) => {
  const ev = new KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, opts));
  return !(document.activeElement || document.body).dispatchEvent(ev);
}, key, opts);

try {
// ---------------------------------------------------------------- setup: a Logbook with something in it
await go('dm', '&reset=1&dmplan=dungeon-master&demopay=on', 'logbook/book');
await page.evaluate(async (A) => {
  await FogCampaignData.saveMemory(A, { kind: 'event', title: 'The ford at dawn', content: 'The party crossed the river before the bells.', visibility: 'players', status: 'published', imagePath: A + '/players/ford.jpg' });
  await FogCampaignData.saveMemory(A, { kind: 'quote', title: 'Never trust a ferryman', content: 'Never trust a ferryman who smiles.', subject: 'Brienne', visibility: 'players', status: 'published' });
  await FogCampaignData.saveMemory(A, { kind: 'note', title: 'Secret: the lich', content: 'DM only.', visibility: 'dm', status: 'published' });
}, A);
await go('dm', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
check('DM, active campaign, book locked: the binding chooser is the Book tab', await exists('#bo-offer') && !(await exists('.cw-book')) && /Choose your binding/.test(await body()));
check('active campaign: no "Not now" (the end-of-campaign offer is not open)', !(await exists('[data-mm="not-now"]')));
check('no on-site "Print or save as PDF" anywhere', !(await exists('[data-mm="print"]')) && !/Print or save as PDF/.test(await body()));
check('three CSS covers with the campaign name, Leather chosen first', (await page.$$eval('.bo-cov .bo-cover', (e) => e.length)) === 3 && (await page.$eval('.bo-cov.is-on', (e) => e.textContent)).includes('Leather') && (await page.$$eval('.bo-cover-title', (e) => e.every((x) => /Ashen Crown/.test(x.textContent)))));
check('no images used for the covers', (await page.$$eval('.bo-offer img', (e) => e.length)) === 0);
check('prices: digital $9.99, printed $34.99 (digital included)', /\$9\.99/.test(await body()) && /\$34\.99/.test(await body()) && /digital copy is included/i.test(await body()) && !/19\.99|39\.99|14\.99/.test(await body()));

// ---------------------------------------------------------------- the campaign ends
const arch = await page.evaluate((A) => FogCampaignStore.archive(A), A);
check('DM archives the campaign', arch.ok, JSON.stringify(arch));
const notes = await page.evaluate(() => ['dm', 'p1', 'p2'].map((k) => __mock.notifsFor(k).filter((n) => /choose your binding/.test(n.title)).length));
check('archive: one binding notification for each active member (DM and both players)', notes.join() === '1,1,1', notes.join());
check('the notification links to the Logbook\'s book', await page.evaluate(() => __mock.notifsFor('p1').some((n) => /choose your binding/.test(n.title) && /#logbook\/book$/.test(n.link))));
await page.evaluate(async (A) => { await FogCampaignStore.restore(A); await FogCampaignStore.archive(A); }, A);
check('restored and archived again: no second notification', (await page.evaluate(() => __mock.notifsFor('p1').filter((n) => /choose your binding/.test(n.title)).length)) === 1);

// ---------------------------------------------------------------- a player opens the archived campaign
await go('p1', '&dmplan=dungeon-master&demopay=on', 'logbook');
check('archived campaign: the player can still open the Logbook (published memories readable)', /The ford at dawn/.test(await body()) && !/Secret: the lich/.test(await body()));
check('Archive tab: "The campaign has ended" reminder with Choose your binding and Not now', await exists('.bo-ended [data-mm-tab="book"]') && await exists('.bo-ended [data-mm="not-now"]'));
check('the bell received the binding notification', await page.evaluate(() => FogNotifications.list().some((n) => /choose your binding/.test(n.title))));
await shot('reminder-archive-tab-1440');
await page.click('.bo-ended [data-mm-tab="book"]'); await sleep(500);
check('Book tab (archived, no copy): chooser with "The campaign has ended" and Not now; no book content loaded', await exists('#bo-offer [data-mm="not-now"]') && /The campaign has ended/i.test(await body()) && !(await exists('.cw-book')));
check('the reminder banner is not repeated on the Book tab', !(await exists('.bo-ended')));
await page.click('[data-mm="offer"][data-k="cover"][data-v="cloth"]'); await sleep(200);
check('choose Cloth: pressed, the preview shows the cloth binding', await page.$eval('[data-k="cover"][data-v="cloth"]', (b) => b.getAttribute('aria-pressed') === 'true') && await exists('.bo-preview .bo-cover.is-cloth') && /Cloth · Digital copy/.test(await body()));
check('keyboard focus stays on the chosen cover after redraw', await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-v') === 'cloth'));
await page.click('[data-mm="offer"][data-k="format"][data-v="printed"]'); await sleep(200);
check('Printed: honest reason, button disabled (no printing partner connected)', await page.$eval('[data-mm="buy-book"]', (b) => b.disabled) && /no printing and shipping partner is connected/.test(await body()) && /Order the printed book · \$34\.99/.test(await body()));
check('Printed: "everyone" is digital-only (disabled)', await page.$eval('[data-k="who"][data-v="party"]', (b) => b.disabled));
await page.click('[data-mm="offer"][data-k="format"][data-v="digital"]'); await sleep(200);
await page.click('[data-mm="offer"][data-k="who"][data-v="party"]'); await sleep(200);
check('Everyone without a copy: 3 copies × $9.99 = $29.97, no discount', /3 digital copies × \$9\.99/.test(await body()) && /\$29\.97/.test(await body()));
await page.click('[data-mm="offer"][data-k="who"][data-v="me"]'); await sleep(200);
check('Digital, just me: Buy enabled, demo payment explained', await page.$eval('[data-mm="buy-book"]', (b) => !b.disabled) && /Buy the digital copy · \$9\.99/.test(await body()) && /Demo payments are on/.test(await body()));
check('the offer says honestly that screenshots can\'t be fully blocked', /Screenshots can.t be fully blocked/.test(await body()));
check('offer, 1440: no horizontal overflow', (await overflowX()) <= 0, await overflowX());
await shot('offer-archived-p1-1440-dark', true);
await page.click('[data-mm="buy-book"]'); await sleep(300);
const sent = await page.evaluate(() => window.__demoCheckout);
check('Buy: the demo checkout gets this campaign\'s book with the cover and format (the server prices it again)', sent && sent.item.type === 'campaign_book' && sent.item.ref === A && sent.item.options.cover === 'cloth' && sent.item.options.format === 'digital' && sent.item.options.party === false && sent.item.unitCents === 999 && sent.base === 'dashboard.html', JSON.stringify(sent));

// back without the server having recorded anything: nothing unlocks
await go('p1', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
check('before the server records the payment: still the chooser, no copy, no book', await exists('#bo-offer') && !(await exists('[data-mm="open-copy"]')) && !(await exists('.cw-book')));
await page.evaluate(() => { window.__demoCheckout = { item: { type: 'campaign_book', ref: '11111111-1111-4111-8111-111111111111', options: { format: 'digital', cover: 'cloth', party: false } } }; });
const declined = await page.evaluate(() => __mock.completeBookCheckout('decline'));
await go('p1', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
check('a declined (simulated) card records no copy', declined.ok && declined.order.status === 'declined' && !(await exists('[data-mm="open-copy"]')));
await page.evaluate(() => { window.__demoCheckout = { item: { type: 'campaign_book', ref: '11111111-1111-4111-8111-111111111111', options: { format: 'digital', cover: 'cloth', party: false } } }; });
const paid = await page.evaluate(() => __mock.completeBookCheckout('success'));
check('server: 1 digital copy at 999, cloth', paid.ok && paid.order.total === 999 && paid.order.options.cover === 'cloth', JSON.stringify(paid));
await go('p1', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
check('after the server records it: the book opens, "Your copy: Cloth binding, digital", and "Your digital copy"', await exists('.cw-book') && /Your copy: Cloth binding, digital/.test(await body()) && await exists('[data-mm="open-copy"]'));
check('the book never shows DM-only material', !/Secret: the lich/.test(await body()));

// ---------------------------------------------------------------- protection on the site
check('protected: guard, watermark layer, body.bo-protected', await exists('#mm-reader.bo-guard > .bo-mark') && await page.evaluate(() => document.body.classList.contains('bo-protected')));
const wm = await page.$eval('.bo-mark', (e) => decodeURIComponent(getComputedStyle(e).backgroundImage));
check('watermark carries the reader\'s name and the date', /Riley Brook/.test(wm) && new RegExp(String(new Date().getFullYear())).test(wm), wm.slice(0, 200));
check('watermark sits above the text and lets clicks through', await page.$eval('.bo-mark', (e) => getComputedStyle(e).pointerEvents === 'none' && Number(getComputedStyle(e).zIndex) > 0));
check('text selection is off on the book', await page.$eval('#mm-reader', (e) => getComputedStyle(e).userSelect === 'none' || getComputedStyle(e).webkitUserSelect === 'none'));
check('pictures in the book are not draggable', await page.$$eval('#mm-reader img', (imgs) => imgs.length > 0 && imgs.every((i) => i.getAttribute('draggable') === 'false')));
check('context menu on the book is blocked', await page.$eval('#mm-reader .cw-book', (e) => !e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))));
check('Ctrl+P blocked', await blocked('p', { ctrlKey: true }));
check('Cmd+S blocked', await blocked('s', { metaKey: true }));
check('Ctrl+C blocked', await blocked('c', { ctrlKey: true }));
check('a copy event on the book is blocked', await page.$eval('#mm-reader .cw-book p', (e) => !e.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true }))));
check('blocking explains itself (the digital copy can be printed)', /digital copy to print it or save it as a PDF/.test(await page.evaluate(() => document.body.innerText)));
await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await sleep(100);
check('window blur: the book is hidden behind the veil', await exists('#mm-reader.is-veiled') && await page.$eval('#mm-reader .cw-book', (e) => getComputedStyle(e).visibility === 'hidden') && await page.$eval('.bo-veil', (e) => getComputedStyle(e).display !== 'none'));
await shot('book-veiled-on-blur-1440');
await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await sleep(100);
check('focus again: the book comes back', !(await exists('#mm-reader.is-veiled')));
await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(100);
check('tab hidden (visibilitychange): veiled', await exists('#mm-reader.is-veiled'));
await page.evaluate(() => { delete document.visibilityState; window.dispatchEvent(new Event('focus')); }); await sleep(100);
await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keyup', { key: 'PrintScreen', bubbles: true }))); await sleep(100);
check('Print Screen: veiled at once', await exists('#mm-reader.is-veiled'));
await page.click('.bo-veil'); await sleep(100);
check('clicking the veil shows the book again', !(await exists('#mm-reader.is-veiled')));
await shot('book-protected-p1-1440-dark');
await page.emulateMediaType('print');
const printNotice = await page.evaluate(() => getComputedStyle(document.body, '::before').content);
const contentHidden = await page.evaluate(() => [...document.body.children].every((c) => getComputedStyle(c).display === 'none'));
check('print (browser menu): a notice instead of the book', /can.t be printed from the website/.test(printNotice) && contentHidden, printNotice);
await page.emulateMediaType('screen');

// ---------------------------------------------------------------- the digital copy
await page.click('[data-mm="open-copy"]'); await sleep(800);
check('Your digital copy opens (after asking the server again)', await exists('.bo-copy[role="dialog"]') && await page.evaluate(() => document.body.classList.contains('bo-copy-open')));
check('the copy: chosen binding on the cover, no watermark, the buyer\'s name in the footer', await exists('.bo-copy .bo-copy-cover .bo-cover.is-cloth') && !(await exists('.bo-copy .bo-mark')) && /Digital copy for Riley Brook/.test(await page.$eval('.bo-copy-runfoot', (e) => e.textContent)));
check('the copy has the whole book (title page, chapters, quote)', /A chronicle of the campaign/.test(await page.$eval('.bo-copy', (e) => e.innerText)) && /Never trust a ferryman/.test(await page.$eval('.bo-copy', (e) => e.innerText)));
check('in the copy, Ctrl+P is not blocked', !(await blocked('p', { ctrlKey: true })));
await shot('copy-view-p1-1440-dark');
await page.emulateMediaType('print');
const copyPrint = await page.evaluate(() => ({
  copyShown: getComputedStyle(document.querySelector('.bo-copy')).display !== 'none',
  othersHidden: [...document.body.children].filter((c) => !c.classList.contains('bo-copy')).every((c) => getComputedStyle(c).display === 'none'),
  notice: getComputedStyle(document.body, '::before').content,
  toolbar: getComputedStyle(document.querySelector('.bo-copy-top')).display,
  foot: getComputedStyle(document.querySelector('.bo-copy-runfoot')).position,
}));
check('copy prints: the book alone, no notice, no toolbar, the name fixed on every page', copyPrint.copyShown && copyPrint.othersHidden && (copyPrint.notice === 'none' || copyPrint.notice === 'normal') && copyPrint.toolbar === 'none' && copyPrint.foot === 'fixed', JSON.stringify(copyPrint));
await page.pdf({ path: path.join(OUT, 'digital-copy-p1.pdf'), format: 'A4', printBackground: true });
check('the copy saves as a PDF (Chrome\'s print engine)', fs.statSync(path.join(OUT, 'digital-copy-p1.pdf')).size > 20000);
await page.emulateMediaType('screen');
await page.keyboard.press('Escape'); await sleep(200);
check('Escape closes the copy; focus returns to the button', !(await exists('.bo-copy')) && await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-mm') === 'open-copy'));
// the copy is never opened on the page's word alone
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('__mock_cw')); s.bookCopies = []; localStorage.setItem('__mock_cw', JSON.stringify(s)); });
await page.evaluate(() => { __mockInternals.S.bookCopies = []; });
await page.click('[data-mm="open-copy"]'); await sleep(600);
check('server no longer has the copy: it does not open, and says why', !(await exists('.bo-copy')) && /no copy of the book for you/.test(await page.evaluate(() => document.body.innerText)));
// put it back for the rest of the run
await page.evaluate(() => { __mockInternals.S.bookCopies.push({ campaignId: '11111111-1111-4111-8111-111111111111', user: 'u-p1', format: 'digital', cover: 'cloth', by: 'u-p1', at: new Date().toISOString() }); __mockInternals.save(); });

// mobile + light for the reader and the copy
await page.setViewport({ width: 390, height: 844 });
await go('p1', '&dmplan=dungeon-master&demopay=on&theme=light', 'logbook/book');
check('390 Light: protected book, no horizontal overflow', await exists('#mm-reader.bo-guard') && (await overflowX()) <= 0, await overflowX());
await shot('book-protected-p1-390-light');
await page.click('[data-mm="open-copy"]'); await sleep(800);
check('390 Light: the copy view fits', await exists('.bo-copy') && (await page.evaluate(() => document.querySelector('.bo-copy-desk').scrollWidth - document.querySelector('.bo-copy-desk').clientWidth)) <= 0);
await shot('copy-view-p1-390-light');
await page.keyboard.press('Escape');
await page.setViewport({ width: 1440, height: 900 });

// ---------------------------------------------------------------- p2: Not now
await go('p2', '&dmplan=dungeon-master&demopay=on', 'logbook');
check('p2 (no copy): reminder shown', await exists('.bo-ended'));
await page.click('.bo-ended [data-mm="not-now"]'); await sleep(400);
check('Not now: the reminder goes away', !(await exists('.bo-ended')));
await go('p2', '&dmplan=dungeon-master&demopay=on', 'logbook');
check('Not now is remembered by the server', !(await exists('.bo-ended')));
await page.click('[data-mm-tab="book"]'); await sleep(500);
check('after Not now the binding is still available on the Book tab (without Not now)', await exists('#bo-offer') && !(await exists('[data-mm="not-now"]')));
check('p1\'s copy is personal: p2 cannot read the book or open a copy', !(await exists('.cw-book')) && !(await exists('[data-mm="open-copy"]')));
await page.setViewport({ width: 390, height: 844 });
await go('p2', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
check('offer, 390 Dark: no horizontal overflow; covers in three columns', (await overflowX()) <= 0 && (await page.$$eval('.bo-cov', (e) => new Set(e.map((x) => Math.round(x.getBoundingClientRect().top))).size)) === 1, await overflowX());
await shot('offer-p2-390-dark', true);
await go('p2', '&dmplan=dungeon-master&demopay=on&theme=light', 'logbook/book');
check('offer, 390 Light: no horizontal overflow', (await overflowX()) <= 0);
await shot('offer-p2-390-light', true);
await page.setViewport({ width: 1440, height: 900 });
await go('p2', '&dmplan=dungeon-master&demopay=on&theme=light', 'logbook/book');
await shot('offer-p2-1440-light', true);

// ---------------------------------------------------------------- the DM gives copies to everyone without one
await go('dm', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
await page.click('[data-mm="offer"][data-k="cover"][data-v="parchment"]'); await sleep(150);
await page.click('[data-mm="offer"][data-k="who"][data-v="party"]'); await sleep(150);
check('DM: everyone without a copy = DM + p2 = 2 × $9.99 = $19.98', /2 digital copies × \$9\.99/.test(await body()) && /\$19\.98/.test(await body()));
await page.click('[data-mm="buy-book"]'); await sleep(200);
const gift = await page.evaluate(() => __mock.completeBookCheckout('success'));
check('server: the party order covers the DM and p2 (not p1, who has one)', gift.ok && gift.order.quantity === 2 && gift.order.total === 1998 && !gift.order.options.recipients.includes('u-p1'), JSON.stringify(gift));
check('p2 is told about the gift', await page.evaluate(() => __mock.notifsFor('p2').some((n) => /gave you the campaign book/.test(n.title))));
await go('p2', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
check('p2 now reads the book, with "a gift from Morgan Hale" and their own copy', await exists('.cw-book') && /Parchment binding, digital, a gift from Morgan Hale/.test(await body()) && await exists('[data-mm="open-copy"]'));

// ---------------------------------------------------------------- the DM's design workspace: no Print, protected
await go('dm', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
await page.evaluate(async (A) => { await FogCampaignStore.restore(A); }, A);
await go('dm', '&dmplan=dungeon-master&demopay=on', 'logbook/book');
check('active again: DM (with a copy) reads the book and can edit it', await exists('.cw-book') && await exists('[data-mm="edit-book"]'));
check('everyone has a copy: no "More copies" (nothing left to buy)', !(await exists('[data-mm="choose-binding"]')));
await page.click('[data-mm="edit-book"]'); await sleep(500);
check('editor: no Print button', await exists('.bke-ws') && !(await exists('[data-bke="print"]')));
check('editor: the page is watermarked and protected but still editable', await exists('.bke-sheet.bo-guard.is-editable > .bo-mark') && await page.$eval('.bke-page', (e) => e.getAttribute('contenteditable') === 'true'));
check('editor: Ctrl+P blocked, Ctrl+C allowed inside the page being edited', await page.evaluate(() => {
  const p = document.querySelector('.bke-page'); p.focus();
  const pr = !p.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true }));
  const cp = !p.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }));
  return pr && !cp;
}));
await page.emulateMediaType('print');
check('editor: printing shows the notice', /can.t be printed/.test(await page.evaluate(() => getComputedStyle(document.body, '::before').content)));
await page.emulateMediaType('screen');
await shot('editor-protected-dm-1440');
await page.click('[data-bke="cancel"]'); await sleep(300);

// ---------------------------------------------------------------- top plan: everyone reads it; buying stays personal
await go('p1', '&reset=1&dmplan=fogger-of-the-dragons&demopay=on', 'logbook/book');
check('top plan: the book is readable without a copy, protected', await exists('.cw-book') && await exists('#mm-reader.bo-guard') && /Included with the Dungeon Master.s plan/.test(await body()));
check('top plan, no copy: "Choose your binding" (secondary), no "Your digital copy"', await exists('.cw-book-bar [data-mm="choose-binding"].btn-secondary') && !(await exists('[data-mm="open-copy"]')));
await page.click('[data-mm="choose-binding"]'); await sleep(300);
check('Choose your binding opens the chooser above the book (Close, no Not now while active)', await exists('#mm-binding-slot #bo-offer [data-mm="close-binding"]') && !(await exists('[data-mm="not-now"]')));
await shot('book-with-chooser-top-plan-1440-dark', true);
await page.click('[data-mm="close-binding"]'); await sleep(200);
check('Close folds it away', !(await exists('#bo-offer')));

// ---------------------------------------------------------------- honest disabled states
await go('p1', '&reset=1&dmplan=dungeon-master&demopay=on&bookpricing=1', 'logbook/book');
check('server without binding prices: Buy disabled, says checkout isn\'t open', await page.$eval('[data-mm="buy-book"]', (b) => b.disabled) && /isn.t open on the server yet/.test(await body()));
await go('p1', '&dmplan=dungeon-master', 'logbook/book');
check('payments off: Buy disabled, says payments aren\'t switched on', await page.$eval('[data-mm="buy-book"]', (b) => b.disabled) && /aren.t switched on/.test(await body()));
await go('p1', '&dmplan=dungeon-master&pay=on', 'logbook/book');
check('live provider (not wired for bindings): Buy disabled, says why, nothing is sent', await page.$eval('[data-mm="buy-book"]', (b) => b.disabled) && /payment provider yet/.test(await body()) && !(await page.evaluate(() => window.__bought)));
await go('p1', '&dmplan=warlord&demopay=on', 'logbook/book');
check('DM on the free plan: Buy disabled, needs the Logbook', await page.$eval('[data-mm="buy-book"]', (b) => b.disabled) && /needs the Logbook/.test(await body()));
await go('p1', '&dmplan=dungeon-master&demopay=on&printready=on', 'logbook/book');
await page.click('[data-mm="offer"][data-k="format"][data-v="printed"]'); await sleep(200);
check('with a printing partner: the printed copy can be ordered ($34.99)', await page.$eval('[data-mm="buy-book"]', (b) => !b.disabled) && /Order the printed book · \$34\.99/.test(await body()) && !/Not available yet/.test(await body()));

// ---------------------------------------------------------------- leaving the Logbook
await go('p1', '&dmplan=fogger-of-the-dragons', 'logbook/book');
await page.evaluate(() => { location.hash = '#overview'; }); await sleep(900);
check('leaving the Logbook removes the protection (other pages print and copy normally)', !(await page.evaluate(() => document.body.classList.contains('bo-protected'))) && !(await blocked('c', { ctrlKey: true })));
await go('dm', '&dmplan=fogger-of-the-dragons', 'overview');
await page.evaluate(async (A) => { await FogCampaignStore.archive(A); }, A);
await go('p1', '&dmplan=fogger-of-the-dragons', 'overview');
check('archived campaign Overview: links to "choose your binding" in the Logbook', await exists('#campaign-content a[href="#logbook/book"]') && /choose your binding/.test(await body()));
} catch (e) { check('the run itself (a step threw)', false, e.message); }

console.log(results.map((r) => r.join(' ')).join('\n'));
console.log('\nFAILS:', results.filter((r) => r[0] === 'FAIL').length, '/', results.length);
console.log('JS ERRORS:', errors.filter((e) => !/^404:|Failed to load resource/.test(e)));
console.log('404s:', [...new Set(errors.filter((e) => /^404:/.test(e)))].slice(0, 8));
console.log('Screenshots:', OUT);
await browser.close();
if (results.some((r) => r[0] === 'FAIL')) process.exitCode = 1;
