/**
 * Browser test (see lib.mjs): the Admin page (#admin). A stand-in for the database answers am_i_admin and admin_overview with
 * the shape the real function returns (see supabase/migrations/20261212170000_admin_dashboard.sql); the real function is
 * covered in tests/db. Checks: the menu link is hidden for everyone but admins, the page shows capacity, live rooms, plans and
 * payments, a non-admin gets "Not available" and no data, nothing on the page can change anything, no overflow.
 */
import fs from 'node:fs';
import { open, BASE, SHOTS } from './lib.mjs';
const { browser, page, errors } = await open();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const src = fs.readFileSync(new URL('./dashboard-regression.mjs', import.meta.url), 'utf8');
const accountStub = src.slice(src.indexOf('const stub = `') + 14, src.indexOf('})(window);`;') + 10);

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
const sample = {
  asOf: iso(), period: iso().slice(0, 8) + '01',
  capacity: {
    level: 2, name: 'Free paused for new calls', pendingLevel: null, evaluatedAt: iso(), since: iso(-36e5),
    why: 'projected 4,800 min against a budget of 4,500', snapshotsThisMonth: 812,
    forecast: {
      at: iso(), usedMinutes: 3920, usedGbEstimate: 31.4, budgetMinutes: 4500, budgetGb: 45, quotaMinutes: 5000, quotaGb: 50, margin: 1.15, windowHours: 168, hoursLeft: 211.5, target: 2,
      rates: {
        warlord: { rank: 0, voicePerSec: 0.004, videoPerSec: 0, minutesPerDay: 345.6 },
        'dungeon-master': { rank: 1, voicePerSec: 0.002, videoPerSec: 0, minutesPerDay: 172.8 },
        'fogger-of-the-dragons': { rank: 2, voicePerSec: 0.003, videoPerSec: 0.001, minutesPerDay: 345.6 },
        guildmaster: { rank: 3, voicePerSec: 0.001, videoPerSec: 0.0005, minutesPerDay: 129.6 },
      },
      projected: { 0: { minutes: 4980, gb: 41.2 }, 2: { minutes: 4310, gb: 38.1 }, 3: { minutes: 4010, gb: 35.9 }, 4: { minutes: 3950, gb: 33.0 } },
      runsOutAt: iso(9 * 864e5),
    },
    transitions: [{ at: iso(-36e5), from: 0, to: 2, reason: 'projected 4,800 min against a budget of 4,500' }],
  },
  live: { rooms: 1, people: 3, list: [{ id: 'r1', campaign: 'The <b>Ashen</b> Crown', plan: 'Dungeon Master', people: 3, openedAt: iso(-18e5) }] },
  tiers: [
    { plan: 'Free', rank: 0, people: 410, aiPeople: 120, textCredits: 9100, pictures: 0, listenCredits: 0, estimatedUsd: 4.55, storageOwners: 40, storageBytes: 1.2e9, meetingOwners: 31, voiceSeconds: 360000, videoSeconds: 0 },
    { plan: 'Adventurer', rank: 1, people: 52, aiPeople: 30, textCredits: 21000, pictures: 80, listenCredits: 0, estimatedUsd: 13.19, storageOwners: 9, storageBytes: 3.4e9, meetingOwners: 9, voiceSeconds: 220000, videoSeconds: 0 },
    { plan: 'Dungeon Master', rank: 2, people: 18, aiPeople: 12, textCredits: 18000, pictures: 120, listenCredits: 3000, estimatedUsd: 14.53, storageOwners: 7, storageBytes: 5.1e9, meetingOwners: 7, voiceSeconds: 400000, videoSeconds: 90000 },
    { plan: 'Guildmaster', rank: 3, people: 2, aiPeople: 2, textCredits: 6000, pictures: 30, listenCredits: 800, estimatedUsd: 4.41, storageOwners: 2, storageBytes: 2.2e9, meetingOwners: 2, voiceSeconds: 90000, videoSeconds: 20000 },
  ],
  payments: {
    last30Days: { processed: 61, ignored: 4, failed: 2 }, failedLast7Days: 2, stuck: 1, demoPayments: false,
    recent: [
      { id: 'evt_01', type: 'subscription.created', status: 'processed', result: 'plan dungeon-master', attempts: 1, receivedAt: iso() },
      { id: 'evt_02', type: 'transaction.completed', status: 'failed', result: 'unknown product', attempts: 3, receivedAt: iso(-6e5) },
    ],
    subscriptions: [{ provider: 'paddle', plan: 'Adventurer', status: 'active', n: 40 }, { provider: 'paddle', plan: 'Dungeon Master', status: 'past_due', n: 2 }],
  },
};

