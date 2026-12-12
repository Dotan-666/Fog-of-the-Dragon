/** Browser test (see lib.mjs for setup): Meeting time in the call window. It covers the time left in the header, no camera
 * when your own plan has no video time (and no cameras received), your video running out during a call, the low-time
 * warning, the call ending when the campaign's time is used up, the provider's monthly limit (a warning in a running
 * call; new calls refused by plan priority, with "See the plans" for the Dungeon Master only), and the "Still here?"
 * prompt (answering it, or leaving when nobody does).
 * The page's long timers (10 s and more) and Date.now run 120× faster here, so 10 minutes alone takes 5 seconds. */
import { open, go, A, SHOTS, text } from './lib.mjs';
const { browser, page, errors } = await open({ w: 1440, h: 900 });
await page.evaluateOnNewDocument(() => {
  const F = 120, t0 = Date.now(), realNow = Date.now.bind(Date), si = window.setInterval.bind(window);
  Date.now = () => t0 + (realNow() - t0) * F;
  window.setInterval = (fn, ms, ...a) => si(fn, ms >= 10000 ? Math.max(20, ms / F) : ms, ...a);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (name, cond, extra = '') => res.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : String(extra).slice(0, 300)]);
const run = async (name, fn) => { try { await fn(); } catch (e) { const now = await page.evaluate(() => { const s = window.FogCampaign && window.FogCampaign.meeting && window.FogCampaign.meeting.state(); return s ? { status: s.status, error: s.error, notice: s.notice } : location.href; }).catch(() => null); check(name + ' (crashed)', false, (e.message || e) + ' — state: ' + JSON.stringify(now)); } };
const st = () => page.evaluate(() => window.FogCampaign.meeting.state());
// Call buttons hidden under something else (the meeting tool bar used to cover Start video, Devices and People).
const covered = () => page.evaluate(() => [...document.querySelectorAll('#mf-controls button')].filter((b) => b.getClientRects().length).filter((b) => {
  const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !b.contains(top);
}).map((b) => b.getAttribute('data-mf')));
const visible = (sel) => page.$eval(sel, (e) => !e.hidden && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0).catch(() => false);

async function startCall(extra = '', who = 'dm', reset = 1) {
  await go(page, `as=${who}&c=${A}&reset=${reset}&media=test${extra}`, 'feed');
  await page.evaluate(() => localStorage.removeItem('fog_mf_window'));
  await page.waitForSelector('[data-fog="start"]:not([disabled]), [data-fog="join"]', { timeout: 8000 });
  await page.$eval('[data-fog="start"], [data-fog="join"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected', { timeout: 8000 });
  await sleep(200);
}

