/** Browser test (see lib.mjs for setup): Marketplace, cart, demo checkout and the test-tier switch, on the characters harness
 * with the in-memory marketplace (tests/ui/mock-marketplace.js, same rules as the migration). */
import { open, BASE, SHOTS } from './lib.mjs';
const { browser, page, errors } = await open({ w: 1366, h: 900 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (name, cond, extra = '') => res.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra).slice(0, 400)]);
const run = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (crashed)', false, e.stack || e.message); } };
const outbound = [];
page.on('request', (r) => { if (/lemonsqueezy\.com|stripe\.com|paddle\.com|\/functions\/v1\/|generativelanguage/i.test(r.url())) outbound.push(r.url()); });
page.on('console', (m) => { const t = m.text(); if (/4242|4000000000000002/.test(t)) outbound.push('console leaked card: ' + t); });

const H = (as, hash, extra = '') => `${BASE}/tests/ui/characters-harness.html?mock=adventures&mock=homebrew&market=1&as=${as}${extra}${hash}`;
async function go(as, hash, extra = '') {
  await page.goto('about:blank');
  await page.goto(H(as, hash, extra), { waitUntil: 'load' });
  await page.waitForFunction(() => window.__harnessReady > 0, { timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('#mk-root .mk-spin, #bl-body:empty'), { timeout: 10000 }).catch(() => {});
  await sleep(400);
}
const txt = (sel) => page.$eval(sel, (e) => e.innerText);
const tap = (sel) => page.$eval(sel, (b) => b.click());
const state = () => page.evaluate(() => window.__market.state());
const cartItems = () => page.evaluate(() => FogCart.items());
// Listings already in the database. The app can no longer create or edit them (owner decision, 2026-12-06), so the test
// writes them the way the old editor did: straight through the (mock) database client, signed in as their creator.
const seedListing = (fields, opts = {}) => page.evaluate(async (fields, opts) => {
  const c = FogSupabase.client;
  const me = FogAccount.getAccount().id;
  const ins = await c.from('marketplace_listings').insert(Object.assign({ rights_confirmed: true }, fields)).select('*').single();
  if (ins.error) throw new Error(ins.error.message);
  const id = ins.data.id;
  if (opts.file) {
    const type = opts.file.endsWith('.md') ? 'text/markdown' : 'application/pdf';
    const path = me + '/' + id + '/files/' + Date.now().toString(36) + '.' + opts.file.split('.').pop();
    const up = await c.storage.from('marketplace').upload(path, new File(['%PDF'], opts.file, { type }), { contentType: type, upsert: false });
    if (up.error) throw new Error(up.error.message);
    const u = await c.from('marketplace_listings').update({ files: [{ path, name: opts.file, size: 4, type }] }).eq('id', id).select('*');
    if (u.error) throw new Error(u.error.message);
  }
  let review = null;
  if (opts.submit) {
    const r = await c.rpc('submit_listing', { p_id: id });
    if (r.error) throw new Error(r.error.message);
    if (opts.review) review = await FogMarket.requestAiReview(id); // what the old submit started in the background
  }
  return { id, review };
}, fields, opts);

await run('store', async () => {
  await go('buyer', '#marketplace', '&mreset=1');
  await page.evaluate(() => { Object.keys(localStorage).filter((k) => k.startsWith('fog_cart_v1_')).forEach((k) => localStorage.removeItem(k)); sessionStorage.clear(); });
  await go('buyer', '#marketplace');
  check('Store: 28 products with photo, type, name, price and both actions', (await page.$$('.mk-product')).length === 28 && /\$12\.99/.test(await txt('#mk-store-grid')) && (await page.$$('[data-mk="buy-store"]')).length === 28);
  check('Store: every product shows its own photo (no reused photo, no drawn stand-in)', await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('.mk-product img.mk-photo')];
    imgs.forEach((i) => { i.loading = 'eager'; }); // lazy images below the fold never load in a headless page
    await Promise.all(imgs.map((i) => i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; setTimeout(ok, 8000); })));
    return imgs.length === 28 && imgs.every((i) => i.naturalWidth > 100) && new Set(imgs.map((i) => i.src)).size === 28 && !document.querySelector('.mk-product .mk-print');
  }));
  check('Store: says nothing is charged or shipped; only categories that have products', /Nothing is charged or shipped/.test(await txt('.mk-banner')) && !(await page.$('[data-mk-cat="books"]')));
  await tap('[data-mk-cat="clothing"]'); await sleep(150);
  check('Store: category filter', (await page.$$('.mk-product')).length === 5);
  await tap('[data-mk-type="Cap"]'); await sleep(150);
  check('Store: type filter inside the category', (await page.$$('.mk-product')).length === 2);
  await tap('[data-mk="store-clear"]'); await sleep(150);
  await page.select('#mk-store-sort', 'price-desc'); await sleep(150);
  check('Store: sort by price', /Carved Wooden DM Screen/.test(await page.$eval('.mk-product .mk-card-title', (e) => e.innerText)));
  await page.select('#mk-store-sort', 'featured');
  await page.type('#mk-store-q', 'neoprene'); await sleep(150);
  check('Store: search also matches product details', (await page.$$('.mk-product')).length === 1);
  await page.$eval('#mk-store-q', (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await tap('[data-mk="product"][data-sku="tee-dad-stat-block"]'); await sleep(300);
  check('Store: product details modal with size and quantity', await page.$('dialog.mk-modal [name=choice]') !== null && /DAD Stat Block/.test(await txt('dialog.mk-modal')));
  check('Store: the details show the product photo and say checkout is simulated', await page.$('dialog.mk-modal .mk-detail-photo img.mk-photo') !== null && /checkout is simulated/.test(await txt('dialog.mk-modal .mk-fine')));
  await page.select('dialog.mk-modal [name=choice]', 'XL');
  await page.$eval('dialog.mk-modal [name=qty]', (e) => { e.value = '2'; });
  await tap('dialog.mk-modal [data-act="add"]'); await sleep(300);
  let c = await cartItems();
  check('Cart: added with the chosen size and quantity', c.length === 1 && c[0].quantity === 2 && c[0].options.size === 'XL', JSON.stringify(c));
  await tap('[data-mk="add-store"][data-sku="mug-dragon-egg"]'); await sleep(200);
  await tap('[data-mk="add-store"][data-sku="mug-dragon-egg"]'); await sleep(200);
  c = await cartItems();
  check('Cart: adding again increases the quantity', c.find((i) => i.ref === 'mug-dragon-egg').quantity === 2);
  await go('buyer', '#marketplace/cart');
  check('Cart: persists across pages and reloads', (await page.$$('.mk-cart-row')).length === 2);
  check('Cart: store items show their product photo', (await page.$$('.mk-cart-row .mk-thumb img')).length === 2);
  check('Cart: subtotal', /\$105\.96/.test(await txt('.mk-sum')), await txt('.mk-sum'));
  await tap('[data-mk="qty"][data-k="store:mug-dragon-egg"][data-d="-1"]'); await sleep(200);
  check('Cart: change quantity', (await cartItems()).find((i) => i.ref === 'mug-dragon-egg').quantity === 1 && /\$75\.97/.test(await txt('.mk-sum')));
  await tap('[data-mk="rm-cart"][data-k="store:mug-dragon-egg"]'); await sleep(200);
  check('Cart: remove', (await page.$$('.mk-cart-row')).length === 1);
});