const rpcStub = `
(function (g) {
  // Other dashboard scripts read tables with .from(...): answer them with empty lists.
  function chain() { var p = new Proxy(function () {}, { get: function (t, k) { if (k === 'then') return function (res) { return Promise.resolve({ data: [], error: null }).then(res); }; return function () { return p; }; }, apply: function () { return p; } }); return p; }
  g.FogSupabase = { client: { from: function () { return chain(); }, channel: function () { return chain(); }, removeChannel: function () {}, auth: { getSession: function () { return Promise.resolve({ data: { session: null } }); }, onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; } }, rpc: function (fn) {
    g.__rpc = (g.__rpc || []).concat(fn);
    var mode = localStorage.getItem('__admin_mode') || 'admin';
    if (fn === 'am_i_admin') return Promise.resolve(mode === 'missing' ? { data: null, error: { message: 'function public.am_i_admin() does not exist' } } : { data: mode === 'admin', error: null });
    if (fn === 'admin_overview') return Promise.resolve(mode === 'admin' ? { data: ${JSON.stringify(sample)}, error: null } : { data: null, error: { message: 'Not available' } });
    return Promise.resolve({ data: null, error: { message: 'unknown ' + fn } });
  } } };
})(window);`;
await page.setCacheEnabled(false);
await page.setRequestInterception(true);
page.on('request', r => {
  const u = r.url();
  if (/\/JS\/fog-account\.js$/.test(u)) return r.respond({ status: 200, contentType: 'application/javascript', body: accountStub + ';\n' + rpcStub });
  if (/\/JS\/config\/supabase-config\.js$|\/JS\/supabase-client\.js$|supabase\.js$|\/JS\/fog-audio\.js$/.test(u)) return r.respond({ status: 200, contentType: 'application/javascript', body: '' });
  r.continue();
});
const res = [];
const setMode = m => page.evaluate(v => localStorage.setItem('__admin_mode', v), m);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const openAdmin = async (w = 1440, theme = 'dark') => {
  await page.setViewport({ width: w, height: 900 });
  await page.goto('about:blank'); await page.goto(BASE + '/Pages/dashboard.html#admin', { waitUntil: 'load' });
  await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
  await sleep(1500);
};

await page.goto(BASE + '/Pages/dashboard.html#campaigns', { waitUntil: 'load' });
for (const [m, shown] of [['plain', false], ['missing', false], ['admin', true]]) {
  await setMode(m); await page.reload({ waitUntil: 'load' }); await sleep(1200);
  res.push([`Menu: the Admin link is ${shown ? 'shown to an admin' : 'hidden when the answer is "' + m + '"'}`, (await page.$eval('#adminMenuLink', e => !e.hidden)) === shown]);
}
await openAdmin();
const body = await page.$eval('#ad-body', e => e.innerText);
res.push(['Admin page: alerts say what needs attention', /Needs attention/.test(body) && /Capacity level 2/.test(body) && /runs out around/.test(body) && /stuck/.test(body) && /failed in the last 7 days/.test(body), body.slice(0, 300)]);
res.push(['Admin page: capacity shows the level, minutes against the quota, the forecast and the log of changes', /Level 2: Free paused for new calls/.test(body) && /Provider minutes this month\s*3,920 of 5,000/.test(body) && /Projected month end/.test(body) && /Changes of level/.test(body) && /0 → 2/.test(body), body.slice(300, 900)]);
res.push(['Admin page: per plan the people, credits, pictures, estimated cost and storage', /Guildmaster/.test(body) && /est\. cost/i.test(body) && /\$36\.68/.test(body), body.slice(body.indexOf('This month by plan'), body.indexOf('This month by plan') + 700)]);
res.push(['Admin page: live rooms, the campaign name shown as text (not markup)', /Live now/.test(body) && /The <b>Ashen<\/b> Crown/.test(body) && !(await page.$('#ad-body b'))]);
res.push(['Admin page: payment events and subscriptions by plan', /Latest events/.test(body) && /unknown product/.test(body) && /Dungeon Master\s*past_due/.test(body)]);
res.push(['Admin page: read-only (no form fields, no buttons in the content)', (await page.$$('#ad-body form, #ad-body input, #ad-body select, #ad-body textarea, #ad-body button')).length === 0]);
res.push(['Admin page: only the two read functions were called', (await page.evaluate(() => window.__rpc)).every(f => f === 'am_i_admin' || f === 'admin_overview')]);
res.push(['Admin page: no sideways overflow at 1440', !(await overflow())]);
await page.screenshot({ path: SHOTS + '/admin-1440-dark.png', fullPage: true });
await openAdmin(390, 'dark');
res.push(['Admin page: no sideways overflow at 390', !(await overflow())]);
await page.screenshot({ path: SHOTS + '/admin-390-dark.png', fullPage: true });
await openAdmin(1440, 'light');
await page.screenshot({ path: SHOTS + '/admin-1440-light.png', fullPage: true });
res.push(['Admin page (light): text readable on the cards', await page.$eval('.bl-card', e => getComputedStyle(e).color !== getComputedStyle(e).backgroundColor)]);
await setMode('plain'); await openAdmin();
const plain = await page.$eval('#ad-body', e => e.innerText);
res.push(['A non-admin who opens #admin sees "Not available" and no figures', /Not available/.test(plain) && !/Provider minutes|Foggie|Payments/.test(plain), plain.slice(0, 200)]);
const bad = errors.filter(e => !/CORS|cdn|net::|supabase|favicon/i.test(e));
res.push(['No script errors or missing files', bad.length === 0, bad.slice(0, 3).join(' | ')]);
let fail = 0;
for (const [name, ok, extra] of res) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && extra ? '  → ' + extra : '')); if (!ok) fail++; }
console.log(`${res.length - fail}/${res.length} passed`);
await browser.close();
process.exit(fail ? 1 : 0);