await run('time-left', async () => {
  await go(page, `as=dm&c=${A}&reset=1&media=test`, 'feed');
  await page.waitForSelector('.mf-card-hint', { timeout: 8000 });
  const cardHint = await page.$$eval('.mf-card-hint', (xs) => xs.map((x) => x.innerText).join(' | '));
  check('Before Start: the card shows the campaign\'s Meeting time left', /3 h 20 min of Meeting time left this month/.test(cardHint), cardHint);
  await startCall();
  const t = await text(page, '#mf-time');
  check('Header shows the time left (voice and video)', /3 h 20 min left \(45 min video\)/.test(t), t);
  check('Time left explains who pays and when it resets', /Dungeon Master's plan[\s\S]*2027-01-01[\s\S]*video time is your own plan/.test(await page.$eval('#mf-time', (e) => e.title)));
  check('With video time, cameras are received', await page.evaluate(() => window.__fogVideoAllowed !== false));
  check('Camera button works when there is video time', !(await page.$eval('#mf-controls [data-mf="cam"]', (b) => b.disabled)));
  await sleep(800);
  check('The call reports its time to the server every minute', await page.evaluate(() => (window.__fogMeters || 0) >= 1));
  check('Desktop: the meeting tools never cover the call buttons', (await covered()).length === 0, (await covered()).join());
  await page.focus('.mf-move');
  await page.keyboard.down('Shift'); for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp'); await page.keyboard.up('Shift');
  await sleep(150);
  check('Desktop: …nor after moving the call window', (await covered()).length === 0, (await covered()).join());
  await page.screenshot({ path: SHOTS + '/meeting-time-left-1440.png' });
});

await run('no-video', async () => {
  await startCall('&allow=novideo');
  const cam = await page.$eval('#mf-controls [data-mf="cam"]', (b) => ({ dis: b.disabled, txt: b.innerText, title: b.title }));
  check('No video in my plan: the camera button is off and says why', cam.dis && /No video/.test(cam.txt) && /Your plan doesn't include video/.test(cam.title), JSON.stringify(cam));
  check('No video in my plan: cameras are not received either', await page.evaluate(() => window.__fogVideoAllowed === false));
  check('No video in my plan: told once, in plain words', /Your plan doesn't include video, so cameras are off for you/.test(await text(page, '#mf-notice')), await text(page, '#mf-notice'));
  await page.screenshot({ path: SHOTS + '/meeting-no-video-1440.png' });
  check('No video time: header shows voice time only', /3 h 20 min left$/.test((await text(page, '#mf-time')).trim()), await text(page, '#mf-time'));
  await page.evaluate(() => window.FogCampaign.meeting.toggleCam && window.FogCampaign.meeting.toggleCam());
  await sleep(200);
  check('No video time: turning the camera on is refused', (await st()).cam === false);
});

await run('video-runs-out', async () => {
  await startCall('&allow=videoout');
  await page.evaluate(() => window.FogCampaign.meeting.toggleCam && window.FogCampaign.meeting.toggleCam());
  await sleep(100);
  check('Video time: the camera can be turned on', (await st()).cam === true);
  await page.waitForFunction(() => window.FogCampaign.meeting.state().cam === false, { timeout: 5000 });
  check('My video runs out: my camera goes off and I\'m told why', /Your video time for this month is used up/.test(await text(page, '#mf-notice')), await text(page, '#mf-notice'));
  check('My video runs out: cameras stop arriving, the call continues', await page.evaluate(() => window.__fogVideoAllowed === false) && (await st()).status === 'connected');
  const cam = await page.$eval('#mf-controls [data-mf="cam"]', (b) => b.title);
  check('My video runs out: the camera button says it is used up', /used up/.test(cam), cam);
});

await run('provider-warning', async () => {
  await startCall('&allow=warn');
  check('95% of the month: a running call is warned, not ended', /close to this month's limit. This call continues/.test(await text(page, '#mf-notice')) && (await st()).status === 'connected', await text(page, '#mf-notice'));
});

await run('busy', async () => {
  await go(page, `as=dm&c=${A}&reset=1&media=test&allow=busy`, 'feed');
  await page.evaluate(() => localStorage.removeItem('fog_mf_window'));
  await page.waitForSelector('[data-fog="start"]:not([disabled]), [data-fog="join"]', { timeout: 8000 });
  await page.waitForSelector('.mf-card-note.is-busy', { timeout: 5000 }).catch(() => null);
  const hint = await text(page, '.mf-card-note.is-busy').catch(() => '');
  check('Before Start: the card says new calls on this plan are paused', /high demand right now[\s\S]*paused/.test(hint), hint);
  check('Before Start: the Dungeon Master gets "See the plans"', !!(await page.$('.mf-card-note.is-busy a[href$="#upgrade"]')));
  await page.screenshot({ path: SHOTS + '/meeting-card-busy-1440.png' });
  await page.$eval('[data-fog="start"], [data-fog="join"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'error', { timeout: 8000 });
  await sleep(200);
  const msg = await text(page, '#mf-notice');
  check('High demand: the new call is refused with the plan priority explained', /high demand right now[\s\S]*plan \(Free\) is paused for new calls[\s\S]*aren't guaranteed/.test(msg), msg);
  const link = await page.$eval('#mf-notice a.mf-link', (a) => a.getAttribute('href')).catch(() => null);
  check('High demand: the Dungeon Master gets "See the plans"', link === 'dashboard.html#upgrade', String(link));
  check('High demand: no page error state other than the message', (await st()).errorCode === 'capacity');
  await page.screenshot({ path: SHOTS + '/meeting-busy-1440.png' });
  await startCall(); // the DM opens the room (a normal month), then the month fills up
  await go(page, `as=p1&c=${A}&media=test&allow=busy`, 'feed');
  await page.waitForSelector('.mf-card-note.is-busy', { timeout: 5000 }).catch(() => null);
  check('Before Join: a player sees the same hint, without "See the plans"', /paused/.test(await text(page, '.mf-card-note.is-busy').catch(() => '')) && !(await page.$('.mf-card-note.is-busy a')));
  await go(page, `as=p1&c=${A}&media=test&allow=full`, 'feed');
  const join = await page.waitForSelector('[data-fog="join"]', { timeout: 8000 }).catch(() => null);
  if (!join) { check('Full: a player can try to join the open room', false, 'no join button'); return; }
  await page.$eval('[data-fog="join"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'error', { timeout: 8000 });
  await sleep(200);
  const m2 = await text(page, '#mf-notice');
  check('Monthly limit: no new calls, and running calls continue', /nearly reached this month's limit[\s\S]*Calls already running continue/.test(m2), m2);
  check('Monthly limit: a player gets no "See the plans" (the owner\'s plan decides)', !(await page.$('#mf-notice a.mf-link')));
});

await run('low-time', async () => {
  await startCall('&allow=low');
  check('Low time: a warning when 10 minutes or less are left', /About 8 min of Meeting time left/.test(await text(page, '#mf-notice')), await text(page, '#mf-notice'));
});

await run('used-up', async () => {
  await startCall('&allow=ended');
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status !== 'connected', { timeout: 5000 });
  const s = await st();
  check('Time used up: the call ends with a reason', s.status === 'idle' && /ended/.test(s.notice), JSON.stringify({ status: s.status, notice: s.notice }));
});

await run('still-here', async () => {
  await startCall();
  await page.waitForFunction(() => !!window.FogCampaign.meeting.state().idlePrompt, { timeout: 9000 });
  check('Alone for 10 minutes: "Still here?" is asked', await visible('#mf-notice [data-mf="stay"]') && /alone in the call for 10 minutes/.test(await text(page, '#mf-notice')), await text(page, '#mf-notice'));
  await page.screenshot({ path: SHOTS + '/meeting-still-here-1440.png' });
  await page.$eval('#mf-notice [data-mf="stay"]', (b) => b.click());
  await sleep(150);
  const s = await st();
  check('"I\'m still here" keeps the call going', s.status === 'connected' && !s.idlePrompt && !(await visible('#mf-notice [data-mf="stay"]')));
  await page.waitForFunction(() => !!window.FogCampaign.meeting.state().idlePrompt, { timeout: 9000 });
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status !== 'connected', { timeout: 5000 });
  check('Nobody answers within 2 minutes: you leave the call', /nobody answered/.test((await st()).notice), (await st()).notice);
});

await run('phone', async () => {
  await page.setViewport({ width: 390, height: 844 });
  await startCall('&allow=novideo');
  const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('Phone (390): no sideways scrolling with the time shown', !over);
  check('Phone (390): the meeting tools never cover the call buttons', (await covered()).length === 0, (await covered()).join());
  await page.screenshot({ path: SHOTS + '/meeting-time-left-390.png' });
  await go(page, `as=dm&c=${A}&reset=1&media=test&allow=busy`, 'feed');
  await page.waitForSelector('[data-fog="start"]:not([disabled]), [data-fog="join"]', { timeout: 8000 });
  await page.$eval('[data-fog="start"], [data-fog="join"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'error', { timeout: 8000 });
  await sleep(250);
  check('Phone (390): the high-demand message fits', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
  await page.screenshot({ path: SHOTS + '/meeting-busy-390.png' });
});

const own = errors.filter((e) => !/404|Failed to load resource/.test(e)); // the harness has no FOD.jpg
check('No page errors', own.length === 0, own.join(' | '));
await browser.close();
for (const [r, n, x] of res) console.log(r, n, x ? '— ' + x : '');
const failed = res.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${res.length - failed}/${res.length} passed`);
process.exit(failed ? 1 : 0);