await run('originals', async () => {
  await go('buyer', '#marketplace/originals');
  const free = await page.evaluate(() => FogMarket.originals().length);
  const premium = await page.evaluate(async () => (await FogMarket.officialListings()).listings.length);
  check('Originals: every free and Premium Original is shown and labelled', free >= 20 && premium >= 1 && (await page.$$('.mk-orig')).length === free + premium &&
    (await page.$$('.mk-orig .mk-price.is-free')).length === free && (await page.$$('.mk-orig.is-paid .mk-orig-badge.is-premium')).length === premium && /written by the Fog of the Dragon team/.test(await txt('.mk-orig-banner')));
  await tap('[data-mk-otype="map"]'); await sleep(150);
  check('Originals: type filter (maps carry real map images)', (await page.$$('.mk-orig')).length === 2 && (await page.$$('.mk-orig .mk-orig-media.is-image img')).length === 2);
  await go('buyer', '#marketplace/original/fod-mistscale-wyrm');
  check('Originals: detail page previews the full stat block', /Legendary Actions/.test(await txt('.mk-orig-includes')) && /Challenge Rating/.test(await txt('.mk-orig-includes')));
  await tap('[data-mk="add-original"]'); await sleep(1500);
  const hb = await page.evaluate(async () => (await FogHomebrewStore.list()).entries.filter((e) => e.data.source && e.data.source.listingId === 'fod-mistscale-wyrm'));
  check('Originals: "Add to my Homebrew" copies it into Homebrew, marked with its origin', hb.length === 1 && hb[0].kind === 'monster' && /In your Homebrew/.test(await txt('.mk-orig-page')));
  await go('buyer', '#grimoire');
  check('Originals: the entry appears in the Homebrew tab with the Marketplace tag', /Mistscale Wyrm/.test(await txt('body')) && (await page.$$('.hb-tag-marketplace')).length >= 1);
});

