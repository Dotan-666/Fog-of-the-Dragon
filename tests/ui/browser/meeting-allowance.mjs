/** Browser test (see lib.mjs for setup): Meeting time in the call window. It covers the time left in the header, no camera
 * when the plan has no video time, the low-time warning, the call ending when the time is used up, and the
 * "Still here?" prompt (answering it, or leaving when nobody does).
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
const run = async (name, fn) => { try { await fn(); } catch (e) { check(name + ' (crashed)', false, e.stack || e.message); } };
const st = () => page.evaluate(() => window.FogCampaign.meeting.state());
// Call buttons hidden under something else (the meeting tool bar used to cover Start video, Devices and People).
const covered = () => page.evaluate(() => [...document.querySelectorAll('#mf-controls button')].filter((b) => b.getClientRects().length).filter((b) => {
  const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !b.contains(top);
}).map((b) => b.getAttribute('data-mf')));
const visible = (sel) => page.$eval(sel, (e) => !e.hidden && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0).catch(() => false);

async function startCall(extra = '') {
  await go(page, `as=dm&c=${A}&reset=1&media=test${extra}`, 'feed');
  await page.evaluate(() => localStorage.removeItem('fog_mf_window'));
  await page.waitForSelector('[data-fog="start"]:not([disabled]), [data-fog="join"]', { timeout: 8000 });
  await page.$eval('[data-fog="start"], [data-fog="join"]', (b) => b.click());
  await page.waitForFunction(() => window.FogCampaign.meeting.state().status === 'connected', { timeout: 8000 });
  await sleep(200);
}

await run('time-left', async () => {
  await startCall();
  const t = await text(page, '#mf-time');
  check('Header shows the time left (voice and video)', /3 h 20 min left \(45 min video\)/.test(t), t);
  check('Time left explains who pays and when it resets', /Dungeon Master's plan[\s\S]*2027-01-01/.test(await page.$eval('#mf-time', (e) => e.title)));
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
  check('No video time: the camera button is off and says why', cam.dis && /No video/.test(cam.txt) && /No video time left/.test(cam.title), JSON.stringify(cam));
  check('No video time: header shows voice time only', /3 h 20 min left$/.test((await text(page, '#mf-time')).trim()), await text(page, '#mf-time'));
  await page.evaluate(() => window.FogCampaign.meeting.toggleCam && window.FogCampaign.meeting.toggleCam());
  await sleep(200);
  check('No video time: turning the camera on is refused', (await st()).cam === false);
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
});

const own = errors.filter((e) => !/404|Failed to load resource/.test(e)); // the harness has no FOD.jpg
check('No page errors', own.length === 0, own.join(' | '));
await browser.close();
for (const [r, n, x] of res) console.log(r, n, x ? '— ' + x : '');
const failed = res.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${res.length - failed}/${res.length} passed`);
process.exit(failed ? 1 : 0);