await run('checkout', async () => {
  await go('buyer', '#marketplace/checkout');
  check('Checkout: order summary with images and prices', (await page.$$('.mk-sum-items li')).length === 1 && await page.$('.mk-sum-items .mk-thumb img[src*="Assets/Pictures/store/tee-dad-stat-block.webp"]') !== null && /\$45\.98/.test(await txt('.mk-sum')));
  check('Checkout: payment clearly labelled as a demo', /DEMO — NO REAL PAYMENT/.test(await txt('.mk-demo-pay')) && (await page.$$('[data-mk="testcard"]')).length === 2);
  await page.type('[name=country]', 'Portugal'); await page.type('[name=city]', 'Lisbon'); await page.type('[name=address]', '1 Dragon Way');
  await page.type('[name=cardNumber]', '5555 5555 5555 4444'); await page.type('[name=exp]', '12/30'); await page.type('[name=cvc]', '123');
  await tap('#mk-pay'); await sleep(400);
  check('Checkout: a card that isn’t a test card is refused and cleared, nothing sent', /Only the demo test cards/.test(await txt('.mk-form-error')) && (await page.$eval('[name=cardNumber]', (e) => e.value)) === '' && (await state()).orders.length === 0);
  await tap('[data-mk="testcard"].is-decline');
  await tap('#mk-pay'); await sleep(700);
  check('Checkout: simulated decline shows an error and keeps the cart', /declined/i.test(await txt('.mk-form-error')) && (await cartItems()).length === 1);
  let s = await state();
  check('Checkout: the declined order is recorded as declined; no card data stored', s.orders.length === 1 && s.orders[0].status === 'declined' && !JSON.stringify(s.orders[0]).includes('4000000000000002') && !JSON.stringify(s.orders[0]).includes('cvc'), JSON.stringify(s.orders));
  await tap('[data-mk="testcard"]:not(.is-decline)');
  await tap('#mk-pay'); await sleep(900);
  check('Checkout: retry with the success card → confirmation page with reference', /Thank you/.test(await txt('.mk-confirm')) && /FOD-\d{6}-[A-Z0-9]{6}/.test(await txt('.mk-ref')) && /Demo payment — no money moved/i.test(await txt('.mk-confirm')), await txt('#mk-view'));
  check('Checkout: cart emptied after the purchase', (await cartItems()).length === 0);
  check('Checkout: merchandise marked as not shipped', /Not shipped \(demo store\)/.test(await txt('.mk-confirm')));
  await go('buyer', '#marketplace/orders');
  check('Orders: history shows the paid order and the declined attempt as one order', (await page.$$('.mk-myrow')).length === 1 && /Paid/.test(await txt('.mk-mylist')) && /demo payment/.test(await txt('.mk-mylist')));
  // buy now does not touch the cart
  await go('buyer', '#marketplace');
  await tap('[data-mk="add-store"][data-sku="d20-led-light-up"]'); await sleep(150);
  await tap('[data-mk="buy-store"][data-sku="cap-i-had-a-plan"]'); await sleep(700);
  check('Buy now: straight to checkout with just that item', /#marketplace\/checkout/.test(page.url()) && (await page.$$('.mk-sum-items li')).length === 1 && /I Had a Plan Cap/.test(await txt('.mk-sum-items')));
  await page.type('[name=country]', 'PT'); await page.type('[name=city]', 'Porto'); await page.type('[name=address]', '2 Rua');
  await tap('[data-mk="testcard"]:not(.is-decline)'); await tap('#mk-pay'); await sleep(900);
  check('Buy now: the cart still has the other item', (await cartItems()).length === 1 && (await cartItems())[0].ref === 'd20-led-light-up');
  await go('buyer', '#marketplace/checkout', '&demopay=0');
  check('Checkout: says plainly when demo payments are switched off', /switched off/.test(await txt('.mk-sum')));
});

let paidId;
let freeId;
await run('creator-removed', async () => {
  await page.evaluate(() => { localStorage.removeItem('__mock_adventures'); });
  await go('creator', '#marketplace/community');
  check('No creator entry points: no Creator tab, no Creator Studio or Become a Creator button, no creators.html link',
    !(await page.$('a[href="#marketplace/creator"], a[href="#marketplace/new"], a[href*="creators.html"], .mk-studio-btn')) && !/Creator Studio|Become a Creator/.test(await txt('#mk-root')));
  for (const h of ['#marketplace/creator', '#marketplace/new', '#marketplace/edit/anything']) {
    await go('creator', h);
    check('Old link ' + h + ' opens Community with a short note (no editor)', !(await page.$('#mk-ed, .mk-editor, [name=title]')) &&
      /can no longer be created or edited/.test(await txt('#mk-note')) && (await page.$eval('.mk-tab.is-active', (e) => e.getAttribute('href'))) === '#marketplace/community', await txt('#mk-root'));
  }
  // Two listings that were already in the database (made with the old editor): a paid adventure and a free map, both submitted.
  const adv = await page.evaluate(async () => { const a = await FogAdventureStore.create({ title: 'The Sunken Bell' }); const x = a.adventure; x.content.chapters.push(FogAdventureModel.newChapter('Act I')); await FogAdventureStore.save(x); const g = await FogAdventureStore.get(x.id); const c = JSON.parse(JSON.stringify(g.adventure)); ['id', 'version', 'createdAt', 'updatedAt', 'chapterCount', 'sectionCount', 'campaigns'].forEach((k) => delete c[k]); c.status = 'draft'; return c; });
  paidId = (await seedListing({ kind: 'adventure', title: 'The Sunken Bell', summary: 'A drowned-village mystery for levels 3–5.', description: 'A complete three-act adventure: a cursed bell, a lying mayor and a hag under the lake.', price_cents: 600, level_min: 3, level_max: 5, tags: ['mystery', 'horror', 'lake'], content: adv, content_kind: 'adventure' }, { submit: true })).id;
  freeId = (await seedListing({ kind: 'map', title: 'Goblin Ambush Map', description: 'A battle map of a rope bridge for a goblin ambush.' }, { file: 'map.pdf', submit: true })).id;
  await go('creator', '#marketplace/listing/' + paidId);
  check('The creator\'s own listing is read-only (no Edit button)', !(await page.$('a[href^="#marketplace/edit/"]')) && /Your listing/.test(await txt('.mk-page')) && /Pending review/.test(await txt('.mk-banner')));
  await go('buyer', '#marketplace/community');
  check('Community: pending listings are not public', /No community content yet/.test(await txt('#mk-view')));
  check('Community (empty): no "Create a listing" button', !(await page.$('a[href="#marketplace/creator"]')) && !/Create a listing|Creator tab/.test(await txt('#mk-view')));
});

await run('moderation', async () => {
  await go('buyer', '#marketplace/moderation');
  check('Moderation: not for ordinary users', /Only marketplace moderators/.test(await txt('#mk-view')) && !(await page.$('a[href="#marketplace/moderation"]')));
  await go('mod', '#marketplace/moderation');
  check('Moderation: the queue lists both', (await page.$$('.mk-myrow')).length === 2);
  await go('mod', '#marketplace/listing/' + paidId);
  await tap('[data-mk="mod"][data-decision="reject"]'); await sleep(400);
  check('Moderation: rejecting needs a reason', /why/.test(await txt('#mk-note')));
  await page.type('#mk-mod-note', 'Please add the attribution if any SRD monsters are used.');
  await tap('[data-mk="mod"][data-decision="reject"]'); await sleep(500);
  let s = await state();
  check('Moderation: rejected and the creator is told why', s.listings.find((l) => l.id === paidId).status === 'rejected' && s.notifs.some((n) => /Changes needed/.test(n.title)));
  await go('creator', '#marketplace/listing/' + paidId);
  check('Creator: the listing page shows it was not approved, with the moderator’s note (and no way to edit it)', /Not approved/.test(await txt('.mk-banner')) && /attribution/.test(await txt('.mk-banner')) && !(await page.$('a[href^="#marketplace/edit/"]')));
  await page.evaluate((id) => FogSupabase.client.rpc('submit_listing', { p_id: id }), paidId); // resubmitted in the database (no app path any more)
  for (const id of [paidId, freeId]) { await go('mod', '#marketplace/listing/' + id); await tap('[data-mk="mod"][data-decision="approve"]'); await sleep(500); }
  s = await state();
  check('Moderation: approved → published', s.listings.every((l) => l.status === 'published'));
});

await run('community', async () => {
  await go('buyer', '#marketplace/community');
  check('Community: published listings with creator, type, price and tags', (await page.$$('.mk-listing')).length === 2 && /by Mira Quill/.test(await txt('#mk-list-grid')) && /\$6\.00/.test(await txt('#mk-list-grid')) && /Free/.test(await txt('#mk-list-grid')) && /#mystery/.test(await txt('#mk-list-grid')));
  check('Community: not-endorsed disclaimer', /doesn.t endorse/.test(await txt('.mk-disclaimer')));
  await page.select('[data-cf="paid"]', 'free'); await sleep(150);
  check('Filter: free only', (await page.$$('.mk-listing')).length === 1);
  await page.select('[data-cf="paid"]', ''); await page.select('[data-cf="kind"]', 'g:adventure'); await sleep(150);
  check('Filter: adventure content', (await page.$$('.mk-listing')).length === 1);
  await page.select('[data-cf="kind"]', ''); await page.select('[data-cf="level"]', '8'); await sleep(150);
  check('Filter: party level 8 excludes the level 3–5 adventure', (await page.$$('.mk-listing')).length === 1);
  await tap('[data-mk="cf-clear"]'); await sleep(150);
  await page.type('[data-cf="min"]', '5'); await sleep(150);
  check('Filter: price range', (await page.$$('.mk-listing')).length === 1);
  await tap('[data-mk="cf-clear"]');
  await page.type('[data-cf="creator"]', 'mira'); await sleep(150);
  check('Filter: creator', (await page.$$('.mk-listing')).length === 2);
  await page.type('[data-cf="q"]', 'goblin'); await sleep(150);
  check('Search', (await page.$$('.mk-listing')).length === 1);
  // free → library
  await go('buyer', '#marketplace/listing/' + freeId);
  check('Listing page: what’s included, license, source, report', /map\.pdf/.test(await txt('.mk-included')) && /License/i.test(await txt('.mk-facts')) && await page.$('[data-mk="report"]') !== null, await txt('.mk-page'));
  await tap('[data-mk="claim"]'); await sleep(700);
  check('Free listing: added to the library', /In your library/.test(await txt('.mk-page')));
  // paid → cart → checkout → library → import
  await go('buyer', '#marketplace/listing/' + paidId);
  check('Paid listing: no access before buying', !(await page.evaluate(async (id) => (await FogMarket.content(id)).ok, paidId)));
  await tap('[data-mk="add-listing"]'); await sleep(300);
  await go('buyer', '#marketplace/checkout');
  await page.type('[name=country]', 'PT'); await page.type('[name=city]', 'Lisbon'); await page.type('[name=address]', '1 Way');
  await tap('[data-mk="testcard"]:not(.is-decline)'); await tap('#mk-pay'); await sleep(1000);
  check('Paid listing: checkout completes (with the D20 from the cart too)', /Thank you/.test(await txt('.mk-confirm')) && /The Sunken Bell/.test(await txt('.mk-confirm')) && /In your library/.test(await txt('.mk-confirm')));
  await go('buyer', '#marketplace/library');
  check('Library: both items, with downloads and import', (await page.$$('.mk-myrow')).length === 2 && /map\.pdf/.test(await txt('.mk-mylist')) && await page.$('[data-mk="import"]') !== null);
  page.once('dialog', (d) => d.dismiss());
  await tap('[data-mk="import"]'); await sleep(1200);
  const advs = await page.evaluate(() => JSON.parse(localStorage.getItem('__mock_adventures') || '[]').map((a) => a.title));
  // The creator's own adventure, the copy the order page adds once after payment, and the one from this button.
  check('Library: “Add to my Adventures” creates a copy in the buyer’s Adventures', advs.filter((t) => t === 'The Sunken Bell').length === 3, advs.join('|'));
});

await run('ownership', async () => {
  // The database rules still protect old listings from other users, whatever the app offers.
  await go('buyer', '#marketplace/listing/' + paidId);
  const direct = await page.evaluate((id) => FogSupabase.client.from('marketplace_listings').update({ title: 'Hijacked' }).eq('id', id).select('*'), paidId);
  check('Another user can’t change it directly', (!direct.data || !direct.data.length) && (await state()).listings.find((l) => l.id === paidId).title === 'The Sunken Bell');
  const del = await page.evaluate((id) => FogSupabase.client.from('marketplace_listings').delete().eq('id', id).select('id'), paidId);
  check('Another user can’t delete it', !del.data || !del.data.length);
  const st = await page.evaluate((id) => FogSupabase.client.rpc('remove_listing', { p_id: id, p_reason: '' }), paidId);
  check('Another user can’t remove it', !!st.error);
  check('The app has no listing-editing functions any more', await page.evaluate(() => ['create', 'save', 'submit', 'withdraw', 'remove', 'deleteDraft', 'upload', 'mine', 'stats'].every((k) => !(k in FogMarket))));
  await tap('[data-mk="report"]'); await sleep(300);
  await page.select('dialog [name=reason]', 'copyright');
  await tap('dialog button[type=submit]'); await sleep(500);
  check('Report: sent', (await state()).reports.length === 1 && /moderator will look/.test(await txt('#mk-note')));
  await go('creator', '#marketplace/community');
  await page.evaluate((id) => FogSupabase.client.rpc('remove_listing', { p_id: id, p_reason: '' }), freeId); // removed in the database
  check('Removed listing: marked removed', (await state()).listings.find((l) => l.id === freeId).status === 'removed');
  await go('buyer', '#marketplace/library');
  check('Removed listing: buyers keep it', /no longer listed \(you keep it\)/.test(await txt('.mk-mylist')));
});

await run('tiers', async () => {
  await go('buyer', '#billing');
  await sleep(500);
  check('Tier simulator: hidden from ordinary users', !(await page.$('#bl-tiers')));
  const sneaky = await page.evaluate(() => FogSupabase.client.rpc('demo_set_plan', { p_plan: 'fogger-of-the-dragons' }));
  check('Tier simulator: an ordinary user calling it directly is refused', !!sneaky.error && /test owners/.test(sneaky.error.message));
  const planBuy = await page.evaluate(() => FogSupabase.client.rpc('create_order', { p_items: [{ type: 'plan', ref: 'plan_dm_monthly' }], p_customer: {} }));
  check('Plans: while demo payments are on, an ordinary user can order a plan (2026-11-28)', !planBuy.error, planBuy.error && planBuy.error.message);
  await go('tester', '#billing');
  await page.waitForSelector('#bl-tiers', { timeout: 5000 });
  check('Tier simulator: shown to the test owner with the feature table', (await page.$$('[data-bl-tier]')).length === 3 && /Foggie\+ and Campaign Foggy/.test(await txt('#bl-tiers')));
  await tap('[data-bl-tier="fogger-of-the-dragons"]'); await sleep(800);
  check('Tier simulator: switches the plan and says a demo tier is active', /Demo tier active/.test(await txt('#bl-tiers')) && (await page.evaluate(() => FogAccount.getPlan().id)) === 'fogger-of-the-dragons');
  await tap('[data-bl-tier="warlord"]'); await sleep(800);
  check('Tier simulator: back to the free plan', (await page.evaluate(() => FogAccount.getPlan().id)) === 'warlord' && !(await page.$('.bl-demo-active')));
  await page.screenshot({ path: SHOTS + '/tiers.png', fullPage: true });
});

await run('upgrade-demo', async () => {
  const fogger = (view) => page.evaluateHandle((view) => [...document.querySelectorAll('#' + view + ' .card-btn')].find((b) => { let c = b.parentElement; while (c && !c.querySelector('.plan-name')) c = c.parentElement; return c && c.querySelector('.plan-name').textContent.trim() === 'Fogger of the Dragons'; }), view);
  await go('buyer', '#upgrade');
  await page.waitForSelector('#monthlyView .card-btn', { timeout: 8000 }); await sleep(400);
  await (await fogger('monthlyView')).evaluate((b) => b.click()); await sleep(600);
  check('Upgrade (ordinary user, demo payments on): explains only test owners can buy plans', /only configured test owners/.test(await txt('.upgrade-status')) && !/#marketplace\/checkout/.test(page.url()));
  await go('tester', '#upgrade');
  await page.waitForSelector('#monthlyView .card-btn', { timeout: 8000 }); await sleep(400);
  await (await fogger('monthlyView')).evaluate((b) => b.click()); await sleep(900);
  check('Upgrade (test owner): Fogger goes to the demo checkout with the right price', /#marketplace\/checkout/.test(page.url()) && /Fogger of the Dragons \(monthly\)/.test(await txt('.mk-sum')) && /\$5\.99/.test(await txt('.mk-sum')));
  await page.type('[name=country]', 'PT');
  await tap('[data-mk="testcard"]:not(.is-decline)'); await tap('#mk-pay'); await sleep(1000);
  check('Upgrade (test owner): the demo payment completes and the plan is now Fogger of the Dragons', /Thank you/.test(await txt('.mk-confirm')) && (await page.evaluate(() => FogAccount.getPlan().id)) === 'fogger-of-the-dragons');
  await go('tester', '#upgrade');
  await page.waitForSelector('#monthlyView .card-btn', { timeout: 8000 }); await sleep(400);
  check('Upgrade: the Fogger card now says it is the current plan', /Your Current Plan/.test(await (await fogger('monthlyView')).evaluate((b) => b.textContent)));
  await page.evaluate(() => FogSupabase.client.rpc('demo_set_plan', { p_plan: 'warlord' }));
  await go('tester', '#upgrade', '&demopay=0');
  await page.waitForSelector('#monthlyView .card-btn', { timeout: 8000 }); await sleep(400);
  await (await fogger('yearlyView')).evaluate((b) => b.click()); await sleep(600);
  check('Upgrade (test owner, demo payments off): says how to switch them on', /demo payments are switched off/.test(await txt('.upgrade-status')));
});

await run('ai-review', async () => {
  // Listings already waiting in the database (submitted before listing creation was removed) still go through the reviewer.
  const submitNew = (title) => seedListing({ kind: 'encounter', title, description: 'An original encounter in a misty bog, in three phases.' }, { file: 'notes.md', submit: true, review: true });
  const L = (id) => state().then((s) => s.listings.find((l) => l.id === id));

  await go('creator', '#marketplace/community', '&review=ai_assist');
  const a = await submitNew('Bog Witch Lair');
  check('AI review (assist): the reviewer runs; the creator gets no verdict details; the listing waits for a moderator', a.review.ok && a.review.reviewed && !a.review.review && (await L(a.id)).status === 'pending_review');
  check('AI review: creators can’t read verdicts', (await page.evaluate(() => FogSupabase.client.from('marketplace_ai_reviews').select('*').then((r) => r.data.length))) === 0);
  const bad = await submitNew('Copy of a Lost Mine');
  await go('mod', '#marketplace/moderation');
  check('AI review: the queue shows Gemini’s suggestion per listing', /Gemini suggests: publish · Low risk/.test(await txt('#mk-view')) && /Gemini suggests: reject · High risk/.test(await txt('#mk-view')));
  await go('mod', '#marketplace/listing/' + a.id);
  await page.waitForSelector('#mk-ai .mk-ai', { timeout: 5000 }).catch(() => {});
  check('AI review: the moderator sees the verdict, the risk and what was checked', /Gemini suggests: publish/.test(await txt('#mk-ai')) && /Low risk/.test(await txt('#mk-ai')) && /Checked: listing text/.test(await txt('#mk-ai')));
  await go('mod', '#marketplace/listing/' + bad.id);
  await page.waitForSelector('#mk-ai .mk-ai', { timeout: 5000 }).catch(() => {});
  check('AI review: problems are listed with a suggested note', /copied/.test(await txt('#mk-ai')) && /Read-aloud text matches/.test(await txt('#mk-ai .mk-ai-reasons')));
  await tap('[data-mk="ai-use-note"]');
  check('AI review: “Use this note” fills the note to the creator', /replace the copied read-aloud text/.test(await page.$eval('#mk-mod-note', (t) => t.value)));
  check('AI review: the human still decides (the bad listing is not rejected by itself)', (await L(bad.id)).status === 'pending_review');
  await tap('[data-mk="mod"][data-decision="reject"]'); await sleep(500);
  check('AI review: the moderator rejects with the suggested note', (await L(bad.id)).status === 'rejected' && /replace the copied/.test((await L(bad.id)).moderation_note));
  await go('mod', '#marketplace/listing/' + a.id, '&aikey=0');
  await page.waitForSelector('#mk-ai .mk-ai', { timeout: 5000 }).catch(() => {});
  await tap('[data-mk="ai-again"]'); await sleep(700);
  check('AI review: “Ask Gemini again” without a key on the server explains it', /no Gemini key on the server/.test(await txt('#mk-ai')));

  await go('creator', '#marketplace/community', '&review=ai_auto');
  const auto = await submitNew('Lantern Festival Night');
  const unsure = await submitNew('Unsure Tomb');
  const s = await state();
  check('AI review (auto): a low-risk approval of a fully checked listing is published automatically, and the creator is told', auto.review.autoPublished === true && (await L(auto.id)).status === 'published' && s.notifs.some((n) => n.user === s.listings.find((l) => l.id === auto.id).creator_id && /Published: Lantern Festival Night/.test(n.title)));
  check('AI review (auto): an unsure verdict (something not checked) waits for a moderator', unsure.review.autoPublished === false && (await L(unsure.id)).status === 'pending_review');
  await go('creator', '#marketplace/community', '&review=manual');
  const man = await submitNew('Manual Mode Shrine');
  check('AI review (manual): nothing is sent to Gemini', man.review.ok && man.review.reviewed === false && (await L(man.id)).status === 'pending_review');
  // leave the shared state as the later checks expect
  await page.evaluate((ids) => { const S = window.__market.state(); S.listings = S.listings.filter((l) => !ids.includes(l.id)); S.aiReviews = []; window.__market.setReviewMode('ai_assist'); }, [a.id, bad.id, auto.id, unsure.id, man.id]);
});

await run('visual', async () => {
  for (const theme of ['', '&theme=light']) {
    await go('buyer', '#marketplace', theme); await page.screenshot({ path: SHOTS + '/mk-store' + (theme ? '-light' : '') + '.png', fullPage: true });
    await go('buyer', '#marketplace/community', theme); await page.screenshot({ path: SHOTS + '/mk-community' + (theme ? '-light' : '') + '.png', fullPage: true });
  }
  await go('buyer', '#marketplace'); await tap('[data-mk="add-store"][data-sku="tankard-dungeon-master"]'); await sleep(200);
  await go('buyer', '#marketplace/cart'); await tap('a[href="#marketplace/checkout"]'); await sleep(600);
  await page.screenshot({ path: SHOTS + '/mk-checkout.png', fullPage: true });
  await page.setViewport({ width: 390, height: 800 });
  for (const h of ['#marketplace', '#marketplace/community', '#marketplace/cart', '#marketplace/checkout', '#marketplace/creator']) {
    await go('buyer', h);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('Mobile: no sideways scrolling on ' + h, over <= 0, over);
  }
  await page.screenshot({ path: SHOTS + '/mk-mobile.png', fullPage: true });
});

check('No request to any payment provider or server function, and card numbers never logged', outbound.length === 0, outbound.join(' | '));
console.log(res.map((r) => r[0] + ' ' + r[1] + (r[2] ? '  → ' + r[2] : '')).join('\n'));
const bad = res.filter((r) => r[0] === 'FAIL').length;
console.log('\nFAILS: ' + bad + ' / ' + res.length);
console.log('JS ERRORS:', errors.filter((e) => !/404|Failed to load resource/.test(e)));
await browser.close();
process.exit(bad ? 1 : 0);
